// ============================================================================
// Markdown Renderer
// Renders pi assistant message text into Obsidian-styled HTML.
// Uses Obsidian's MarkdownRenderer for completed messages,
// lightweight pre-rendering for streaming.
// ============================================================================

import { Component, MarkdownRenderer, setIcon, type App } from "obsidian";

/** Duration to show "copied" feedback before reverting (ms) */
const COPY_FEEDBACK_MS = 1500;

// ---------------------------------------------------------------------------
// MessageRenderer — manages lifecycle of a rendered message block
// ---------------------------------------------------------------------------

export class MessageRenderer extends Component {
  private app: App;
  private containerEl: HTMLElement;
  private isFinalized = false;
  private streamEl: HTMLElement | null = null;

  constructor(app: App, containerEl: HTMLElement) {
    super();
    this.app = app;
    this.containerEl = containerEl;
  }

  /**
   * Update the content during streaming (lightweight rendering).
   * Uses a <pre> wrapper for speed — no full markdown parse on every delta.
   */
  updateStreaming(text: string): void {
    if (this.isFinalized) return;

    if (!this.streamEl) {
      this.streamEl = this.containerEl.createDiv("pi-message-streaming");
    }

    // Clear and re-render. For streaming, we use a simple approach:
    // render text as-is with a blinking cursor at the end.
    // Code blocks get basic formatting.
    this.streamEl.empty();
    this.renderStreamingContent(this.streamEl, text);
  }

  /**
   * Finalize the message — render with full Obsidian markdown.
   * Replaces the streaming preview with rich rendered content.
   */
  async finalize(text: string): Promise<void> {
    this.isFinalized = true;

    // Remove streaming element
    if (this.streamEl) {
      this.streamEl.remove();
      this.streamEl = null;
    }

    // Render with Obsidian's full markdown pipeline
    const renderEl = this.containerEl.createDiv("pi-message-rendered");
    await MarkdownRenderer.render(this.app, text, renderEl, "", this);

    // Inject copy buttons on all code blocks
    injectCodeCopyButtons(renderEl);
  }

  /**
   * Render an image content block.
   */
  renderImage(mimeType: string, base64Data: string): HTMLElement {
    const imgEl = this.containerEl.createEl("img", {
      cls: "pi-message-image",
      attr: {
        src: `data:${mimeType};base64,${base64Data}`,
        alt: "Image from pi",
      },
    });
    return imgEl;
  }

  // -----------------------------------------------------------------------
  // Internal
  // -----------------------------------------------------------------------

  /**
   * Simple streaming renderer — fast, no full markdown parse.
   * Handles code blocks, inline code, and basic text.
   */
  private renderStreamingContent(container: HTMLElement, text: string): void {
    // Split by fenced code blocks
    const parts = text.split(/(```[\s\S]*?(?:```|$))/);

    for (const part of parts) {
      if (part.startsWith("```")) {
        // Code block
        const preEl = container.createEl("pre", { cls: "pi-stream-code" });
        const codeEl = preEl.createEl("code");

        // Extract language hint and code content
        const firstNewline = part.indexOf("\n");
        if (firstNewline > 3) {
          const lang = part.slice(3, firstNewline).trim();
          if (lang) preEl.addClass(`language-${lang}`);
          const code = part.slice(firstNewline + 1).replace(/```$/, "");
          codeEl.setText(code);
        } else {
          codeEl.setText(part.slice(3).replace(/```$/, ""));
        }
      } else if (part) {
        // Regular text — render as a simple text block
        const textEl = container.createEl("div", { cls: "pi-stream-text" });
        textEl.setText(part);
      }
    }

    // Append blinking cursor
    container.createEl("span", { cls: "pi-streaming-cursor", text: "▊" });
  }
}

// ---------------------------------------------------------------------------
// Thinking renderer — collapsible block for thinking content
// ---------------------------------------------------------------------------

// ---------------------------------------------------------------------------
// Code block copy buttons (injected after MarkdownRenderer.render)
// ---------------------------------------------------------------------------

export function injectCodeCopyButtons(container: HTMLElement): void {
  const codeBlocks = container.querySelectorAll("pre > code");
  for (const codeEl of Array.from(codeBlocks)) {
    const preEl = codeEl.parentElement;
    if (!preEl || preEl.querySelector(".pi-code-copy")) continue;

    preEl.addClass("pi-code-block-wrapper");
    const btn = preEl.createEl("button", { cls: "pi-code-copy", text: "Copy" });
    btn.addEventListener("click", (e) => {
      e.stopPropagation();
      navigator.clipboard.writeText(codeEl.textContent ?? "");
      btn.setText("✓");
      setTimeout(() => btn.setText("Copy"), COPY_FEEDBACK_MS);
    });
  }
}

// ---------------------------------------------------------------------------
// Message action bar (copy full message, retry)
// ---------------------------------------------------------------------------

export function addMessageActions(
  messageEl: HTMLElement,
  text: string,
  options?: { onRetry?: () => void },
): void {
  const bar = messageEl.createDiv("pi-message-actions");

  // Copy message
  const copyBtn = bar.createEl("button", { cls: "pi-action-icon", attr: { "aria-label": "Copy message", title: "Copy" } });
  setIcon(copyBtn, "copy");
  copyBtn.addEventListener("click", () => {
    navigator.clipboard.writeText(text);
    setIcon(copyBtn, "check");
    setTimeout(() => setIcon(copyBtn, "copy"), COPY_FEEDBACK_MS);
  });

  // Retry (only if callback provided)
  if (options?.onRetry) {
    const retryBtn = bar.createEl("button", { cls: "pi-action-icon", attr: { "aria-label": "Retry", title: "Retry" } });
    setIcon(retryBtn, "refresh-cw");
    retryBtn.addEventListener("click", () => options.onRetry!());
  }
}

// ---------------------------------------------------------------------------
// Thinking renderer — collapsible block for thinking content
// ---------------------------------------------------------------------------

export function renderThinkingBlock(container: HTMLElement, thinking: string, isStreaming: boolean): HTMLElement {
  const blockEl = container.createDiv("pi-thinking-block");
  
  const headerEl = blockEl.createDiv("pi-thinking-header");
  headerEl.setText(isStreaming ? "💭 Thinking..." : "💭 Thinking");
  headerEl.addEventListener("click", () => {
    blockEl.toggleClass("expanded", !blockEl.hasClass("expanded"));
  });

  const bodyEl = blockEl.createDiv("pi-thinking-body");
  bodyEl.setText(thinking);

  return blockEl;
}
