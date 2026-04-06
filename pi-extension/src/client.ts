import WebSocket from "ws";
import { readFileSync, existsSync } from "fs";
import { join } from "path";
import { homedir } from "os";
import type {
  JsonRpcRequest,
  JsonRpcResponse,
  JsonRpcNotification,
  AuthMessage,
  AuthResponse,
  BridgeAuthFile,
} from "./types";

const AUTH_FILE_PATH = join(homedir(), ".pi", "obsidian-bridge.json");

// Reconnect backoff: 1s, 2s, 4s, 8s max
const RECONNECT_DELAYS = [1000, 2000, 4000, 8000];

type NotificationHandler = (method: string, params: Record<string, unknown>) => void;

export class BridgeClient {
  private ws: WebSocket | null = null;
  private requestId = 0;
  private pending = new Map<number, {
    resolve: (result: unknown) => void;
    reject: (err: Error) => void;
  }>();
  private reconnectAttempt = 0;
  private reconnectTimer: ReturnType<typeof setTimeout> | null = null;
  private intentionalClose = false;
  private _connected = false;
  private _vaultName: string | null = null;
  private notificationHandler: NotificationHandler | null = null;

  get connected(): boolean {
    return this._connected;
  }

  get vaultName(): string | null {
    return this._vaultName;
  }

  /** Register a handler for server-pushed notifications (events). */
  onNotification(handler: NotificationHandler): void {
    this.notificationHandler = handler;
  }

  /** Read the auth file and connect to the Obsidian bridge. */
  async connect(): Promise<boolean> {
    const auth = this.readAuthFile();
    if (!auth) return false;

    return this.connectToServer(auth);
  }

  /** Disconnect cleanly. */
  disconnect(): void {
    this.intentionalClose = true;
    if (this.reconnectTimer) {
      clearTimeout(this.reconnectTimer);
      this.reconnectTimer = null;
    }
    if (this.ws) {
      this.ws.close();
      this.ws = null;
    }
    this._connected = false;
    this._vaultName = null;

    // Reject all pending requests
    for (const [, { reject }] of this.pending) {
      reject(new Error("Disconnected from Obsidian"));
    }
    this.pending.clear();
  }

  /** Send a JSON-RPC request and await the response. */
  async call<T = unknown>(method: string, params: Record<string, unknown> = {}): Promise<T> {
    if (!this._connected || !this.ws) {
      throw new Error("Not connected to Obsidian. Is the Obsidian Pi Bridge plugin running?");
    }

    const id = ++this.requestId;
    const request: JsonRpcRequest = {
      jsonrpc: "2.0",
      id,
      method,
      params,
    };

    return new Promise<T>((resolve, reject) => {
      this.pending.set(id, {
        resolve: resolve as (result: unknown) => void,
        reject,
      });

      // Timeout after 30s
      setTimeout(() => {
        if (this.pending.has(id)) {
          this.pending.delete(id);
          reject(new Error(`Request timeout: ${method}`));
        }
      }, 30000);

      this.ws!.send(JSON.stringify(request));
    });
  }

  // -----------------------------------------------------------------------
  // Private
  // -----------------------------------------------------------------------

  private readAuthFile(): BridgeAuthFile | null {
    if (!existsSync(AUTH_FILE_PATH)) return null;
    try {
      const data = readFileSync(AUTH_FILE_PATH, "utf-8");
      return JSON.parse(data) as BridgeAuthFile;
    } catch {
      return null;
    }
  }

  private connectToServer(auth: BridgeAuthFile): Promise<boolean> {
    return new Promise((resolve) => {
      try {
        this.ws = new WebSocket(`ws://127.0.0.1:${auth.port}`);

        this.ws.on("open", () => {
          // Send auth message
          const authMsg: AuthMessage = { type: "auth", token: auth.token };
          this.ws!.send(JSON.stringify(authMsg));
        });

        this.ws.on("message", (data: Buffer) => {
          let parsed: unknown;
          try {
            parsed = JSON.parse(data.toString());
          } catch {
            return;
          }

          // Handle auth response
          const msg = parsed as Record<string, unknown>;
          if (msg.type === "auth") {
            const authResp = msg as unknown as AuthResponse;
            if (authResp.success) {
              this._connected = true;
              this._vaultName = authResp.vault ?? null;
              this.reconnectAttempt = 0;
              resolve(true);
            } else {
              this._connected = false;
              resolve(false);
            }
            return;
          }

          // Handle JSON-RPC response (has id)
          if ("id" in msg && msg.jsonrpc === "2.0") {
            const resp = msg as unknown as JsonRpcResponse;
            const handler = this.pending.get(resp.id as number);
            if (handler) {
              this.pending.delete(resp.id as number);
              if (resp.error) {
                handler.reject(new Error(resp.error.message));
              } else {
                handler.resolve(resp.result);
              }
            }
            return;
          }

          // Handle JSON-RPC notification (no id)
          if ("method" in msg && !("id" in msg)) {
            const notification = msg as unknown as JsonRpcNotification;
            this.notificationHandler?.(
              notification.method,
              notification.params ?? {},
            );
          }
        });

        this.ws.on("close", () => {
          this._connected = false;
          // Reject all pending
          for (const [, { reject }] of this.pending) {
            reject(new Error("Connection closed"));
          }
          this.pending.clear();

          if (!this.intentionalClose) {
            this.scheduleReconnect(auth);
          }
        });

        this.ws.on("error", () => {
          // Error will trigger close event
          if (!this._connected) resolve(false);
        });
      } catch {
        resolve(false);
      }
    });
  }

  private scheduleReconnect(auth: BridgeAuthFile): void {
    const delay = RECONNECT_DELAYS[
      Math.min(this.reconnectAttempt, RECONNECT_DELAYS.length - 1)
    ];
    this.reconnectAttempt++;

    this.reconnectTimer = setTimeout(async () => {
      this.reconnectTimer = null;
      // Re-read auth file in case port/token changed
      const freshAuth = this.readAuthFile();
      await this.connectToServer(freshAuth ?? auth);
    }, delay);
  }
}
