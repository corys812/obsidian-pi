import type { App, TAbstractFile, TFile } from "obsidian";
import { Events } from "../../../shared/protocol";
import type { BridgeServer } from "./server";
import type { PiPluginSettings } from "../settings";

/** Set up Obsidian event listeners that broadcast changes to WS clients. */
export function registerEvents(
  app: App,
  server: BridgeServer,
  settings: PiPluginSettings,
): () => void {
  const unregister: Array<() => void> = [];

  // Track active file path for change detection
  let lastActivePath: string | null = app.workspace.getActiveFile()?.path ?? null;

  // workspace.activeChanged — fires when user switches to a different note
  const activeLeafRef = app.workspace.on("active-leaf-change", () => {
    if (!settings.enableEvents) return;
    const activeFile = app.workspace.getActiveFile();
    const newPath = activeFile?.path ?? null;
    if (newPath !== lastActivePath) {
      const previousPath = lastActivePath;
      lastActivePath = newPath;
      server.broadcast(Events.WORKSPACE_ACTIVE_CHANGED, {
        path: newPath,
        previousPath,
      });
    }
  });
  unregister.push(() => app.workspace.offref(activeLeafRef));

  // vault.modified — fires when a file is modified
  const modifyRef = app.vault.on("modify", (file: TAbstractFile) => {
    if (!settings.enableEvents) return;
    server.broadcast(Events.VAULT_MODIFIED, { path: file.path });
  });
  unregister.push(() => app.vault.offref(modifyRef));

  // vault.created — fires when a file is created
  const createRef = app.vault.on("create", (file: TAbstractFile) => {
    if (!settings.enableEvents) return;
    server.broadcast(Events.VAULT_CREATED, { path: file.path });
  });
  unregister.push(() => app.vault.offref(createRef));

  // vault.deleted — fires when a file is deleted
  const deleteRef = app.vault.on("delete", (file: TAbstractFile) => {
    if (!settings.enableEvents) return;
    server.broadcast(Events.VAULT_DELETED, { path: file.path });
  });
  unregister.push(() => app.vault.offref(deleteRef));

  // vault.renamed — fires when a file is renamed
  const renameRef = app.vault.on("rename", (file: TAbstractFile, oldPath: string) => {
    if (!settings.enableEvents) return;
    server.broadcast(Events.VAULT_RENAMED, {
      oldPath,
      newPath: file.path,
    });
  });
  unregister.push(() => app.vault.offref(renameRef));

  // Return cleanup function
  return () => {
    for (const fn of unregister) fn();
  };
}
