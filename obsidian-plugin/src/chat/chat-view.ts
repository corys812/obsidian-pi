// ============================================================================
// Chat View
// The main Obsidian ItemView that provides a chat interface for pi.
// Wires together: PiRpcClient, StreamHandler, MarkdownRenderer,
// ToolRenderer, InputBar, StatusBar, DialogHandler.
// ============================================================================

import { FileSystemAdapter, ItemView, MarkdownRenderer, SuggestModal, type App, type WorkspaceLeaf } from "obsidian";

import { VIEW_TYPE_CHAT } from "../constants";
import type PiPlugin from "../main";
import type {
  MessageUpdateEvent,
  MessageStartEvent,
  MessageEndEvent,
  ToolExecutionStartEvent,
  ToolExecutionUpdateEvent,
  ToolExecutionEndEvent,
  AgentStartEvent,
  AgentEndEvent,
  CompactionStartEvent,
  CompactionEndEvent,
  AutoRetryStartEvent,
  AutoRetryEndEvent,
  QueueUpdateEvent,
  ExtensionUIRequest,
  GetStateData,
  AssistantMessage,
  UserMessage,
  ToolResultMessage,
  AgentMessage,
  ContentBlock,
} from "./types";
import { PiRpcClient, MAX_SESSION_FILES, SESSION_PREVIEW_SCAN_LINES } from "./pi-rpc-client";
import { StreamHandler } from "./stream-handler";
import { MessageRenderer, renderThinkingBlock, addMessageActions, injectCodeCopyButtons } from "./markdown-renderer";
import { ToolRenderer } from "./tool-renderer";
import { InputBar } from "./input-bar";
import { StatusBar } from "./status-bar";
import { DialogHandler } from "./dialog-handler";

// ---------------------------------------------------------------------------
// ChatView
// ---------------------------------------------------------------------------

export class ChatView extends ItemView {
  private plugin: PiPlugin;
  private rpcClient: PiRpcClient | null = null;
  private streamHandler: StreamHandler | null = null;
  private toolRenderer: ToolRenderer | null = null;
  private inputBar: InputBar | null = null;
  private statusBar: StatusBar | null = null;
  private dialogHandler: DialogHandler | null = null;

  private messagesEl: HTMLElement | null = null;
  private currentRenderer: MessageRenderer | null = null;
  private currentMessageEl: HTMLElement | null = null;
  private lastUserPrompt: string | null = null;
  private lastAssistantText: string | null = null;
  private allToolsExpanded = false;
  private searchEl: HTMLElement | null = null;
  private searchInputEl: HTMLInputElement | null = null;

  private autoScroll = true;
  private cleanupFns: Array<() => void> = [];

  constructor(leaf: WorkspaceLeaf, plugin: PiPlugin) {
    super(leaf);
    this.plugin = plugin;
  }

  getViewType(): string {
    return VIEW_TYPE_CHAT;
  }

  getDisplayText(): string {
    return "Pi Chat";
  }

  getIcon(): string {
    return "bot";
  }

  // -----------------------------------------------------------------------
  // Lifecycle
  // -----------------------------------------------------------------------

