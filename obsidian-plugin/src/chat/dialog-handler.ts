// ============================================================================
// Dialog Handler
// Maps pi extension_ui_request events to Obsidian modals and notices.
// ============================================================================

import { App, Modal, Notice, SuggestModal } from "obsidian";

/** Notice display durations by severity (ms) */
const NOTICE_DURATION = { info: 4000, warning: 6000, error: 8000 } as const;
import type {
  ExtensionUIRequest,
  ExtensionUIResponse,
  ConfirmUIRequest,
  SelectUIRequest,
  InputUIRequest,
  EditorUIRequest,
} from "./types";
import { isDialogRequest } from "./types";
import type { PiRpcClient } from "./pi-rpc-client";
import type { StatusBar } from "./status-bar";
import type { InputBar } from "./input-bar";

// ---------------------------------------------------------------------------
// DialogHandler
// ---------------------------------------------------------------------------

export class DialogHandler {
  private app: App;
  private rpcClient: PiRpcClient;
  private statusBar: StatusBar | null = null;
  private inputBar: InputBar | null = null;

  constructor(app: App, rpcClient: PiRpcClient) {
    this.app = app;
    this.rpcClient = rpcClient;
  }

  /** Wire up optional UI components for fire-and-forget handlers. */
  setComponents(statusBar: StatusBar, inputBar: InputBar): void {
    this.statusBar = statusBar;
    this.inputBar = inputBar;
  }

  /** Handle an extension UI request from pi. */
  async handle(request: ExtensionUIRequest): Promise<void> {
    switch (request.method) {
      case "confirm":
        await this.handleConfirm(request);
        break;
      case "select":
        await this.handleSelect(request);
        break;
      case "input":
        await this.handleInput(request);
        break;
      case "editor":
        await this.handleEditor(request);
        break;
      case "notify":
        this.handleNotify(request.message, request.notifyType);
        break;
      case "setStatus":
        this.statusBar?.setExtensionStatus(request.statusKey, request.statusText);
        break;
      case "setWidget":
        // Widget rendering could be added later
        break;
      case "setTitle":
        // Could update the view display text
        break;
      case "set_editor_text":
        this.inputBar?.setText(request.text);
        break;
    }
  }

  // -----------------------------------------------------------------------
  // Dialog methods (send response back to pi)
  // -----------------------------------------------------------------------

  private async handleConfirm(request: ConfirmUIRequest): Promise<void> {
    return new Promise((resolve) => {
      const modal = new ConfirmModal(this.app, request.title, request.message, (confirmed) => {
        this.sendResponse({ type: "extension_ui_response", id: request.id, confirmed });
        resolve();
      });
      modal.open();
    });
  }

  private async handleSelect(request: SelectUIRequest): Promise<void> {
    return new Promise((resolve) => {
      const modal = new SelectOptionModal(this.app, request.title, request.options, (value) => {
        if (value !== null) {
          this.sendResponse({ type: "extension_ui_response", id: request.id, value });
        } else {
          this.sendResponse({ type: "extension_ui_response", id: request.id, cancelled: true });
        }
        resolve();
      });
      modal.open();
    });
  }

  private async handleInput(request: InputUIRequest): Promise<void> {
    return new Promise((resolve) => {
      const modal = new TextInputModal(
        this.app,
        request.title,
        request.placeholder ?? "",
        false,
        (value) => {
          if (value !== null) {
            this.sendResponse({ type: "extension_ui_response", id: request.id, value });
          } else {
            this.sendResponse({ type: "extension_ui_response", id: request.id, cancelled: true });
          }
          resolve();
        },
      );
      modal.open();
    });
  }

  private async handleEditor(request: EditorUIRequest): Promise<void> {
    return new Promise((resolve) => {
      const modal = new TextInputModal(
        this.app,
        request.title,
        "",
        true,
        (value) => {
          if (value !== null) {
            this.sendResponse({ type: "extension_ui_response", id: request.id, value });
          } else {
            this.sendResponse({ type: "extension_ui_response", id: request.id, cancelled: true });
          }
          resolve();
        },
        request.prefill,
      );
      modal.open();
    });
  }

  private handleNotify(message: string, notifyType?: "info" | "warning" | "error"): void {
    new Notice(message, NOTICE_DURATION[notifyType ?? "info"]);
  }

  private sendResponse(response: ExtensionUIResponse): void {
    this.rpcClient.sendUIResponse(response);
  }
}

