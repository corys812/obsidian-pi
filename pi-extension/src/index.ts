import type { ExtensionAPI } from "@mariozechner/pi-coding-agent";
import { BridgeClient } from "./client";
import { registerTools } from "./tools";
import { buildVaultContext } from "./context";
import { Events } from "./types";

export default function obsidianBridge(pi: ExtensionAPI) {
  const client = new BridgeClient();
  let activePath: string | null = null;

  // -------------------------------------------------------------------------
  // Event handlers
  // -------------------------------------------------------------------------

  // Listen for Obsidian event notifications
  client.onNotification((method, params) => {
    if (method === Events.WORKSPACE_ACTIVE_CHANGED) {
      activePath = (params.path as string) ?? null;
    }
  });

  // Connect on session start
  pi.on("session_start", async (_event, ctx) => {
    const connected = await client.connect();
    if (connected) {
      ctx.ui.setStatus("obsidian", `🔮 ${client.vaultName}`);
    }
    // Silently skip if not connected — pi works fine without Obsidian
  });

  // Disconnect on session shutdown
  pi.on("session_shutdown", async () => {
    client.disconnect();
  });

  // Inject vault context before the agent starts
  pi.on("before_agent_start", async (event) => {
    const context = await buildVaultContext(client);
    if (context) {
      return {
        message: {
          customType: "obsidian-context",
          content: context,
          display: false, // don't show in TUI, just send to LLM
        },
      };
    }
  });

  // -------------------------------------------------------------------------
  // Register tools
  // -------------------------------------------------------------------------

  registerTools(pi, client);

  // -------------------------------------------------------------------------
  // /obsidian command
  // -------------------------------------------------------------------------

  pi.registerCommand("obsidian", {
    description: "Show Obsidian bridge connection status and options",
    handler: async (_args, ctx) => {
      if (client.connected) {
        const lines = [
          `✅ Connected to Obsidian`,
          `   Vault: ${client.vaultName}`,
          `   Active note: ${activePath ?? "(none)"}`,
        ];
        ctx.ui.notify(lines.join("\n"), "info");
      } else {
        const reconnect = await ctx.ui.confirm(
          "Obsidian Bridge",
          "Not connected. Attempt to reconnect?",
        );
        if (reconnect) {
          const ok = await client.connect();
          if (ok) {
            ctx.ui.notify(`Connected to vault: ${client.vaultName}`, "success");
            ctx.ui.setStatus("obsidian", `🔮 ${client.vaultName}`);
          } else {
            ctx.ui.notify(
              "Could not connect. Is Obsidian running with the Pi Bridge plugin enabled?",
              "error",
            );
          }
        }
      }
    },
  });
}
