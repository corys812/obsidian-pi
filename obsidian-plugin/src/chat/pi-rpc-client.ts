// ============================================================================
// Pi RPC Client
// Spawns pi --mode rpc as a child process and communicates via JSONL.
// ============================================================================

import type { PiPluginSettings } from "../settings";
import type {
  RpcCommand,
  RpcResponse,
  RpcEvent,
  PiRpcEventMap,
  GetStateData,
  GetMessagesData,
  GetSessionStatsData,
  GetForkMessagesData,
  ForkData,
  NewSessionData,
  GetAvailableModelsData,
  CycleModelData,
  GetCommandsData,
  ExtensionUIResponse,
  ThinkingLevel,
  AnyRpcCommand,
} from "./types";
import { isRpcResponse, isExtensionUIRequest } from "./types";

/** Default timeout for RPC command responses (ms) */
const COMMAND_TIMEOUT_MS = 30_000;
/** Timeout for checking pi availability (ms) */
const VERSION_CHECK_TIMEOUT_MS = 5_000;
/** Max session files shown in picker */
export const MAX_SESSION_FILES = 20;
/** Lines to scan per session file for preview text */
export const SESSION_PREVIEW_SCAN_LINES = 50;

// ---------------------------------------------------------------------------
// Types
// ---------------------------------------------------------------------------

type EventHandler<K extends keyof PiRpcEventMap> = (event: PiRpcEventMap[K]) => void;

interface PendingRequest {
  resolve: (data: unknown) => void;
  reject: (err: Error) => void;
  timer: ReturnType<typeof setTimeout>;
}

export type ClientState = "idle" | "spawning" | "connected" | "streaming" | "error" | "dead";

// ---------------------------------------------------------------------------
// PiRpcClient
// ---------------------------------------------------------------------------

export class PiRpcClient {
  private proc: ReturnType<typeof import("child_process").spawn> | null = null;
  private buffer = "";
  private requestId = 0;
  private pending = new Map<string | number, PendingRequest>();
  private listeners = new Map<string, Set<EventHandler<any>>>();
  private _state: ClientState = "idle";
  private _lastError: string | null = null;
  private _stateData: GetStateData | null = null;

  get state(): ClientState { return this._state; }
  get lastError(): string | null { return this._lastError; }
  get stateData(): GetStateData | null { return this._stateData; }
  get isConnected(): boolean { return this._state === "connected" || this._state === "streaming"; }
  get pid(): number | undefined { return this.proc?.pid; }

  // -----------------------------------------------------------------------
  // Lifecycle
  // -----------------------------------------------------------------------

  /**
   * Spawn the pi process in RPC mode.
   * @param cwd Working directory (usually vault root)
   * @param settings Plugin settings for pi executable path
   * @param useSession Whether to use session persistence
   */
  spawn(cwd: string, settings: PiPluginSettings, useSession = false, continueLastSession = false): void {
    if (this.proc) {
      this.kill();
    }

    this._state = "spawning";
    this._lastError = null;

    const cp = window.require("child_process") as typeof import("child_process");
    const piPath = settings.piExecutablePath || "pi";

    const path = window.require("path") as typeof import("path");
    const fs = window.require("fs") as typeof import("fs");

    const args = ["--mode", "rpc"];
    if (!useSession) {
      args.push("--no-session");
    } else {
      // Store sessions in the vault's .pi directory
      const sessionDir = path.join(cwd, ".pi", "chat-sessions");
      try { fs.mkdirSync(sessionDir, { recursive: true }); } catch {}
      args.push("--session-dir", sessionDir);

      // Auto-resume last session
      if (continueLastSession) {
        args.push("--continue");
      }

      // Inject vault chat system prompt if it exists
      const chatPromptPath = path.join(cwd, ".pi", "chat-prompt.md");
      if (fs.existsSync(chatPromptPath)) {
        args.push("--append-system-prompt", chatPromptPath);
      }
    }

    try {
      this.proc = cp.spawn(piPath, args, {
        cwd,
        stdio: ["pipe", "pipe", "pipe"],
        shell: true, // needed on Windows for .cmd resolution
        env: {
          ...process.env,
          // Prevent pi from using ANSI colors in JSON output
          NO_COLOR: "1",
        },
      });
    } catch (err) {
      this._state = "error";
      this._lastError = `Failed to spawn pi: ${err instanceof Error ? err.message : String(err)}`;
      this.emit("error", { message: this._lastError });
      return;
    }

    // JSONL reader on stdout
    // CRITICAL: Do NOT use readline — it splits on U+2028 and U+2029 which are
    // valid inside JSON strings. We split on \n only.
    this.proc.stdout?.on("data", (chunk: Buffer) => {
      this.buffer += chunk.toString();
      this.drainBuffer();
    });

    // Stderr — log but don't parse
    this.proc.stderr?.on("data", (chunk: Buffer) => {
      const text = chunk.toString().trim();
      if (text) {
        console.log("[pi stderr]", text);
      }
    });

    // Process exit
    this.proc.on("close", (code: number | null, signal: string | null) => {
      const wasConnected = this.isConnected;
      this._state = "dead";
      this.proc = null;

      // Reject all pending requests
      for (const [, req] of this.pending) {
        clearTimeout(req.timer);
        req.reject(new Error("Pi process exited"));
      }
      this.pending.clear();

      const reason = signal ? `killed by ${signal}` : `exited with code ${code}`;
      this.emit("disconnected", { reason, code: code ?? undefined });

      if (wasConnected) {
        this._lastError = `Pi process ${reason}`;
      }
    });

    this.proc.on("error", (err: Error) => {
      this._state = "error";
      this._lastError = `Pi process error: ${err.message}`;
      this.emit("error", { message: this._lastError });
    });

    // Fetch initial state
    this.sendCommand({ type: "get_state", id: this.nextId() })
      .then((data) => {
        this._stateData = data as GetStateData;
        this._state = "connected";
        this.emit("connected", { model: this._stateData.model });
        this.emit("state_changed", this._stateData);
      })
      .catch((err) => {
        this._state = "error";
        this._lastError = `Failed to get initial state: ${err.message}`;
        this.emit("error", { message: this._lastError });
      });
  }

