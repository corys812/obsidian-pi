// ============================================================================
// Input Bar
// Text input component at the bottom of the chat view.
// ============================================================================

import { FileSystemAdapter, TFile, type App } from "obsidian";

/** Max height of the textarea before it scrolls (px) */
const MAX_INPUT_HEIGHT = 120;
/** Max input history entries */
const MAX_HISTORY = 50;
/** Max autocomplete results shown */
const MAX_AUTOCOMPLETE = 10;

// ---------------------------------------------------------------------------
// Types
// ---------------------------------------------------------------------------

export type SubmitCallback = (text: string) => void;
export type AbortCallback = () => void;
export type SteerCallback = (text: string) => void;
export type FollowUpCallback = (text: string) => void;
export type CommandsProvider = () => Promise<Array<{ name: string; description?: string }>>;

// ---------------------------------------------------------------------------
// InputBar
// ---------------------------------------------------------------------------

export class InputBar {
  private app: App;
  private containerEl: HTMLElement;
  private textareaEl!: HTMLTextAreaElement;
  private submitBtn!: HTMLButtonElement;
  private abortBtn!: HTMLButtonElement;
  private onSubmit: SubmitCallback;
  private onAbort: AbortCallback;
  private onSteer: SteerCallback | null = null;
  private onFollowUp: FollowUpCallback | null = null;
  private steerBtn!: HTMLButtonElement;
  private followUpBtn!: HTMLButtonElement;
  private getCommands: CommandsProvider | null = null;
  private history: string[] = [];
  private historyIndex = -1;
  private _streaming = false;
  private autocompleteEl: HTMLElement | null = null;
  private autocompleteItems: Array<{ value: string; label: string }> = [];
  private autocompleteIndex = -1;
  private attachedFiles: Array<{ path: string; display: string }> = [];
  private attachmentsEl: HTMLElement | null = null;

  constructor(
    app: App,
    parentEl: HTMLElement,
    onSubmit: SubmitCallback,
    onAbort: AbortCallback,
  ) {
    this.app = app;
    this.onSubmit = onSubmit;
    this.onAbort = onAbort;
    this.containerEl = parentEl.createDiv("pi-chat-input");
    this.build();
  }

  /** Set a provider for slash command completions. */
  setCommandsProvider(provider: CommandsProvider): void {
    this.getCommands = provider;
  }

  /** Focus the input textarea. */
  focus(): void {
    this.textareaEl.focus();
  }

  /** Set callbacks for steer/follow-up during streaming. */
  setStreamingCallbacks(onSteer: SteerCallback, onFollowUp: FollowUpCallback): void {
    this.onSteer = onSteer;
    this.onFollowUp = onFollowUp;
  }

  /** Set streaming state — same input box, different buttons. */
  setStreaming(streaming: boolean): void {
    this._streaming = streaming;
    this.textareaEl.disabled = false; // always enabled
    this.textareaEl.placeholder = streaming
      ? "Type to steer pi... (Enter = steer, or click After)"
      : "Ask pi anything... (Enter to send, Shift+Enter for newline)";

    // Toggle button visibility
    this.submitBtn.style.display = streaming ? "none" : "";
    this.abortBtn.style.display = streaming ? "" : "none";
    this.steerBtn.style.display = streaming ? "" : "none";
    this.followUpBtn.style.display = streaming ? "" : "none";

    if (!streaming) {
      this.focus();
    }
  }

  /** Pre-fill the input text. */
  setText(text: string): void {
    this.textareaEl.value = text;
    this.autoResize();
  }

  /** Get current input text including attached file references. */
  getText(): string {
    return this.textareaEl.value;
  }

  /** Get the full prompt: text + any attached file @references. */
  getFullPrompt(): string {
    const text = this.textareaEl.value.trim();
    if (this.attachedFiles.length === 0) return text;
    const refs = this.attachedFiles.map(f => `@${f.path}`).join(" ");
    return `${refs} ${text}`.trim();
  }

  /** Add a file as an attached context reference. */
  addFile(absPath: string, displayName: string): void {
    // Don't add duplicates
    if (this.attachedFiles.some(f => f.path === absPath)) return;
    this.attachedFiles.push({ path: absPath, display: displayName });
    this.renderAttachments();
  }