  async onOpen(): Promise<void> {
    const container = this.containerEl.children[1] as HTMLElement;
    container.empty();
    container.addClass("pi-chat-container");

    // --- RPC Client ---
    this.rpcClient = new PiRpcClient();
    this.streamHandler = new StreamHandler(80);
    this.toolRenderer = new ToolRenderer();
    this.toolRenderer.setApp(this.app);
    this.dialogHandler = new DialogHandler(this.app, this.rpcClient);

    // --- Layout ---
    // Status bar (top)
    this.statusBar = new StatusBar(
      container,
      () => this.handleModelPicker(),
      () => this.handleThinkingCycle(),
      () => this.handleNewSession(),
      () => this.toggleAllTools(),
      () => this.toggleSearch(),
      () => this.handleSessionPicker(),
    );

    // Messages area (scrollable middle)
    this.messagesEl = container.createDiv("pi-chat-messages");

    // Auto-scroll detection — generous threshold to account for layout shifts
    this.messagesEl.addEventListener("scroll", () => {
      if (!this.messagesEl) return;
      const { scrollTop, scrollHeight, clientHeight } = this.messagesEl;
      this.autoScroll = scrollHeight - scrollTop - clientHeight < 150;
    });

    // Drag & drop files onto messages area → add as @context
    this.setupDragDrop(this.messagesEl);

    // Input bar (bottom)
    this.inputBar = new InputBar(
      this.app,
      container,
      (text) => this.handleSubmit(text),
      () => this.handleAbort(),
    );

    // Wire dialog handler to UI components
    this.dialogHandler.setComponents(this.statusBar, this.inputBar);

    // Create footer bar (below input)
    this.statusBar.createFooter(container);

    // Wire steer/follow-up callbacks
    this.inputBar.setStreamingCallbacks(
      (text) => this.rpcClient?.steer(text),
      (text) => this.rpcClient?.followUp(text),
    );

    // Wire slash command autocomplete
    this.inputBar.setCommandsProvider(async () => {
      if (!this.rpcClient?.isConnected) return [];
      try {
        const data = await this.rpcClient.getCommands();
        return data.commands;
      } catch { return []; }
    });

    // --- Stream handler rendering ---
    this.streamHandler.onRender((state) => {
      if (!this.currentRenderer) return;

      // Update thinking block if present
      if (state.thinking) {
        // Thinking is rendered once on finalization
      }

      // Update streaming text
      if (state.text) {
        this.currentRenderer.updateStreaming(state.text);
        this.scrollToBottom();
      }
    });

    // --- Wire RPC events ---
    this.wireEvents();

    // --- Spawn pi (with session persistence, auto-resume last session) ---
    this.showLoadingState();
    const cwd = this.getVaultPath();
    this.rpcClient.spawn(cwd, this.plugin.settings, true, true);

    // Focus input
    setTimeout(() => this.inputBar?.focus(), 200);
  }

  async onClose(): Promise<void> {
    // Cleanup event listeners
    for (const fn of this.cleanupFns) fn();
    this.cleanupFns = [];

    // Kill pi process
    this.rpcClient?.kill();
    this.rpcClient = null;

    // Cleanup renderers
    this.currentRenderer?.unload();
    this.currentRenderer = null;

    this.streamHandler = null;
    this.toolRenderer?.clear();
    this.toolRenderer = null;
    this.inputBar = null;
    this.statusBar = null;
    this.dialogHandler = null;
    this.messagesEl = null;
  }

  // -----------------------------------------------------------------------
  // Event wiring
  // -----------------------------------------------------------------------