  /** Kill the pi process. */
  kill(): void {
    if (this.proc) {
      try {
        this.proc.stdin?.end();
        this.proc.kill();
      } catch { /* already dead */ }
      this.proc = null;
    }
    this._state = "dead";

    for (const [, req] of this.pending) {
      clearTimeout(req.timer);
      req.reject(new Error("Client killed"));
    }
    this.pending.clear();
  }

  // -----------------------------------------------------------------------
  // Commands (typed convenience methods)
  // -----------------------------------------------------------------------

  async prompt(message: string): Promise<void> {
    this._state = "streaming";
    await this.sendCommand({ type: "prompt", message, id: this.nextId() });
  }

  async steer(message: string): Promise<void> {
    await this.sendCommand({ type: "steer", message, id: this.nextId() });
  }

  async followUp(message: string): Promise<void> {
    await this.sendCommand({ type: "follow_up", message, id: this.nextId() });
  }

  abort(): void {
    // Fire-and-forget — don't await, pi may take time to stop
    this.send({ type: "abort" });
  }

  async getState(): Promise<GetStateData> {
    const data = await this.sendCommand({ type: "get_state", id: this.nextId() });
    this._stateData = data as GetStateData;
    this.emit("state_changed", this._stateData);
    return this._stateData;
  }

  async getMessages(): Promise<GetMessagesData> {
    return await this.sendCommand({ type: "get_messages", id: this.nextId() }) as GetMessagesData;
  }

  async getSessionStats(): Promise<GetSessionStatsData> {
    return await this.sendCommand({ type: "get_session_stats", id: this.nextId() }) as GetSessionStatsData;
  }

  async setModel(provider: string, modelId: string): Promise<unknown> {
    return await this.sendCommand({ type: "set_model", provider, modelId, id: this.nextId() });
  }

  async cycleModel(): Promise<CycleModelData | null> {
    return await this.sendCommand({ type: "cycle_model", id: this.nextId() }) as CycleModelData | null;
  }

  async setThinkingLevel(level: ThinkingLevel): Promise<void> {
    await this.sendCommand({ type: "set_thinking_level", level, id: this.nextId() });
  }

  async cycleThinkingLevel(): Promise<{ level: ThinkingLevel } | null> {
    return await this.sendCommand({ type: "cycle_thinking_level", id: this.nextId() }) as { level: ThinkingLevel } | null;
  }

  async compact(customInstructions?: string): Promise<unknown> {
    const cmd: Record<string, unknown> = { type: "compact", id: this.nextId() };
    if (customInstructions) cmd.customInstructions = customInstructions;
    return await this.sendCommand(cmd as RpcCommand & Record<string, unknown>);
  }

  async newSession(): Promise<NewSessionData> {
    return await this.sendCommand({ type: "new_session", id: this.nextId() }) as NewSessionData;
  }

  async fork(entryId: string): Promise<ForkData> {
    return await this.sendCommand({ type: "fork", entryId, id: this.nextId() } as any) as ForkData;
  }

  async getForkMessages(): Promise<GetForkMessagesData> {
    return await this.sendCommand({ type: "get_fork_messages", id: this.nextId() }) as GetForkMessagesData;
  }

  async switchSession(sessionPath: string): Promise<unknown> {
    return await this.sendCommand({ type: "switch_session", sessionPath, id: this.nextId() } as any);
  }