  /** Clear all attached files. */
  clearFiles(): void {
    this.attachedFiles = [];
    this.renderAttachments();
  }

  private renderAttachments(): void {
    if (!this.attachmentsEl) {
      this.attachmentsEl = this.containerEl.createDiv("pi-attachments");
      // Insert before the input row
      const inputRow = this.containerEl.querySelector(".pi-input-row");
      if (inputRow) {
        this.containerEl.insertBefore(this.attachmentsEl, inputRow);
      }
    }

    this.attachmentsEl.empty();

    if (this.attachedFiles.length === 0) {
      this.attachmentsEl.style.display = "none";
      return;
    }

    this.attachmentsEl.style.display = "flex";
    for (let i = 0; i < this.attachedFiles.length; i++) {
      const file = this.attachedFiles[i];
      const chip = this.attachmentsEl.createDiv("pi-file-chip");
      chip.createSpan({ text: "📎 " + file.display, cls: "pi-chip-name" });
      const removeBtn = chip.createSpan({ text: "✕", cls: "pi-chip-remove" });
      removeBtn.addEventListener("click", () => {
        this.attachedFiles.splice(i, 1);
        this.renderAttachments();
      });
    }
  }

  get element(): HTMLElement {
    return this.containerEl;
  }

  // -----------------------------------------------------------------------
  // Internal
  // -----------------------------------------------------------------------

  private build(): void {
    const inputRow = this.containerEl.createDiv("pi-input-row");

    // Textarea
    this.textareaEl = inputRow.createEl("textarea", {
      cls: "pi-input-textarea",
      attr: {
        placeholder: "Ask pi anything... (Enter to send, Shift+Enter for newline)",
        rows: "1",
      },
    });

    // Auto-resize on input + trigger autocomplete
    this.textareaEl.addEventListener("input", () => {
      this.autoResize();
      this.checkAutocomplete();
    });

    // Key handling
    this.textareaEl.addEventListener("keydown", (e: KeyboardEvent) => {
      // Autocomplete navigation
      if (this.autocompleteEl) {
        if (e.key === "ArrowDown") {
          e.preventDefault();
          this.navigateAutocomplete(1);
          return;
        }
        if (e.key === "ArrowUp") {
          e.preventDefault();
          this.navigateAutocomplete(-1);
          return;
        }
        if (e.key === "Enter" || e.key === "Tab") {
          if (this.autocompleteIndex >= 0) {
            e.preventDefault();
            this.acceptAutocomplete();
            return;
          }
        }
        if (e.key === "Escape") {
          e.preventDefault();
          this.hideAutocomplete();
          return;
        }
      }

      // Enter = submit (or steer if streaming)
      if (e.key === "Enter" && !e.shiftKey) {
        e.preventDefault();
        if (this._streaming) {
          const text = this.textareaEl.value.trim();
          if (text && this.onSteer) { this.onSteer(text); this.textareaEl.value = ""; this.autoResize(); }
        } else {
          this.submit();
        }
        return;
      }

      // Up arrow at start of empty input = history back
      if (e.key === "ArrowUp" && this.textareaEl.value === "") {
        e.preventDefault();
        this.navigateHistory(-1);
        return;
      }

      // Down arrow = history forward
      if (e.key === "ArrowDown" && this.historyIndex >= 0) {
        e.preventDefault();
        this.navigateHistory(1);
        return;
      }

      // Escape = blur (return focus to editor)
      if (e.key === "Escape") {
        this.textareaEl.blur();
        return;
      }
    });

    // Drag & drop
    this.textareaEl.addEventListener("dragover", (e: DragEvent) => {
      e.preventDefault();
      if (e.dataTransfer) e.dataTransfer.dropEffect = "copy";
    });

    this.textareaEl.addEventListener("drop", (e: DragEvent) => {
      e.preventDefault();
      const textData = e.dataTransfer?.getData("text/plain");
      if (textData) {
        const file = this.app.vault.getAbstractFileByPath(textData);
        if (file) {
          const basePath = (this.app.vault.adapter as FileSystemAdapter).getBasePath();
          const path = window.require("path") as typeof import("path");
          const absPath = path.join(basePath, file.path);
          this.addFile(absPath, file.name);
          return;
        }
      }

      // External file drop
      const files = e.dataTransfer?.files;
      if (files && files.length > 0) {
        for (let i = 0; i < files.length; i++) {
          const filePath = (files[i] as any).path;
          if (filePath) {
            const name = filePath.split(/[\\/]/).pop() ?? filePath;
            this.addFile(filePath, name);
          }
        }
      }
    });

    // Buttons container
    const btnContainer = inputRow.createDiv("pi-input-buttons");

    this.submitBtn = btnContainer.createEl("button", {
      cls: "pi-input-submit",
      text: "Send",
    });
    this.submitBtn.addEventListener("click", () => this.submit());

    // Streaming buttons (hidden by default)
    this.steerBtn = btnContainer.createEl("button", {
      cls: "pi-steer-btn",
      text: "Steer",
    });
    this.steerBtn.title = "Interrupt current turn with this message";
    this.steerBtn.style.display = "none";
    this.steerBtn.addEventListener("click", () => {
      const text = this.textareaEl.value.trim();
      if (text && this.onSteer) { this.onSteer(text); this.textareaEl.value = ""; this.autoResize(); }
    });

    this.followUpBtn = btnContainer.createEl("button", {
      cls: "pi-followup-btn",
      text: "After",
    });
    this.followUpBtn.title = "Queue this message for after pi finishes";
    this.followUpBtn.style.display = "none";
    this.followUpBtn.addEventListener("click", () => {
      const text = this.textareaEl.value.trim();
      if (text && this.onFollowUp) { this.onFollowUp(text); this.textareaEl.value = ""; this.autoResize(); }
    });

    this.abortBtn = btnContainer.createEl("button", {
      cls: "pi-input-abort",
      text: "Stop",
    });
    this.abortBtn.style.display = "none";
    this.abortBtn.addEventListener("click", () => this.onAbort());
  }