  private wireEvents(): void {
    if (!this.rpcClient) return;

    const on = <K extends string>(event: K, handler: (e: any) => void) => {
      const unsub = this.rpcClient!.on(event as any, handler);
      this.cleanupFns.push(unsub);
    };

    // Connection
    on("connected", (e) => {
      this.clearLoadingState();
      this.clearSystemMessages();
      if (e.model) {
        this.rpcClient!.getState().then((state) => {
          this.statusBar?.updateState(state);
        });
      }
      // Reload conversation from session
      this.reloadConversation();
    });

    on("disconnected", (e) => {
      this.inputBar?.setStreaming(false);
      this.showErrorState(`Pi disconnected: ${e.reason}`);
    });

    on("error", (e) => {
      this.showErrorState(e.message);
    });

    on("state_changed", (state: GetStateData) => {
      this.statusBar?.updateState(state);
    });

    // Agent lifecycle
    on("agent_start", (_e: AgentStartEvent) => {
      this.inputBar?.setStreaming(true);
      this.statusBar?.setStreaming(true);
    });

    on("agent_end", (_e: AgentEndEvent) => {
      this.inputBar?.setStreaming(false);
      this.statusBar?.setStreaming(false);

      // Fetch updated stats
      this.rpcClient?.getSessionStats().then((stats) => {
        this.statusBar?.updateStats(stats);
      }).catch(() => {});
    });

    // Message streaming
    on("message_start", (e: MessageStartEvent) => {
      const msg = e.message;

      if (msg.role === "assistant") {
        // Start a new assistant message block (may be empty if it's just tool calls)
        this.currentMessageEl = this.messagesEl!.createDiv("pi-message pi-message-assistant");
        this.currentRenderer = new MessageRenderer(this.app, this.currentMessageEl);
        this.currentRenderer.load();
        this.streamHandler?.reset();
      } else if (msg.role === "user") {
        // Render user message (text only)
        this.renderUserMessage(msg as UserMessage);
      }
      // toolResult messages are handled via tool_execution_end
    });

    on("message_update", (e: MessageUpdateEvent) => {
      this.streamHandler?.handleUpdate(e);
    });

    on("message_end", (e: MessageEndEvent) => {
      const msg = e.message;
      if (msg.role === "assistant") {
        this.finalizeAssistantMessage(msg as AssistantMessage);
      }
    });

    // Tool execution
    on("tool_execution_start", (e: ToolExecutionStartEvent) => {
      if (!this.messagesEl || !this.toolRenderer) return;
      this.toolRenderer.createBlock(this.messagesEl, e);
      this.scrollToBottom();
    });

    on("tool_execution_update", (e: ToolExecutionUpdateEvent) => {
      this.toolRenderer?.handleUpdate(e);
      this.scrollToBottom();
    });

    on("tool_execution_end", (e: ToolExecutionEndEvent) => {
      this.toolRenderer?.handleEnd(e);
      this.scrollToBottom();
    });

    // Extension UI
    on("extension_ui_request", (e: ExtensionUIRequest) => {
      this.dialogHandler?.handle(e);
    });

    // Compaction
    on("compaction_start", (e: CompactionStartEvent) => {
      this.statusBar?.setCompacting(true);
      this.showSystemMessage("Compacting conversation...");
    });

    on("compaction_end", (e: CompactionEndEvent) => {
      this.statusBar?.setCompacting(false);
      if (e.result) {
        this.showSystemMessage(`Compacted: ${e.result.tokensBefore.toLocaleString()} tokens → summary`);
      } else if (e.aborted) {
        this.showSystemMessage("Compaction aborted");
      }
    });

    // Retry
    on("auto_retry_start", (e: AutoRetryStartEvent) => {
      this.showSystemMessage(`Retrying (attempt ${e.attempt}/${e.maxAttempts})...`);
    });

    on("auto_retry_end", (e: AutoRetryEndEvent) => {
      if (!e.success) {
        this.showSystemMessage(`Retry failed: ${e.finalError ?? "unknown"}`, true);
      }
    });

    // Queue
    on("queue_update", (e: QueueUpdateEvent) => {
      const total = e.steering.length + e.followUp.length;
      if (total > 0) {
        this.statusBar?.setExtensionStatus("queue", `${total} queued`);
      } else {
        this.statusBar?.setExtensionStatus("queue", undefined);
      }
    });
  }

  // -----------------------------------------------------------------------
  // User actions
  // -----------------------------------------------------------------------

  private async handleSubmit(text: string): Promise<void> {
    if (!this.rpcClient?.isConnected) return;

    // Remove empty state if present
    this.clearEmptyState();
    this.lastUserPrompt = text;

    try {
      await this.rpcClient.prompt(text);
    } catch (err) {
      this.showSystemMessage(`Failed to send: ${err instanceof Error ? err.message : String(err)}`, true);
      this.inputBar?.setStreaming(false);
    }
  }

  private handleRetry(): void {
    if (!this.lastUserPrompt || !this.rpcClient?.isConnected) return;
    // Re-send the last user prompt
    this.handleSubmit(this.lastUserPrompt);
  }

  private handleRestart(): void {
    // Clear error states and respawn pi
    this.clearErrorState();
    this.clearSystemMessages();
    this.showLoadingState();
    const cwd = this.getVaultPath();
    this.rpcClient?.kill();
    // Restart = new session (don't continue old one)
    this.rpcClient?.spawn(cwd, this.plugin.settings, true, false);
  }

  private handleAbort(): void {
    this.rpcClient?.abort();
  }

  private async handleModelPicker(): Promise<void> {
    if (!this.rpcClient?.isConnected) return;
    try {
      const data = await this.rpcClient.getAvailableModels();
      if (!data.models || data.models.length === 0) return;

      const modal = new ModelPickerModal(this.app, data.models, async (model) => {
        if (!model || !this.rpcClient) return;
        try {
          await this.rpcClient.setModel(model.provider, model.id);
          await this.rpcClient.getState();
        } catch {}
      });
      modal.open();
    } catch {}
  }

