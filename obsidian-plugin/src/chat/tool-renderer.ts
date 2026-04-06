// ============================================================================
// Tool Renderer
// Renders tool call blocks (collapsible) in the chat view.
// ============================================================================

import type {
  ToolExecutionStartEvent,
  ToolExecutionUpdateEvent,
  ToolExecutionEndEvent,
  ContentBlock,
} from "./types";
import type { App } from "obsidian";

// ---------------------------------------------------------------------------
// Tool display config per tool type
// ---------------------------------------------------------------------------

interface ToolDisplayConfig {
  icon: string;
  headerText: (args: Record<string, unknown>) => string;
}

const TOOL_DISPLAY: Record<string, ToolDisplayConfig> = {
  bash: {
    icon: "⚡",
    headerText: (args) => `bash: ${String(args.command ?? "").slice(0, 80)}`,
  },
  read: {
    icon: "📄",
    headerText: (args) => `read: ${args.path ?? ""}`,
  },
  write: {
    icon: "✏️",
    headerText: (args) => `write: ${args.path ?? ""}`,
  },
  edit: {
    icon: "🔧",
    headerText: (args) => `edit: ${args.path ?? ""}`,
  },
  web_search: {
    icon: "🔍",
    headerText: (args) => `search: ${args.query ?? args.queries ?? ""}`,
  },
  fetch_content: {
    icon: "🌐",
    headerText: (args) => `fetch: ${args.url ?? args.urls ?? ""}`,
  },
};

function getToolDisplay(toolName: string): ToolDisplayConfig {
  // Check exact match
  if (TOOL_DISPLAY[toolName]) return TOOL_DISPLAY[toolName];

  // Category-based matching
  if (toolName.startsWith("obsidian_")) {
    return { icon: "🔮", headerText: (args) => `${toolName}: ${args.path ?? args.query ?? ""}` };
  }
  if (toolName.startsWith("bc_")) {
    return { icon: "📊", headerText: (args) => `${toolName}: ${args.entity ?? args.item_no ?? ""}` };
  }
  if (toolName.startsWith("notion_")) {
    return { icon: "📝", headerText: (args) => `${toolName}: ${args.page_id ?? args.query ?? ""}` };
  }
  if (toolName.startsWith("graph_")) {
    return { icon: "🕸️", headerText: (args) => `${toolName}: ${args.query ?? ""}` };
  }
  if (toolName.startsWith("email_")) {
    return { icon: "📧", headerText: (args) => `${toolName}: ${args.query ?? args.subject ?? ""}` };
  }

  // Default
  return { icon: "🔧", headerText: () => toolName };
}

// ---------------------------------------------------------------------------
// ToolBlock — a single rendered tool call
// ---------------------------------------------------------------------------

export interface ToolBlock {
  toolCallId: string;
  toolName: string;
  element: HTMLElement;
  bodyEl: HTMLElement;
  statusEl: HTMLElement;
  update(event: ToolExecutionUpdateEvent): void;
  finish(event: ToolExecutionEndEvent): void;
}

// ---------------------------------------------------------------------------
// ToolRenderer — creates and manages tool call blocks
// ---------------------------------------------------------------------------

export class ToolRenderer {
  private blocks = new Map<string, ToolBlock>();
  private app: App | null = null;

  /** Set the Obsidian app reference for opening files. */
  setApp(app: App): void {
    this.app = app;
  }