  private submit(): void {
    const prompt = this.getFullPrompt();
    if (!prompt || this._streaming) return;

    // Add to history
    if (this.history[this.history.length - 1] !== prompt) {
      this.history.push(prompt);
      if (this.history.length > MAX_HISTORY) this.history.shift();
    }
    this.historyIndex = -1;

    // Clear input and attached files
    this.textareaEl.value = "";
    this.clearFiles();
    this.autoResize();

    this.onSubmit(prompt);
  }

  private navigateHistory(direction: number): void {
    if (this.history.length === 0) return;

    if (direction < 0) {
      // Go back
      if (this.historyIndex < 0) {
        this.historyIndex = this.history.length - 1;
      } else if (this.historyIndex > 0) {
        this.historyIndex--;
      }
    } else {
      // Go forward
      if (this.historyIndex >= 0 && this.historyIndex < this.history.length - 1) {
        this.historyIndex++;
      } else {
        this.historyIndex = -1;
        this.textareaEl.value = "";
        return;
      }
    }

    this.textareaEl.value = this.history[this.historyIndex];
    this.autoResize();
  }

  private autoResize(): void {
    this.textareaEl.style.height = "auto";
    this.textareaEl.style.height = Math.min(this.textareaEl.scrollHeight, MAX_INPUT_HEIGHT) + "px";
  }

  private insertAtCursor(text: string): void {
    const start = this.textareaEl.selectionStart;
    const end = this.textareaEl.selectionEnd;
    const value = this.textareaEl.value;
    this.textareaEl.value = value.slice(0, start) + text + value.slice(end);
    this.textareaEl.selectionStart = this.textareaEl.selectionEnd = start + text.length;
    this.autoResize();
    this.focus();
  }

  // -----------------------------------------------------------------------
  // Autocomplete (@files and /commands)
  // -----------------------------------------------------------------------

  private checkAutocomplete(): void {
    const value = this.textareaEl.value;
    const cursor = this.textareaEl.selectionStart;

    // Find the trigger character before cursor
    const beforeCursor = value.slice(0, cursor);

    // @file autocomplete — trigger on @ at word boundary
    const atMatch = beforeCursor.match(/@([^\s]*)$/);
    if (atMatch) {
      const query = atMatch[1].toLowerCase();
      this.showFileAutocomplete(query);
      return;
    }

    // /command autocomplete — trigger on / at start of input
    const slashMatch = beforeCursor.match(/^\/([^\s]*)$/);
    if (slashMatch) {
      this.showCommandAutocomplete(slashMatch[1]);
      return;
    }

    this.hideAutocomplete();
  }

