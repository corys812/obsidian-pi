import type { App } from "obsidian";
import { WebSocketServer, WebSocket } from "ws";
import type { IncomingMessage } from "http";
import type {
  JsonRpcRequest,
  JsonRpcResponse,
  JsonRpcNotification,
  AuthMessage,
  AuthResponse,
} from "../../../shared/protocol";
import { WS_PING_INTERVAL, AUTH_TIMEOUT, WRITE_RATE_LIMIT } from "../constants";
import { ErrorCodes } from "../../../shared/protocol";
import { validateToken } from "./auth";
import type { PiPluginSettings } from "../settings";

export type MethodHandler = (
  params: Record<string, unknown>,
  app: App,
  settings: PiPluginSettings,
) => Promise<unknown>;

interface AuthenticatedClient {
  ws: WebSocket;
  authenticated: boolean;
  writeTimestamps: number[];
}

export class BridgeServer {
  private wss: WebSocketServer | null = null;
  private clients: Set<AuthenticatedClient> = new Set();
  private handlers: Map<string, MethodHandler> = new Map();
  private pingInterval: ReturnType<typeof setInterval> | null = null;
  private app: App;
  private settings: PiPluginSettings;

  constructor(app: App, settings: PiPluginSettings) {
    this.app = app;
    this.settings = settings;
  }

  /** Register a JSON-RPC method handler. */
  registerHandler(method: string, handler: MethodHandler): void {
    this.handlers.set(method, handler);
  }

  /** Start the WebSocket server on localhost. */
  start(): void {
    if (this.wss) return;

    this.wss = new WebSocketServer({
      host: "127.0.0.1",
      port: this.settings.port,
    });

    this.wss.on("connection", (ws: WebSocket, req: IncomingMessage) => {
      // Only accept connections from localhost
      const ip = req.socket.remoteAddress;
      if (ip !== "127.0.0.1" && ip !== "::1" && ip !== "::ffff:127.0.0.1") {
        ws.close(4003, "Forbidden: non-local connection");
        return;
      }

      const client: AuthenticatedClient = { ws, authenticated: false, writeTimestamps: [] };
      this.clients.add(client);

      // Auth timeout — must authenticate within AUTH_TIMEOUT ms
      const authTimer = setTimeout(() => {
        if (!client.authenticated) {
          ws.close(4001, "Authentication timeout");
          this.clients.delete(client);
        }
      }, AUTH_TIMEOUT);

      ws.on("message", async (data: Buffer) => {
        let parsed: unknown;
        try {
          parsed = JSON.parse(data.toString());
        } catch {
          this.sendError(ws, null, ErrorCodes.PARSE_ERROR, "Parse error");
          return;
        }

        // Handle auth message (first message must be auth)
        if (!client.authenticated) {
          const authMsg = parsed as AuthMessage;
          if (authMsg.type === "auth" && validateToken(authMsg.token, this.settings.authToken)) {
            client.authenticated = true;
            clearTimeout(authTimer);
            const response: AuthResponse = {
              type: "auth",
              success: true,
              vault: this.app.vault.getName(),
            };
            ws.send(JSON.stringify(response));
          } else {
            const response: AuthResponse = {
              type: "auth",
              success: false,
              error: "Invalid token",
            };
            ws.send(JSON.stringify(response));
            ws.close(4002, "Authentication failed");
            this.clients.delete(client);
          }
          return;
        }

        // Handle JSON-RPC request
        await this.handleRequest(ws, parsed as JsonRpcRequest);
      });

      ws.on("close", () => {
        clearTimeout(authTimer);
        this.clients.delete(client);
      });

      ws.on("error", () => {
        this.clients.delete(client);
      });
    });

    // Keepalive ping
    this.pingInterval = setInterval(() => {
      for (const client of this.clients) {
        if (client.ws.readyState === WebSocket.OPEN) {
          client.ws.ping();
        }
      }
    }, WS_PING_INTERVAL);

    console.log(`obsidian-pi: bridge server listening on 127.0.0.1:${this.settings.port}`);
  }

