// ============================================================================
// Status Bar — split into TopBar (session controls) and FooterBar (model/status)
// ============================================================================

import type { GetStateData, GetSessionStatsData } from "./types";

// ---------------------------------------------------------------------------
// Types
// ---------------------------------------------------------------------------

export type ModelClickCallback = () => Promise<void> | void;
export type ThinkingClickCallback = () => void;
export type NewSessionCallback = () => void;
export type ToggleToolsCallback = () => void;
export type SearchCallback = () => void;
export type SessionPickerCallback = () => void;

// ---------------------------------------------------------------------------
// StatusBar — wraps TopBar + FooterBar, same external API as before
// ---------------------------------------------------------------------------

export class StatusBar {
  private topBar: TopBar;
  private footerBar: FooterBar;

  constructor(
    topParent: HTMLElement,
    onModelClick: ModelClickCallback,
    onThinkingClick: ThinkingClickCallback,
    onNewSession: NewSessionCallback,
    onToggleTools: ToggleToolsCallback = () => {},
    onSearch: SearchCallback = () => {},
    onSessionPicker: SessionPickerCallback = () => {},
  ) {
    this.topBar = new TopBar(topParent, onNewSession, onSessionPicker, onSearch, onToggleTools);
    // Footer is created later via createFooter() — needs to go after messages + input
    this.footerBar = new FooterBar(onModelClick, onThinkingClick);
  }

  /** Call after input bar is created to insert footer in the right place. */
  createFooter(parentEl: HTMLElement): void {
    this.footerBar.mount(parentEl);
  }

  updateState(state: GetStateData): void {
    this.footerBar.updateState(state);
  }

  updateStats(stats: GetSessionStatsData): void {
    this.footerBar.updateStats(stats);
  }

  setStreaming(streaming: boolean): void {
    this.footerBar.setStreaming(streaming);
  }

  setExtensionStatus(key: string, text?: string): void {
    // Not shown for now — could add to footer if needed
  }

  setCompacting(compacting: boolean): void {
    this.footerBar.setCompacting(compacting);
  }
}

// ---------------------------------------------------------------------------
// TopBar — minimal: session picker, new session, search, toggle tools
// ---------------------------------------------------------------------------

class TopBar {
  private containerEl: HTMLElement;

  constructor(
    parentEl: HTMLElement,
    onNewSession: NewSessionCallback,
    onSessionPicker: SessionPickerCallback,
    onSearch: SearchCallback,
    onToggleTools: ToggleToolsCallback,
  ) {
    this.containerEl = parentEl.createDiv("pi-top-bar");

    const left = this.containerEl.createDiv("pi-top-left");
    left.createSpan({ text: "Pi Chat", cls: "pi-top-title" });

    const right = this.containerEl.createDiv("pi-top-right");

    this.addBtn(right, "📋", "Expand/collapse all tools", onToggleTools);
    this.addBtn(right, "🔍", "Search messages", onSearch);
    this.addBtn(right, "📂", "Switch session", onSessionPicker);
    this.addBtn(right, "➕", "New session", onNewSession);
  }

  private addBtn(parent: HTMLElement, icon: string, label: string, onClick: () => void): void {
    const btn = parent.createEl("button", {
      cls: "pi-top-btn clickable-icon",
      attr: { "aria-label": label, title: label },
    });
    btn.setText(icon);
    btn.addEventListener("click", onClick);
  }
}

// ---------------------------------------------------------------------------
// FooterBar — model, thinking, context %, cost, streaming indicator
// ---------------------------------------------------------------------------

class FooterBar {
  private containerEl: HTMLElement | null = null;
  private modelEl!: HTMLElement;
  private thinkingEl!: HTMLElement;
  private contextEl!: HTMLElement;
  private contextBarEl!: HTMLElement;
  private costEl!: HTMLElement;
  private streamIndicatorEl!: HTMLElement;

  private onModelClick: ModelClickCallback;
  private onThinkingClick: ThinkingClickCallback;

  // Buffer state updates before mount
  private pendingState: GetStateData | null = null;
  private pendingStats: GetSessionStatsData | null = null;

  constructor(onModelClick: ModelClickCallback, onThinkingClick: ThinkingClickCallback) {
    this.onModelClick = onModelClick;
    this.onThinkingClick = onThinkingClick;
  }