  private showFileAutocomplete(query: string): void {
    const files = this.app.vault.getFiles();
    const matches = files
      .filter((f: TFile) => f.path.toLowerCase().includes(query) || f.basename.toLowerCase().includes(query))
      .slice(0, MAX_AUTOCOMPLETE)
      .map((f: TFile) => ({ value: f.path, label: f.path }));

    if (matches.length === 0) {
      this.hideAutocomplete();
      return;
    }

    this.autocompleteItems = matches;
    this.autocompleteIndex = 0;
    this.renderAutocomplete();
  }

  private async showCommandAutocomplete(query: string): Promise<void> {
    if (!this.getCommands) {
      this.hideAutocomplete();
      return;
    }

    try {
      const commands = await this.getCommands();
      const matches = commands
        .filter((c) => c.name.toLowerCase().includes(query.toLowerCase()))
        .slice(0, MAX_AUTOCOMPLETE)
        .map((c) => ({ value: "/" + c.name, label: `/${c.name}` + (c.description ? ` — ${c.description}` : "") }));

      if (matches.length === 0) {
        this.hideAutocomplete();
        return;
      }

      this.autocompleteItems = matches;
      this.autocompleteIndex = 0;
      this.renderAutocomplete();
    } catch {
      this.hideAutocomplete();
    }
  }

  private renderAutocomplete(): void {
    if (!this.autocompleteEl) {
      this.autocompleteEl = this.containerEl.createDiv("pi-autocomplete");
    }
    this.autocompleteEl.empty();

    for (let i = 0; i < this.autocompleteItems.length; i++) {
      const item = this.autocompleteItems[i];
      const el = this.autocompleteEl.createDiv({
        cls: `pi-autocomplete-item ${i === this.autocompleteIndex ? "pi-autocomplete-active" : ""}`,
        text: item.label,
      });
      el.addEventListener("mousedown", (e) => {
        e.preventDefault(); // prevent blur
        this.autocompleteIndex = i;
        this.acceptAutocomplete();
      });
    }
  }

  private navigateAutocomplete(direction: number): void {
    this.autocompleteIndex = Math.max(0, Math.min(
      this.autocompleteItems.length - 1,
      this.autocompleteIndex + direction,
    ));
    this.renderAutocomplete();
  }

  private acceptAutocomplete(): void {
    if (this.autocompleteIndex < 0 || this.autocompleteIndex >= this.autocompleteItems.length) return;
    const item = this.autocompleteItems[this.autocompleteIndex];
    const value = this.textareaEl.value;
    const cursor = this.textareaEl.selectionStart;
    const beforeCursor = value.slice(0, cursor);

    // Find the trigger and replace it
    const atMatch = beforeCursor.match(/@([^\s]*)$/);
    if (atMatch) {
      // Add as file chip and remove the @query from input
      const basePath = (this.app.vault.adapter as FileSystemAdapter).getBasePath();
      const pathMod = window.require("path") as typeof import("path");
      const absPath = pathMod.join(basePath, item.value);
      const name = item.value.split("/").pop() ?? item.value;
      this.addFile(absPath, name);
      // Remove the @query text from textarea
      const start = cursor - atMatch[0].length;
      this.textareaEl.value = value.slice(0, start) + value.slice(cursor);
      this.textareaEl.selectionStart = this.textareaEl.selectionEnd = start;
    }

    const slashMatch = beforeCursor.match(/^\/([^\s]*)$/);
    if (slashMatch) {
      // Replace /query with the full command + space
      this.textareaEl.value = item.value + " ";
      this.textareaEl.selectionStart = this.textareaEl.selectionEnd = item.value.length + 1;
    }

    this.hideAutocomplete();
    this.autoResize();
  }

  private hideAutocomplete(): void {
    if (this.autocompleteEl) {
      this.autocompleteEl.remove();
      this.autocompleteEl = null;
    }
    this.autocompleteItems = [];
    this.autocompleteIndex = -1;
  }
}
