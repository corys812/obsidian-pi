// ============================================================================
// Stream Handler
// Processes message_update events into accumulated state for rendering.
// ============================================================================

import type {
  MessageUpdateEvent,
  MessageEndEvent,
  AssistantMessageDelta,
  ToolCallContent,
} from "./types";

// ---------------------------------------------------------------------------
// Types
// ---------------------------------------------------------------------------

export interface StreamState {
  /** Accumulated assistant text so far */
  text: string;
  /** Accumulated thinking text (if any) */
  thinking: string;
  /** Whether currently in a thinking block */
  isThinking: boolean;
  /** Tool calls being built from streaming deltas */
  pendingToolCalls: Map<number, Partial<ToolCallContent>>;
  /** Completed tool calls (from toolcall_end) */
  completedToolCalls: ToolCallContent[];
  /** Whether streaming is active */
  active: boolean;
  /** Stop reason when done */
  stopReason: string | null;
  /** Error message if errored */
  error: string | null;
}

export type RenderCallback = (state: Readonly<StreamState>) => void;

// ---------------------------------------------------------------------------
// StreamHandler
// ---------------------------------------------------------------------------

export class StreamHandler {
  private state: StreamState = this.freshState();
  private renderCallback: RenderCallback | null = null;
  private debounceTimer: ReturnType<typeof setTimeout> | null = null;
  private debounceMs: number;
  private pendingRender = false;

  constructor(debounceMs = 100) {
    this.debounceMs = debounceMs;
  }

  /** Set the render callback. Called (debounced) when state changes. */
  onRender(callback: RenderCallback): void {
    this.renderCallback = callback;
  }

  /** Get current state snapshot. */
  getState(): Readonly<StreamState> {
    return this.state;
  }

  /** Reset to a fresh state (call before each new assistant message). */
  reset(): void {
    this.cancelDebounce();
    this.state = this.freshState();
  }

  /** Handle a message_update event (streaming delta). */
  handleUpdate(event: MessageUpdateEvent): void {
    const delta = event.assistantMessageEvent;
    this.applyDelta(delta);
    this.scheduleRender();
  }

  /** Handle a message_end event (finalize). */
  handleEnd(_event: MessageEndEvent): void {
    this.state.active = false;
    this.flushRender();
  }

  /** Manually trigger an immediate render (bypass debounce). */
  flush(): void {
    this.flushRender();
  }

  // -----------------------------------------------------------------------
  // Internal
  // -----------------------------------------------------------------------

  private freshState(): StreamState {
    return {
      text: "",
      thinking: "",
      isThinking: false,
      pendingToolCalls: new Map(),
      completedToolCalls: [],
      active: true,
      stopReason: null,
      error: null,
    };
  }

  private applyDelta(delta: AssistantMessageDelta): void {
    switch (delta.type) {
      case "text_start":
        // Text block started — nothing to accumulate yet
        break;

      case "text_delta":
        this.state.text += delta.delta;
        break;

      case "text_end":
        // Text block complete — text is already accumulated from deltas
        break;

      case "thinking_start":
        this.state.isThinking = true;
        break;

      case "thinking_delta":
        this.state.thinking += delta.delta;
        break;

      case "thinking_end":
        this.state.isThinking = false;
        break;

      case "toolcall_start":
        this.state.pendingToolCalls.set(delta.contentIndex, {});
        break;

      case "toolcall_delta":
        // Arguments are being streamed — we could accumulate but the full
        // tool call comes in toolcall_end, so we just note it's in progress.
        break;

      case "toolcall_end":
        this.state.pendingToolCalls.delete(delta.contentIndex);
        this.state.completedToolCalls.push(delta.toolCall);
        break;

      case "done":
        this.state.active = false;
        this.state.stopReason = delta.reason;
        break;

      case "error":
        this.state.active = false;
        this.state.error = delta.reason;
        break;
    }
  }

  private scheduleRender(): void {
    this.pendingRender = true;
    if (this.debounceTimer) return; // already scheduled

    this.debounceTimer = setTimeout(() => {
      this.debounceTimer = null;
      if (this.pendingRender) {
        this.pendingRender = false;
        this.renderCallback?.(this.state);
      }
    }, this.debounceMs);
  }

  private flushRender(): void {
    this.cancelDebounce();
    this.pendingRender = false;
    this.renderCallback?.(this.state);
  }

  private cancelDebounce(): void {
    if (this.debounceTimer) {
      clearTimeout(this.debounceTimer);
      this.debounceTimer = null;
    }
  }
}