  /** Create a new tool block when execution starts. */
  createBlock(container: HTMLElement, event: ToolExecutionStartEvent): ToolBlock {
    const display = getToolDisplay(event.toolName);

    const blockEl = container.createDiv("pi-tool-call");
    blockEl.dataset.toolCallId = event.toolCallId;

    // Header (clickable to expand/collapse)
    const headerEl = blockEl.createDiv("pi-tool-header");

    const statusEl = headerEl.createSpan("pi-tool-status");
    statusEl.setText("⏳");

    const iconEl = headerEl.createSpan("pi-tool-icon");
    iconEl.setText(display.icon);

    const titleEl = headerEl.createSpan("pi-tool-title");
    titleEl.setText(display.headerText(event.args));

    headerEl.addEventListener("click", () => {
      blockEl.toggleClass("expanded", !blockEl.hasClass("expanded"));
    });

    // Open-in-vault button for file-related tools
    const filePath = this.extractFilePath(event.toolName, event.args);
    if (filePath) {
      const openBtn = headerEl.createSpan({ cls: "pi-tool-open", attr: { title: `Open ${filePath}` } });
      openBtn.setText("↗");
      openBtn.addEventListener("click", (e) => {
        e.stopPropagation();
        if (this.app) {
          const file = this.app.vault.getAbstractFileByPath(filePath);
          if (file) {
            this.app.workspace.openLinkText(filePath, "", false);
          }
        }
      });
    }

    // Body (hidden by default)
    const bodyEl = blockEl.createDiv("pi-tool-body");

    // Args section
    const argsEl = bodyEl.createDiv("pi-tool-args");
    const argsSummary = this.formatArgs(event.toolName, event.args);
    if (argsSummary) {
      const argsPreEl = argsEl.createEl("pre");
      argsPreEl.setText(argsSummary);
    }

    // Result section (populated on finish)
    const resultEl = bodyEl.createDiv("pi-tool-result");

    const block: ToolBlock = {
      toolCallId: event.toolCallId,
      toolName: event.toolName,
      element: blockEl,
      bodyEl,
      statusEl,

      update: (updateEvent: ToolExecutionUpdateEvent) => {
        // Show streaming partial result
        resultEl.empty();
        const partialText = this.extractText(updateEvent.partialResult.content);
        if (partialText) {
          const preEl = resultEl.createEl("pre", { cls: "pi-tool-output" });
          preEl.setText(partialText.slice(0, 5000)); // cap preview at 5KB
        }
      },

      finish: (endEvent: ToolExecutionEndEvent) => {
        // Update status
        statusEl.setText(endEvent.isError ? "❌" : "✅");
        blockEl.addClass(endEvent.isError ? "pi-tool-error" : "pi-tool-success");

        // Render full result
        resultEl.empty();
        const resultText = this.extractText(endEvent.result.content);
        if (resultText) {
          const preEl = resultEl.createEl("pre", { cls: "pi-tool-output" });
          // Cap at 10KB for display
          const display = resultText.length > 10000
            ? resultText.slice(0, 10000) + `\n\n[Truncated: ${resultText.length} chars total]`
            : resultText;
          preEl.setText(display);
        }

        // Add copy button
        if (resultText) {
          const copyBtn = resultEl.createEl("button", {
            cls: "pi-tool-copy",
            text: "📋 Copy",
          });
          copyBtn.addEventListener("click", (e) => {
            e.stopPropagation();
            navigator.clipboard.writeText(resultText);
            copyBtn.setText("✅ Copied");
            setTimeout(() => copyBtn.setText("📋 Copy"), 2000);
          });
        }
      },
    };

    this.blocks.set(event.toolCallId, block);
    return block;
  }

  /** Route an update event to the correct block. */
  handleUpdate(event: ToolExecutionUpdateEvent): void {
    this.blocks.get(event.toolCallId)?.update(event);
  }

  /** Route an end event to the correct block. */
  handleEnd(event: ToolExecutionEndEvent): void {
    const block = this.blocks.get(event.toolCallId);
    if (block) {
      block.finish(event);
      this.blocks.delete(event.toolCallId);
    }
  }

  /** Get count of in-flight tool calls. */
  get activeCount(): number {
    return this.blocks.size;
  }

  /** Clear all tracked blocks. */
  clear(): void {
    this.blocks.clear();
  }

  // -----------------------------------------------------------------------
  // Internal
  // -----------------------------------------------------------------------

  /** Extract a vault-relative file path from tool args, if applicable. */
  private extractFilePath(toolName: string, args: Record<string, unknown>): string | null {
    // Tools that operate on vault files
    const fileTools = [
      "obsidian_read", "obsidian_write", "obsidian_append", "obsidian_open",
      "obsidian_move", "obsidian_properties", "obsidian_links",
      "obsidian_graph", "obsidian_bases_read", "read", "write", "edit",
    ];
    if (fileTools.includes(toolName) && typeof args.path === "string") {
      return args.path as string;
    }
    return null;
  }

  private formatArgs(toolName: string, args: Record<string, unknown>): string {
    if (toolName === "bash" && args.command) {
      return String(args.command);
    }
    if ((toolName === "read" || toolName === "write" || toolName === "edit") && args.path) {
      return String(args.path);
    }
    // Default: compact JSON
    const json = JSON.stringify(args, null, 2);
    return json.length > 500 ? json.slice(0, 500) + "\n..." : json;
  }

  private extractText(content: ContentBlock[]): string {
    return content
      .filter((c) => c.type === "text")
      .map((c) => (c as { text: string }).text)
      .join("\n");
  }
}