  mount(parentEl: HTMLElement): void {
    this.containerEl = parentEl.createDiv("pi-footer-bar");
    this.build();

    // Apply any buffered state
    if (this.pendingState) { this.updateState(this.pendingState); this.pendingState = null; }
    if (this.pendingStats) { this.updateStats(this.pendingStats); this.pendingStats = null; }
  }

  updateState(state: GetStateData): void {
    if (!this.containerEl) { this.pendingState = state; return; }

    if (state.model) {
      this.modelEl.setText(state.model.name);
      this.modelEl.title = `${state.model.provider}/${state.model.id} (click to cycle)`;
    } else {
      this.modelEl.setText("No model");
    }

    const level = state.thinkingLevel;
    if (level === "off") {
      this.thinkingEl.setText("🧠 off");
      this.thinkingEl.addClass("pi-status-dim");
    } else {
      this.thinkingEl.setText(`🧠 ${level}`);
      this.thinkingEl.removeClass("pi-status-dim");
    }
    this.thinkingEl.title = `Thinking: ${level} (click to cycle)`;

    this.setStreaming(state.isStreaming);

    if (state.isCompacting) {
      this.streamIndicatorEl.setText("📦 Compacting...");
      this.streamIndicatorEl.style.display = "";
    }
  }

  updateStats(stats: GetSessionStatsData): void {
    if (!this.containerEl) { this.pendingStats = stats; return; }

    if (stats.cost > 0) {
      this.costEl.setText(`$${stats.cost.toFixed(3)}`);
      this.costEl.style.display = "";
    }

    if (stats.contextUsage && stats.contextUsage.percent !== null) {
      const pct = Math.round(stats.contextUsage.percent);
      this.contextEl.setText(`${pct}%`);
      this.contextBarEl.style.width = `${pct}%`;
      const color = pct > 80 ? "var(--text-error)" : pct > 50 ? "var(--text-warning)" : "var(--text-success)";
      this.contextBarEl.style.backgroundColor = color;
      this.contextEl.title = `Context: ${stats.contextUsage.tokens?.toLocaleString() ?? "?"} / ${stats.contextUsage.contextWindow.toLocaleString()} tokens`;
    }
  }

  setStreaming(streaming: boolean): void {
    if (!this.streamIndicatorEl) return;
    if (streaming) {
      this.streamIndicatorEl.setText("● streaming");
      this.streamIndicatorEl.addClass("pi-streaming-active");
      this.streamIndicatorEl.style.display = "";
    } else {
      this.streamIndicatorEl.removeClass("pi-streaming-active");
      this.streamIndicatorEl.style.display = "none";
    }
  }

  setCompacting(compacting: boolean): void {
    if (!this.streamIndicatorEl) return;
    if (compacting) {
      this.streamIndicatorEl.setText("📦 compacting...");
      this.streamIndicatorEl.style.display = "";
    }
  }

  private build(): void {
    if (!this.containerEl) return;

    // Model (clickable)
    this.modelEl = this.containerEl.createSpan("pi-footer-model clickable-icon");
    this.modelEl.setText("...");
    this.modelEl.addEventListener("click", () => this.onModelClick());

    // Thinking (clickable)
    this.thinkingEl = this.containerEl.createSpan("pi-footer-thinking clickable-icon");
    this.thinkingEl.setText("🧠");
    this.thinkingEl.addEventListener("click", () => this.onThinkingClick());

    // Streaming indicator
    this.streamIndicatorEl = this.containerEl.createSpan("pi-footer-streaming");
    this.streamIndicatorEl.style.display = "none";

    // Spacer
    this.containerEl.createSpan("pi-status-spacer");

    // Cost
    this.costEl = this.containerEl.createSpan("pi-footer-cost");
    this.costEl.style.display = "none";

    // Context bar
    const ctxContainer = this.containerEl.createSpan("pi-status-context");
    const ctxBg = ctxContainer.createSpan("pi-context-bar-bg");
    this.contextBarEl = ctxBg.createSpan("pi-context-bar-fill");
    this.contextEl = ctxContainer.createSpan("pi-context-text");
  }
}
