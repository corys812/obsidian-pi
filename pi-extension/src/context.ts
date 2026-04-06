import type { BridgeClient } from "./client";
import { Methods } from "./types";

interface ContextConfig {
  injectActiveNote: boolean;
  injectRecentFiles: boolean;
  injectTags: boolean;
}

const DEFAULT_CONFIG: ContextConfig = {
  injectActiveNote: true,
  injectRecentFiles: true,
  injectTags: true,
};

/**
 * Build a lightweight vault context block for injection into the conversation.
 * Returns null if not connected or nothing to inject.
 */
export async function buildVaultContext(
  client: BridgeClient,
  config: Partial<ContextConfig> = {},
): Promise<string | null> {
  if (!client.connected) return null;

  const cfg = { ...DEFAULT_CONFIG, ...config };
  const lines: string[] = [];

  lines.push(`🔮 **Obsidian Vault: ${client.vaultName}**`);

  try {
    // Active note
    if (cfg.injectActiveNote) {
      const active = (await client.call(Methods.WORKSPACE_ACTIVE)) as {
        path: string | null;
        content: string | null;
        properties: Record<string, unknown> | null;
      };
      if (active.path) {
        lines.push(`📝 Active note: \`${active.path}\``);
      }
    }

    // Recent files
    if (cfg.injectRecentFiles) {
      const recent = (await client.call(Methods.WORKSPACE_RECENT, { limit: 5 })) as {
        files: string[];
      };
      if (recent.files.length > 0) {
        lines.push(`📂 Recent: ${recent.files.map((f) => `\`${f}\``).join(", ")}`);
      }
    }

    // Tags summary
    if (cfg.injectTags) {
      const tagsResult = (await client.call(Methods.METADATA_TAGS)) as {
        tags: Array<{ tag: string; count: number }>;
      };
      if (tagsResult.tags.length > 0) {
        const topTags = tagsResult.tags.slice(0, 10);
        lines.push(
          `🏷️ Top tags: ${topTags.map((t) => `${t.tag} (${t.count})`).join(", ")}`,
        );
      }
    }
  } catch {
    // Silently skip on error — don't break the session
    return null;
  }

  return lines.length > 1 ? lines.join("\n") : null;
}