// ---------------------------------------------------------------------------
// Confirm Modal
// ---------------------------------------------------------------------------

class ConfirmModal extends Modal {
  private title: string;
  private message: string;
  private callback: (confirmed: boolean) => void;
  private responded = false;

  constructor(app: App, title: string, message: string, callback: (confirmed: boolean) => void) {
    super(app);
    this.title = title;
    this.message = message;
    this.callback = callback;
  }

  onOpen(): void {
    const { contentEl } = this;
    contentEl.empty();

    contentEl.createEl("h3", { text: this.title });
    contentEl.createEl("p", { text: this.message });

    const btnContainer = contentEl.createDiv("pi-modal-buttons");

    const yesBtn = btnContainer.createEl("button", { text: "Yes", cls: "mod-cta" });
    yesBtn.addEventListener("click", () => {
      this.responded = true;
      this.callback(true);
      this.close();
    });

    const noBtn = btnContainer.createEl("button", { text: "No" });
    noBtn.addEventListener("click", () => {
      this.responded = true;
      this.callback(false);
      this.close();
    });
  }

  onClose(): void {
    if (!this.responded) {
      this.callback(false);
    }
  }
}

// ---------------------------------------------------------------------------
// Select Modal (using SuggestModal)
// ---------------------------------------------------------------------------

class SelectOptionModal extends SuggestModal<string> {
  private title: string;
  private options: string[];
  private callback: (value: string | null) => void;
  private selected = false;

  constructor(app: App, title: string, options: string[], callback: (value: string | null) => void) {
    super(app);
    this.title = title;
    this.options = options;
    this.callback = callback;
    this.setPlaceholder(title);
  }

  getSuggestions(query: string): string[] {
    if (!query) return this.options;
    const lower = query.toLowerCase();
    return this.options.filter((o) => o.toLowerCase().includes(lower));
  }

  renderSuggestion(option: string, el: HTMLElement): void {
    el.createEl("div", { text: option });
  }

  onChooseSuggestion(option: string): void {
    this.selected = true;
    this.callback(option);
  }

  onClose(): void {
    super.onClose();
    if (!this.selected) {
      this.callback(null);
    }
  }
}

// ---------------------------------------------------------------------------
// Text Input Modal (for input and editor requests)
// ---------------------------------------------------------------------------

class TextInputModal extends Modal {
  private title: string;
  private placeholder: string;
  private multiline: boolean;
  private callback: (value: string | null) => void;
  private prefill: string;
  private responded = false;

  constructor(
    app: App,
    title: string,
    placeholder: string,
    multiline: boolean,
    callback: (value: string | null) => void,
    prefill = "",
  ) {
    super(app);
    this.title = title;
    this.placeholder = placeholder;
    this.multiline = multiline;
    this.callback = callback;
    this.prefill = prefill;
  }

  onOpen(): void {
    const { contentEl } = this;
    contentEl.empty();

    contentEl.createEl("h3", { text: this.title });

    let inputEl: HTMLInputElement | HTMLTextAreaElement;

    if (this.multiline) {
      inputEl = contentEl.createEl("textarea", {
        cls: "pi-modal-textarea",
        attr: { placeholder: this.placeholder, rows: "8" },
      });
    } else {
      inputEl = contentEl.createEl("input", {
        cls: "pi-modal-input",
        attr: { type: "text", placeholder: this.placeholder },
      });
    }

    if (this.prefill) {
      inputEl.value = this.prefill;
    }

    // Submit on Enter (for single-line) or button click
    if (!this.multiline) {
      inputEl.addEventListener("keydown", (e: KeyboardEvent) => {
        if (e.key === "Enter") {
          e.preventDefault();
          this.responded = true;
          this.callback(inputEl.value);
          this.close();
        }
      });
    }

    const btnContainer = contentEl.createDiv("pi-modal-buttons");
    const submitBtn = btnContainer.createEl("button", { text: "Submit", cls: "mod-cta" });
    submitBtn.addEventListener("click", () => {
      this.responded = true;
      this.callback(inputEl.value);
      this.close();
    });

    const cancelBtn = btnContainer.createEl("button", { text: "Cancel" });
    cancelBtn.addEventListener("click", () => {
      this.responded = true;
      this.callback(null);
      this.close();
    });

    // Focus the input
    setTimeout(() => inputEl.focus(), 50);
  }

  onClose(): void {
    if (!this.responded) {
      this.callback(null);
    }
  }
}