  /** Stop the server and disconnect all clients. */
  stop(): void {
    if (this.pingInterval) {
      clearInterval(this.pingInterval);
      this.pingInterval = null;
    }

    for (const client of this.clients) {
      try { client.ws.close(1001, "Server shutting down"); } catch { /* ignore */ }
    }
    this.clients.clear();

    if (this.wss) {
      this.wss.close();
      this.wss = null;
    }

    console.log("obsidian-pi: bridge server stopped");
  }

  /** Broadcast a JSON-RPC notification to all authenticated clients. */
  broadcast(method: string, params: Record<string, unknown>): void {
    const notification: JsonRpcNotification = {
      jsonrpc: "2.0",
      method,
      params,
    };
    const msg = JSON.stringify(notification);

    for (const client of this.clients) {
      if (client.authenticated && client.ws.readyState === WebSocket.OPEN) {
        client.ws.send(msg);
      }
    }
  }

  /** Number of connected and authenticated clients. */
  get clientCount(): number {
    let count = 0;
    for (const c of this.clients) {
      if (c.authenticated) count++;
    }
    return count;
  }

  // -----------------------------------------------------------------------
  // Private
  // -----------------------------------------------------------------------

  private async handleRequest(ws: WebSocket, req: JsonRpcRequest): Promise<void> {
    if (!req.jsonrpc || req.jsonrpc !== "2.0" || !req.method) {
      this.sendError(ws, req.id ?? null, ErrorCodes.INVALID_REQUEST, "Invalid JSON-RPC request");
      return;
    }

    // Check read-only mode for write methods
    if (this.settings.readOnlyMode && this.isWriteMethod(req.method)) {
      this.sendError(ws, req.id, ErrorCodes.READ_ONLY_MODE, "Server is in read-only mode");
      return;
    }

    // Rate limit write operations
    if (this.isWriteMethod(req.method)) {
      const client = this.findClient(ws);
      if (client && !this.checkWriteRate(client)) {
        this.sendError(ws, req.id, ErrorCodes.RATE_LIMITED, "Write rate limit exceeded");
        return;
      }
    }

    const handler = this.handlers.get(req.method);
    if (!handler) {
      this.sendError(ws, req.id, ErrorCodes.METHOD_NOT_FOUND, `Method not found: ${req.method}`);
      return;
    }

    try {
      const result = await handler(req.params ?? {}, this.app, this.settings);
      const response: JsonRpcResponse = {
        jsonrpc: "2.0",
        id: req.id,
        result,
      };
      ws.send(JSON.stringify(response));
    } catch (err: unknown) {
      const message = err instanceof Error ? err.message : String(err);
      const code = this.getErrorCode(err);
      this.sendError(ws, req.id, code, message);
    }
  }

  private sendError(
    ws: WebSocket,
    id: number | string | null,
    code: number,
    message: string,
  ): void {
    const response: JsonRpcResponse = {
      jsonrpc: "2.0",
      id: id ?? 0,
      error: { code, message },
    };
    ws.send(JSON.stringify(response));
  }

  private isWriteMethod(method: string): boolean {
    return (
      method === "vault.write" ||
      method === "vault.append" ||
      method === "vault.modify" ||
      method === "vault.delete" ||
      method === "vault.create" ||
      method === "vault.move" ||
      method === "vault.propertiesSet" ||
      method === "daily.append" ||
      method === "eval"
    );
  }

  private findClient(ws: WebSocket): AuthenticatedClient | undefined {
    for (const client of this.clients) {
      if (client.ws === ws) return client;
    }
    return undefined;
  }

  private checkWriteRate(client: AuthenticatedClient): boolean {
    const now = Date.now();
    // Remove timestamps older than 1 second
    client.writeTimestamps = client.writeTimestamps.filter((t) => now - t < 1000);
    if (client.writeTimestamps.length >= WRITE_RATE_LIMIT) return false;
    client.writeTimestamps.push(now);
    return true;
  }

  private getErrorCode(err: unknown): number {
    if (err instanceof Error) {
      if (err.message.includes("not found") || err.message.includes("does not exist")) {
        return ErrorCodes.FILE_NOT_FOUND;
      }
      if (err.message.includes("already exists")) {
        return ErrorCodes.FILE_ALREADY_EXISTS;
      }
    }
    return ErrorCodes.INTERNAL_ERROR;
  }
}