  private async handleThinkingCycle(): Promise<void> {
    if (!this.rpcClient?.isConnected) return;
    try {
      await this.rpcClient.cycleThinkingLevel();
      await this.rpcClient.getState();
    } catch {}
  }

  private async handleNewSession(): Promise<void> {
    if (!this.rpcClient?.isConnected) return;
    try {
      this.messagesEl?.empty();
      this.showLoadingState();
      this.inputBar?.setStreaming(true);

      const result = await this.rpcClient.newSession();
      this.clearLoadingState();
      this.inputBar?.setStreaming(false);

      if (!result.cancelled) {
        this.currentRenderer?.unload();
        this.currentRenderer = null;
        this.currentMessageEl = null;
        this.toolRenderer?.clear();
        this.showEmptyState();
        await this.rpcClient.getState();
      }
    } catch {
      this.clearLoadingState();
      this.inputBar?.setStreaming(false);
    }
  }

  private async handleSessionPicker(): Promise<void> {
    const sessionDir = this.getSessionDir();
    const fs = window.require("fs") as typeof import("fs");
    const pathMod = window.require("path") as typeof import("path");

    let files: string[];
    try {
      files = fs.readdirSync(sessionDir)
        .filter((f: string) => f.endsWith(".jsonl"))
        .sort().reverse(); // newest first by filename
    } catch {
      return; // no sessions yet
    }

    if (files.length === 0) return;

    // Build session list with preview (first user message)
    const sessions: Array<{ file: string; path: string; preview: string; mtime: number }> = [];
    for (const file of files.slice(0, MAX_SESSION_FILES)) {
      const fullPath = pathMod.join(sessionDir, file);
      const stat = fs.statSync(fullPath);
      let preview = file;
      try {
        // Read first few lines to find the first user message
        const content = fs.readFileSync(fullPath, "utf-8");
        const lines = content.split("\n").slice(0, SESSION_PREVIEW_SCAN_LINES);
        for (const line of lines) {
          if (!line) continue;
          try {
            const entry = JSON.parse(line);
            if (entry.message?.role === "user") {
              const text = typeof entry.message.content === "string"
                ? entry.message.content
                : entry.message.content?.find?.((c: any) => c.type === "text")?.text ?? "";
              if (text) {
                preview = text.slice(0, 80);
                break;
              }
            }
          } catch {}
        }
      } catch {}
      sessions.push({ file, path: fullPath, preview, mtime: stat.mtimeMs });
    }

    // Sort by modification time (newest first)
    sessions.sort((a, b) => b.mtime - a.mtime);

    // Show picker
    const modal = new SessionPickerModal(this.app, sessions, async (session) => {
      if (!session || !this.rpcClient) return;
      try {
        this.messagesEl?.empty();
        this.showLoadingState();
        this.inputBar?.setStreaming(true);

        const result = await this.rpcClient.switchSession(session.path);
        this.clearLoadingState();
        this.inputBar?.setStreaming(false);

        if (!(result as any)?.cancelled) {
          this.currentRenderer?.unload();
          this.currentRenderer = null;
          this.currentMessageEl = null;
          this.toolRenderer?.clear();
          await this.rpcClient.getState();
          await this.reloadConversation();
        }
      } catch (err) {
        this.clearLoadingState();
        this.inputBar?.setStreaming(false);
        this.showSystemMessage(`Failed to switch: ${err instanceof Error ? err.message : String(err)}`, true);
      }
    });
    modal.open();
  }

  // -----------------------------------------------------------------------
  // Drag & drop files into context
  // -----------------------------------------------------------------------