  async getAvailableModels(): Promise<GetAvailableModelsData> {
    return await this.sendCommand({ type: "get_available_models", id: this.nextId() }) as GetAvailableModelsData;
  }

  async getCommands(): Promise<GetCommandsData> {
    return await this.sendCommand({ type: "get_commands", id: this.nextId() }) as GetCommandsData;
  }

  /** Send an extension UI response (answer to a dialog request). */
  sendUIResponse(response: ExtensionUIResponse): void {
    this.send(response);
  }

  // -----------------------------------------------------------------------
  // Event handling
  // -----------------------------------------------------------------------

  on<K extends keyof PiRpcEventMap>(event: K, handler: EventHandler<K>): () => void {
    if (!this.listeners.has(event)) {
      this.listeners.set(event, new Set());
    }
    this.listeners.get(event)!.add(handler);
    return () => this.off(event, handler);
  }

  off<K extends keyof PiRpcEventMap>(event: K, handler: EventHandler<K>): void {
    this.listeners.get(event)?.delete(handler);
  }

  private emit<K extends keyof PiRpcEventMap>(event: K, data: PiRpcEventMap[K]): void {
    const handlers = this.listeners.get(event);
    if (handlers) {
      for (const handler of handlers) {
        try {
          handler(data);
        } catch (err) {
          console.error(`[pi-rpc] Error in ${event} handler:`, err);
        }
      }
    }
  }

  // -----------------------------------------------------------------------
  // Internal
  // -----------------------------------------------------------------------

  /** Send raw JSON to pi's stdin. */
  private send(data: object): void {
    if (!this.proc?.stdin?.writable) return;
    this.proc.stdin.write(JSON.stringify(data) + "\n");
  }

  /** Send a command and return a promise for the response data. */
  private sendCommand(cmd: RpcCommand & Record<string, unknown>, timeoutMs = COMMAND_TIMEOUT_MS): Promise<unknown> {
    if (!this.proc?.stdin?.writable) {
      return Promise.reject(new Error("Pi process not running"));
    }

    const id = cmd.id ?? this.nextId();
    cmd.id = id;

    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        this.pending.delete(id);
        reject(new Error(`Timeout waiting for response to ${cmd.type}`));
      }, timeoutMs);

      this.pending.set(id, { resolve, reject, timer });
      this.send(cmd);
    });
  }

  private nextId(): string {
    return `rpc-${++this.requestId}`;
  }

  /** Drain the buffer, extracting complete JSONL lines. */
  private drainBuffer(): void {
    let idx: number;
    while ((idx = this.buffer.indexOf("\n")) !== -1) {
      let line = this.buffer.slice(0, idx);
      this.buffer = this.buffer.slice(idx + 1);

      // Strip optional trailing \r
      if (line.endsWith("\r")) {
        line = line.slice(0, -1);
      }
      if (!line) continue;

      try {
        const parsed = JSON.parse(line);
        this.handleMessage(parsed);
      } catch (err) {
        console.warn("[pi-rpc] Failed to parse JSONL:", line.slice(0, 200), err);
      }
    }
  }

  /** Route a parsed message to the right handler. */
  private handleMessage(msg: unknown): void {
    if (!msg || typeof msg !== "object") return;

    // Command response (has id + type: "response")
    if (isRpcResponse(msg)) {
      const resp = msg as RpcResponse;
      const id = resp.id;
      if (id !== undefined && this.pending.has(id)) {
        const pending = this.pending.get(id)!;
        this.pending.delete(id);
        clearTimeout(pending.timer);

        if (resp.success) {
          pending.resolve(resp.data);
        } else {
          pending.reject(new Error(resp.error ?? `Command ${resp.command} failed`));
        }
      }
      return;
    }

    // Extension UI request (sub-protocol)
    if (isExtensionUIRequest(msg)) {
      this.emit("extension_ui_request", msg as any);
      return;
    }

    // Agent event — route by type
    const event = msg as RpcEvent;
    const eventType = event.type as keyof PiRpcEventMap;

    // Update internal state tracking
    if (eventType === "agent_start") {
      this._state = "streaming";
    } else if (eventType === "agent_end") {
      this._state = "connected";
    }

    this.emit(eventType, event as any);
  }
}

// ---------------------------------------------------------------------------
// Utility: find pi executable
// ---------------------------------------------------------------------------

/** Check if pi is available on PATH. */
export function isPiAvailable(): boolean {
  try {
    const cp = window.require("child_process") as typeof import("child_process");
    cp.execSync("pi --version", { stdio: "ignore", timeout: VERSION_CHECK_TIMEOUT_MS, shell: true } as any);
    return true;
  } catch {
    return false;
  }
}
