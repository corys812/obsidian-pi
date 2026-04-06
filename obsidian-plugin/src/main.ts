import { FileSystemAdapter, Menu, Plugin } from "obsidian";
import { VIEW_TYPE_CHAT } from "./constants";
import { DEFAULT_SETTINGS, PiSettingTab, type PiPluginSettings } from "./settings";
import { ChatView } from "./chat/chat-view";
import { BridgeServer } from "./bridge/server";
import { registerHandlers } from "./bridge/handlers";
import { registerEvents } from "./bridge/events";
import { generateToken, writeAuthFile, removeAuthFile } from "./bridge/auth";

export default class PiPlugin extends Plugin {
  settings!: PiPluginSettings;
  private bridgeServer: BridgeServer | null = null;
  private unregisterEvents: (() => void) | null = null;

  async onload() {
    console.log("obsidian-pi: loading plugin v" + this.manifest.version);

    await this.loadSettings();

    // Generate auth token on first run
    if (!this.settings.authToken) {
      this.settings.authToken = generateToken();
      await this.saveSettings();
    }

    // Settings tab
    this.addSettingTab(new PiSettingTab(this.app, this));

    // --- Chat ---------------------------------------------------------------

    this.registerView(VIEW_TYPE_CHAT, (leaf) => new ChatView(leaf, this));

    this.addRibbonIcon("bot", "Open Pi Chat", () => {
      this.openChat();
    });

    this.addCommand({
      id: "open-chat",
      name: "Open Pi Chat",
      hotkeys: [{ modifiers: ["Ctrl", "Shift"], key: "l" }],
      callback: () => this.openChat(),
    });

    this.addCommand({
      id: "open-chat-split",
      name: "Open Pi Chat in new pane",
      callback: () => this.openChat(true),
    });

    this.addCommand({
      id: "send-selection-to-chat",
      name: "Send selection to Pi Chat",
      editorCallback: (editor) => {
        const selection = editor.getSelection();
        if (!selection) return;
        this.sendTextToChat(selection);
      },
    });

    // File context menu
    this.registerEvent(
      this.app.workspace.on("file-menu", (menu: Menu, file) => {
        menu.addItem((item) => {
          item
            .setTitle("Chat with pi about this")
            .setIcon("bot")
            .onClick(() => this.sendFileToChat(file.path));
        });
      })
    );

    // --- Bridge -------------------------------------------------------------

    this.bridgeServer = new BridgeServer(this.app, this.settings);
    registerHandlers(this.bridgeServer);
    this.bridgeServer.start();

    this.unregisterEvents = registerEvents(this.app, this.bridgeServer, this.settings);

    writeAuthFile(this.settings, this.app.vault.getName());
  }

  async onunload() {
    console.log("obsidian-pi: unloading plugin");
    this.unregisterEvents?.();
    this.bridgeServer?.stop();
    this.bridgeServer = null;
    removeAuthFile();
    this.app.workspace.detachLeavesOfType(VIEW_TYPE_CHAT);
  }

  // -------------------------------------------------------------------------
  // Settings
  // -------------------------------------------------------------------------

  async loadSettings() {
    this.settings = Object.assign({}, DEFAULT_SETTINGS, await this.loadData());
  }

  async saveSettings() {
    await this.saveData(this.settings);
  }

  async regenerateToken() {
    this.settings.authToken = generateToken();
    await this.saveSettings();
    writeAuthFile(this.settings, this.app.vault.getName());
  }

  // -------------------------------------------------------------------------
  // Chat
  // -------------------------------------------------------------------------

  /** Resolve a vault-relative path to an absolute filesystem path. */
  getAbsolutePath(vaultRelativePath: string): string {
    const basePath = (this.app.vault.adapter as FileSystemAdapter).getBasePath();
    const path = window.require("path") as typeof import("path");
    return path.join(basePath, vaultRelativePath);
  }

  private async openChat(split = false) {
    const existing = this.app.workspace.getLeavesOfType(VIEW_TYPE_CHAT);
    if (!split && existing.length > 0) {
      this.app.workspace.revealLeaf(existing[0]);
      return;
    }

    const leaf = split
      ? this.app.workspace.getLeaf("split")
      : this.app.workspace.getRightLeaf(false);

    if (leaf) {
      await leaf.setViewState({ type: VIEW_TYPE_CHAT, active: true });
      this.app.workspace.revealLeaf(leaf);
    }
  }

  async sendFileToChat(vaultRelativePath: string) {
    await this.openChat();
    const absPath = this.getAbsolutePath(vaultRelativePath);
    const leaf = this.app.workspace.getLeavesOfType(VIEW_TYPE_CHAT)[0];
    if (leaf) {
      const view = leaf.view as ChatView;
      view.sendText(`@${absPath} `);
    }
  }

  async sendTextToChat(text: string) {
    await this.openChat();
    const leaf = this.app.workspace.getLeavesOfType(VIEW_TYPE_CHAT)[0];
    if (leaf) {
      const view = leaf.view as ChatView;
      view.sendText(text);
      this.app.workspace.revealLeaf(leaf);
    }
  }
}