  private setupDragDrop(target: HTMLElement): void {
    target.addEventListener("dragover", (e: DragEvent) => {
      if (e.dataTransfer?.types.includes("text/plain") ||
          e.dataTransfer?.types.includes("Files")) {
        e.preventDefault();
        e.stopPropagation();
        if (e.dataTransfer) e.dataTransfer.dropEffect = "copy";
        target.addClass("pi-drop-active");
      }
    });

    target.addEventListener("dragleave", (e: DragEvent) => {
      if (!target.contains(e.relatedTarget as Node)) {
        target.removeClass("pi-drop-active");
      }
    });

    target.addEventListener("drop", (e: DragEvent) => {
      e.preventDefault();
      e.stopPropagation();
      target.removeClass("pi-drop-active");

      const paths: string[] = [];
      const pathMod = window.require("path") as typeof import("path");
      const basePath = this.getVaultPath();

      // Obsidian internal drag
      const textData = e.dataTransfer?.getData("text/plain");
      if (textData) {
        const file = this.app.vault.getAbstractFileByPath(textData);
        if (file) {
          paths.push(pathMod.join(basePath, file.path));
        }
      }

      // External file drop
      const files = e.dataTransfer?.files;
      if (files && files.length > 0) {
        for (let i = 0; i < files.length; i++) {
          const fp = (files[i] as any).path;
          if (fp) paths.push(fp);
        }
      }

      if (paths.length > 0) {
        for (const p of paths) {
          const name = p.split(/[\/\\]/).pop() ?? p;
          this.inputBar?.addFile(p, name);
        }
        this.inputBar?.focus();
      }
    });
  }

  private getSessionDir(): string {
    const pathMod = window.require("path") as typeof import("path");
    return pathMod.join(this.getVaultPath(), ".pi", "chat-sessions");
  }

  // -----------------------------------------------------------------------
  // Rendering helpers
  // -----------------------------------------------------------------------

  private renderUserMessage(msg: UserMessage): void {
    if (!this.messagesEl) return;
    const el = this.messagesEl.createDiv("pi-message pi-message-user");
    const text = typeof msg.content === "string"
      ? msg.content
      : msg.content
          .filter((c) => c.type === "text")
          .map((c) => (c as { text: string }).text)
          .join("\n");
    el.createDiv("pi-message-text").setText(text);
    if (msg.timestamp) this.addTimestamp(el, msg.timestamp);
    this.scrollToBottom();
  }

  private async finalizeAssistantMessage(msg: AssistantMessage): Promise<void> {
    if (!this.currentRenderer || !this.currentMessageEl) return;

    const state = this.streamHandler?.getState();

    // Render thinking block if present
    if (state?.thinking) {
      renderThinkingBlock(this.currentMessageEl, state.thinking, false);
      // Move it before the rendered content
      const thinkingEl = this.currentMessageEl.querySelector(".pi-thinking-block");
      if (thinkingEl) {
        this.currentMessageEl.insertBefore(thinkingEl, this.currentMessageEl.firstChild);
      }
    }

    // Extract text from the final message
    const text = msg.content
      .filter((c: ContentBlock) => c.type === "text")
      .map((c) => (c as { text: string }).text)
      .join("\n");

    // Render images
    for (const block of msg.content) {
      if (block.type === "image") {
        this.currentRenderer.renderImage(
          (block as any).mimeType ?? "image/png",
          (block as any).data ?? "",
        );
      }
    }

    // Finalize with full markdown rendering
    if (text) {
      await this.currentRenderer.finalize(text);
      this.lastAssistantText = text;
    }

    // If this message had no text (just tool calls), collapse the empty block to zero height.
    // Don't remove it — tool blocks are siblings and removal can cause DOM reflow issues.
    if (!text && this.currentMessageEl) {
      this.currentMessageEl.addClass("pi-message-empty");
      this.currentRenderer = null;
      this.currentMessageEl = null;
      return;
    }

    // Add message actions (copy, retry) and timestamp
    if (this.currentMessageEl) {
      if (text) {
        addMessageActions(this.currentMessageEl, text, {
          onRetry: () => this.handleRetry(),
        });
      }
      if (msg.timestamp) this.addTimestamp(this.currentMessageEl, msg.timestamp);
    }

    this.currentRenderer = null;
    this.currentMessageEl = null;
    this.scrollToBottom();
  }

  private showSystemMessage(text: string, isError = false): void {
    if (!this.messagesEl) return;
    const el = this.messagesEl.createDiv(`pi-system-message ${isError ? "pi-system-error" : ""}`);
    el.setText(text);
    this.scrollToBottom();
  }

  private clearSystemMessages(): void {
    this.messagesEl?.querySelectorAll(".pi-system-message").forEach((el) => el.remove());
  }

  // --- Loading state ---

  private showLoadingState(): void {
    if (!this.messagesEl) return;
    const el = this.messagesEl.createDiv("pi-loading-state");
    el.createDiv("pi-loading-spinner");
    el.createDiv({ text: "Starting pi...", cls: "pi-loading-text" });
  }

