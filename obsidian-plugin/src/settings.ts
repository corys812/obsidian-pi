import { App, PluginSettingTab, Setting } from "obsidian";
import type PiPlugin from "./main";
import { DEFAULT_PORT } from "./constants";

// ---------------------------------------------------------------------------
// Settings interface
// ---------------------------------------------------------------------------

export interface PiPluginSettings {
  // Chat
  chatFontSize: number;
  piExecutablePath: string;
  chatPanelLocation: "right" | "left" | "bottom";
  autoStartPi: boolean;

  // Bridge
  port: number;
  authToken: string;
  enableEvents: boolean;
  readOnlyMode: boolean;

  // Context injection
  injectActiveNote: boolean;
  injectRecentFiles: boolean;
  injectTags: boolean;
}

export const DEFAULT_SETTINGS: PiPluginSettings = {
  // Chat
  chatFontSize: 14,
  piExecutablePath: "",
  chatPanelLocation: "right",
  autoStartPi: true,

  // Bridge
  port: DEFAULT_PORT,
  authToken: "",
  enableEvents: true,
  readOnlyMode: false,

  // Context injection
  injectActiveNote: true,
  injectRecentFiles: true,
  injectTags: true,
};

// ---------------------------------------------------------------------------
// Settings tab
// ---------------------------------------------------------------------------

export class PiSettingTab extends PluginSettingTab {
  plugin: PiPlugin;

  constructor(app: App, plugin: PiPlugin) {
    super(app, plugin);
    this.plugin = plugin;
  }

  display(): void {
    const { containerEl } = this;
    containerEl.empty();

    // -- Chat section (primary) --------------------------------------------
    containerEl.createEl("h2", { text: "Chat" });
    containerEl.createEl("p", {
      text: "The chat sidebar spawns pi in RPC mode. No extra binaries needed — just pi on your PATH.",
      cls: "setting-item-description",
    });

    new Setting(containerEl)
      .setName("Pi executable path")
      .setDesc("Leave blank to auto-detect from PATH.")
      .addText((text) =>
        text
          .setPlaceholder("Auto-detect")
          .setValue(this.plugin.settings.piExecutablePath)
          .onChange(async (value) => {
            this.plugin.settings.piExecutablePath = value;
            await this.plugin.saveSettings();
          })
      );

    new Setting(containerEl)
      .setName("Chat font size")
      .addSlider((slider) =>
        slider
          .setLimits(10, 20, 1)
          .setValue(this.plugin.settings.chatFontSize)
          .setDynamicTooltip()
          .onChange(async (value) => {
            this.plugin.settings.chatFontSize = value;
            await this.plugin.saveSettings();
          })
      );

    new Setting(containerEl)
      .setName("Auto-start pi")
      .setDesc("Automatically start pi when the chat view opens.")
      .addToggle((toggle) =>
        toggle.setValue(this.plugin.settings.autoStartPi).onChange(async (value) => {
          this.plugin.settings.autoStartPi = value;
          await this.plugin.saveSettings();
        })
      );

    // -- Bridge section ----------------------------------------------------
    containerEl.createEl("h2", { text: "Vault Bridge" });
    containerEl.createEl("p", {
      text: "WebSocket server that gives pi access to your vault's metadata, backlinks, and search.",
      cls: "setting-item-description",
    });

    new Setting(containerEl)
      .setName("WebSocket port")
      .setDesc(`Default: ${DEFAULT_PORT}. Change requires plugin reload.`)
      .addText((text) =>
        text.setValue(String(this.plugin.settings.port)).onChange(async (value) => {
          const port = parseInt(value, 10);
          if (!isNaN(port) && port > 0 && port < 65536) {
            this.plugin.settings.port = port;
            await this.plugin.saveSettings();
          }
        })
      );

    new Setting(containerEl)
      .setName("Auth token")
      .setDesc("Shared secret for pi extension authentication. Auto-generated on first run.")
      .addText((text) => {
        text.setValue(this.plugin.settings.authToken).setDisabled(true);
        text.inputEl.style.fontFamily = "monospace";
        text.inputEl.style.fontSize = "11px";
      })
      .addButton((btn) =>
        btn.setButtonText("Regenerate").onClick(async () => {
          await this.plugin.regenerateToken();
          this.display();
        })
      );

    new Setting(containerEl)
      .setName("Enable event notifications")
      .setDesc("Send vault/workspace change events to connected clients.")
      .addToggle((toggle) =>
        toggle.setValue(this.plugin.settings.enableEvents).onChange(async (value) => {
          this.plugin.settings.enableEvents = value;
          await this.plugin.saveSettings();
        })
      );

    new Setting(containerEl)
      .setName("Read-only mode")
      .setDesc("Block all write operations through the bridge.")
      .addToggle((toggle) =>
        toggle.setValue(this.plugin.settings.readOnlyMode).onChange(async (value) => {
          this.plugin.settings.readOnlyMode = value;
          await this.plugin.saveSettings();
        })
      );

    // -- Context injection section -----------------------------------------
    containerEl.createEl("h2", { text: "Context Injection" });
    containerEl.createEl("p", {
      text: "Controls what vault context pi receives when a session starts.",
      cls: "setting-item-description",
    });

    new Setting(containerEl)
      .setName("Active note")
      .setDesc("Include the currently active note path.")
      .addToggle((toggle) =>
        toggle.setValue(this.plugin.settings.injectActiveNote).onChange(async (value) => {
          this.plugin.settings.injectActiveNote = value;
          await this.plugin.saveSettings();
        })
      );

    new Setting(containerEl)
      .setName("Recent files")
      .setDesc("Include the 5 most recently opened files.")
      .addToggle((toggle) =>
        toggle.setValue(this.plugin.settings.injectRecentFiles).onChange(async (value) => {
          this.plugin.settings.injectRecentFiles = value;
          await this.plugin.saveSettings();
        })
      );

    new Setting(containerEl)
      .setName("Tags")
      .setDesc("Include a summary of vault tags.")
      .addToggle((toggle) =>
        toggle.setValue(this.plugin.settings.injectTags).onChange(async (value) => {
          this.plugin.settings.injectTags = value;
          await this.plugin.saveSettings();
        })
      );
  }
}