  private clearLoadingState(): void {
    this.messagesEl?.querySelectorAll(".pi-loading-state").forEach((el) => el.remove());
  }

  // --- Error state with reconnect ---

  private showErrorState(message: string): void {
    if (!this.messagesEl) return;
    // Remove any existing error state
    this.clearErrorState();

    const el = this.messagesEl.createDiv("pi-error-state");
    el.createEl("div", { text: "⚠️ " + message, cls: "pi-error-message" });
    const restartBtn = el.createEl("button", { text: "Restart Pi", cls: "pi-error-restart" });
    restartBtn.addEventListener("click", () => this.handleRestart());
  }

  private clearErrorState(): void {
    this.messagesEl?.querySelectorAll(".pi-error-state").forEach((el) => el.remove());
  }

  private showEmptyState(): void {
    if (!this.messagesEl) return;
    // Only show if no messages exist
    if (this.messagesEl.querySelectorAll(".pi-message").length > 0) return;

    const emptyEl = this.messagesEl.createDiv("pi-empty-state");
    emptyEl.createEl("div", { text: "🤖", cls: "pi-empty-icon" });
    emptyEl.createEl("div", { text: "Pi Chat", cls: "pi-empty-title" });
    emptyEl.createEl("div", {
      text: "Ask pi anything. It has access to your vault, tools, and extensions.",
      cls: "pi-empty-subtitle",
    });
  }

  private clearEmptyState(): void {
    this.messagesEl?.querySelectorAll(".pi-empty-state").forEach((el) => el.remove());
  }

  private scrollToBottom(): void {
    if (!this.autoScroll || !this.messagesEl) return;
    // Double-rAF: first frame lets DOM layout, second frame scrolls accurately
    requestAnimationFrame(() => {
      requestAnimationFrame(() => {
        if (this.messagesEl) {
          this.messagesEl.scrollTop = this.messagesEl.scrollHeight;
        }
      });
    });
  }

  private getVaultPath(): string {
    try {
      return (this.app.vault.adapter as FileSystemAdapter).getBasePath();
    } catch {
      return process.cwd();
    }
  }

  // -----------------------------------------------------------------------
  // Session reload (feature 8)
  // -----------------------------------------------------------------------

  private async reloadConversation(): Promise<void> {
    if (!this.rpcClient?.isConnected || !this.messagesEl) return;

    try {
      const data = await this.rpcClient.getMessages();
      if (!data.messages || data.messages.length === 0) {
        this.showEmptyState();
        return;
      }

      // Clear existing UI
      this.messagesEl.empty();
      this.clearEmptyState();

      // Render each historical message
      for (const msg of data.messages) {
        if (msg.role === "user") {
          this.renderUserMessage(msg as UserMessage);
        } else if (msg.role === "assistant") {
          await this.renderHistoricalAssistant(msg as AssistantMessage);
        } else if (msg.role === "toolResult") {
          this.renderHistoricalToolResult(msg as ToolResultMessage);
        }
      }

      this.scrollToBottom();
    } catch {
      // If get_messages fails, just show empty state
      this.showEmptyState();
    }
  }

  private async renderHistoricalAssistant(msg: AssistantMessage): Promise<void> {
    if (!this.messagesEl) return;

    // Text
    const text = msg.content
      .filter((c: ContentBlock) => c.type === "text")
      .map((c) => (c as { text: string }).text)
      .join("\n");

    // Skip tool-call-only assistant messages — the tool results render separately
    if (!text) return;

    const el = this.messagesEl.createDiv("pi-message pi-message-assistant");

    // Thinking
    const thinkingBlocks = msg.content.filter((c: ContentBlock) => c.type === "thinking");
    if (thinkingBlocks.length > 0) {
      const thinking = thinkingBlocks.map((c) => (c as any).thinking).join("\n");
      renderThinkingBlock(el, thinking, false);
    }

    if (text) {
      const renderEl = el.createDiv("pi-message-rendered");
      await MarkdownRenderer.render(this.app, text, renderEl, "", this);
      injectCodeCopyButtons(renderEl);

      addMessageActions(el, text, {
        onRetry: () => this.handleRetry(),
      });

      this.lastAssistantText = text;
    }

    // Timestamp
    if (msg.timestamp) {
      this.addTimestamp(el, msg.timestamp);
    }
  }

  private renderHistoricalToolResult(msg: ToolResultMessage): void {
    if (!this.messagesEl) return;

    const text = msg.content
      .filter((c) => c.type === "text")
      .map((c) => (c as { text: string }).text)
      .join("\n");

    // Render as a simple collapsed tool block
    const blockEl = this.messagesEl.createDiv("pi-tool-call");
    const headerEl = blockEl.createDiv("pi-tool-header");
    headerEl.createSpan("pi-tool-status").setText(msg.isError ? "❌" : "✅");
    headerEl.createSpan("pi-tool-title").setText(msg.toolName);
    headerEl.addEventListener("click", () => {
      blockEl.toggleClass("expanded", !blockEl.hasClass("expanded"));
    });

    if (text) {
      const bodyEl = blockEl.createDiv("pi-tool-body");
      const preEl = bodyEl.createEl("pre", { cls: "pi-tool-output" });
      const display = text.length > 10000
        ? text.slice(0, 10000) + `\n\n[Truncated: ${text.length} chars total]`
        : text;
      preEl.setText(display);
    }
  }

  // -----------------------------------------------------------------------
  // Tool call summary (expandable)
  // -----------------------------------------------------------------------

  private renderToolCallSummary(container: HTMLElement, toolCalls: Array<{ name: string; arguments: Record<string, unknown> }>): void {
    for (const tc of toolCalls) {
      const blockEl = container.createDiv("pi-tool-call");
      const headerEl = blockEl.createDiv("pi-tool-header");
      headerEl.createSpan("pi-tool-status").setText("🔧");
      headerEl.createSpan("pi-tool-title").setText(tc.name);
      headerEl.addEventListener("click", () => {
        blockEl.classList.toggle("expanded");
      });

      const bodyEl = blockEl.createDiv("pi-tool-body");
      const argsStr = JSON.stringify(tc.arguments, null, 2);
      const display = argsStr.length > 1000 ? argsStr.slice(0, 1000) + "\n..." : argsStr;
      bodyEl.createEl("pre", { cls: "pi-tool-output", text: display });
    }
  }

  // -----------------------------------------------------------------------
  // Timestamps (feature 11)
  // -----------------------------------------------------------------------

  private addTimestamp(messageEl: HTMLElement, timestamp: number): void {
    const date = new Date(timestamp);
    const timeStr = date.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
    messageEl.createDiv({ text: timeStr, cls: "pi-message-timestamp" });
  }

  // -----------------------------------------------------------------------
  // Expand/collapse all tools (feature 9)
  // -----------------------------------------------------------------------

  private toggleAllTools(): void {
    if (!this.messagesEl) return;
    this.allToolsExpanded = !this.allToolsExpanded;
    const blocks = this.messagesEl.querySelectorAll(".pi-tool-call");
    for (const block of Array.from(blocks)) {
      if (this.allToolsExpanded) {
        block.classList.add("expanded");
      } else {
        block.classList.remove("expanded");
      }
    }
  }

  // -----------------------------------------------------------------------
  // Search (feature 12)
  // -----------------------------------------------------------------------

  private toggleSearch(): void {
    if (this.searchEl) {
      this.hideSearch();
    } else {
      this.showSearch();
    }
  }

  private showSearch(): void {
    if (!this.messagesEl || this.searchEl) return;

    this.searchEl = this.messagesEl.parentElement!.createDiv("pi-search-bar");
    // Insert before messages
    this.messagesEl.parentElement!.insertBefore(this.searchEl, this.messagesEl);

    this.searchInputEl = this.searchEl.createEl("input", {
      cls: "pi-search-input",
      attr: { type: "text", placeholder: "Search messages..." },
    });

    const closeBtn = this.searchEl.createEl("button", { cls: "pi-search-close", text: "✕" });
    closeBtn.addEventListener("click", () => this.hideSearch());

    this.searchInputEl.addEventListener("input", () => {
      this.filterMessages(this.searchInputEl?.value ?? "");
    });

    this.searchInputEl.addEventListener("keydown", (e: KeyboardEvent) => {
      if (e.key === "Escape") this.hideSearch();
    });

    this.searchInputEl.focus();
  }

  private hideSearch(): void {
    if (this.searchEl) {
      this.searchEl.remove();
      this.searchEl = null;
      this.searchInputEl = null;
      // Show all messages
      this.filterMessages("");
    }
  }

  private filterMessages(query: string): void {
    if (!this.messagesEl) return;
    const lower = query.toLowerCase();
    const messages = this.messagesEl.querySelectorAll(".pi-message, .pi-tool-call, .pi-system-message");

    for (const el of Array.from(messages)) {
      if (!lower) {
        (el as HTMLElement).style.display = "";
      } else {
        const text = (el as HTMLElement).textContent?.toLowerCase() ?? "";
        (el as HTMLElement).style.display = text.includes(lower) ? "" : "none";
      }
    }
  }

  // -----------------------------------------------------------------------
  // Public API (for plugin integration)
  // -----------------------------------------------------------------------

  /** Send text to the chat (used by "Send to pi chat" commands). */
  sendText(text: string): void {
    this.inputBar?.setText(text);
    this.inputBar?.focus();
  }

  /** Check if pi is connected. */
  get isConnected(): boolean {
    return this.rpcClient?.isConnected ?? false;
  }
}

// ---------------------------------------------------------------------------
// Session Picker Modal
// ---------------------------------------------------------------------------

interface SessionEntry {
  file: string;
  path: string;
  preview: string;
  mtime: number;
}

// ---------------------------------------------------------------------------
// Model Picker Modal
// ---------------------------------------------------------------------------

import type { Model } from "./types";

class ModelPickerModal extends SuggestModal<Model> {
  private models: Model[];
  private callback: (model: Model | null) => void;
  private picked = false;

  constructor(app: App, models: Model[], callback: (model: Model | null) => void) {
    super(app);
    this.models = models;
    this.callback = callback;
    this.setPlaceholder("Search models...");
  }

  getSuggestions(query: string): Model[] {
    if (!query) return this.models;
    const lower = query.toLowerCase();
    return this.models.filter((m) =>
      m.name.toLowerCase().includes(lower) ||
      m.id.toLowerCase().includes(lower) ||
      m.provider.toLowerCase().includes(lower)
    );
  }

  renderSuggestion(model: Model, el: HTMLElement): void {
    const row = el.createDiv("pi-model-item");
    row.createDiv({ text: model.name, cls: "pi-model-name" });
    const meta = `${model.provider} · ${model.contextWindow.toLocaleString()} ctx` +
      (model.reasoning ? " · reasoning" : "") +
      (model.cost ? ` · $${model.cost.input}/$${model.cost.output}` : "");
    row.createDiv({ text: meta, cls: "pi-model-meta" });
  }

  onChooseSuggestion(model: Model): void {
    this.picked = true;
    this.callback(model);
  }

  onClose(): void {
    super.onClose();
    if (!this.picked) this.callback(null);
  }
}

// ---------------------------------------------------------------------------
// Session Picker Modal
// ---------------------------------------------------------------------------

class SessionPickerModal extends SuggestModal<SessionEntry> {
  private sessions: SessionEntry[];
  private callback: (session: SessionEntry | null) => void;
  private picked = false;

  constructor(app: App, sessions: SessionEntry[], callback: (session: SessionEntry | null) => void) {
    super(app);
    this.sessions = sessions;
    this.callback = callback;
    this.setPlaceholder("Pick a session...");
  }

  getSuggestions(query: string): SessionEntry[] {
    if (!query) return this.sessions;
    const lower = query.toLowerCase();
    return this.sessions.filter((s) => s.preview.toLowerCase().includes(lower));
  }

  renderSuggestion(session: SessionEntry, el: HTMLElement): void {
    const date = new Date(session.mtime);
    const timeStr = date.toLocaleDateString() + " " + date.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });

    const row = el.createDiv("pi-session-item");
    row.createDiv({ text: session.preview, cls: "pi-session-preview" });
    row.createDiv({ text: timeStr, cls: "pi-session-time" });
  }

  onChooseSuggestion(session: SessionEntry): void {
    this.picked = true;
    this.callback(session);
  }

  onClose(): void {
    super.onClose();
    if (!this.picked) this.callback(null);
  }
}
