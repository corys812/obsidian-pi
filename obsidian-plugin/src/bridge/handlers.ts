import { type App, TFile, TFolder, normalizePath } from "obsidian";
import { Methods, ErrorCodes } from "../../../shared/protocol";
import type { BridgeServer, MethodHandler } from "./server";
import type { PiPluginSettings } from "../settings";

// ---------------------------------------------------------------------------
// Helper: get TFile or throw
// ---------------------------------------------------------------------------

/** Validate a path doesn't escape the vault root. */
function validatePath(path: string): string {
  const normalized = normalizePath(path);
  if (normalized.startsWith("..") || normalized.includes("/../") || normalized.includes("\\..")) {
    throw new Error(`Path traversal not allowed: ${path}`);
  }
  return normalized;
}

function getFile(app: App, path: string): TFile {
  const file = app.vault.getAbstractFileByPath(validatePath(path));
  if (!file || !(file instanceof TFile)) {
    const err = new Error(`File not found: ${path}`);
    (err as any).code = ErrorCodes.FILE_NOT_FOUND;
    throw err;
  }
  return file;
}

function getFileCache(app: App, file: TFile) {
  return app.metadataCache.getFileCache(file);
}

// ---------------------------------------------------------------------------
// Vault handlers
// ---------------------------------------------------------------------------

const vaultRead: MethodHandler = async (params, app) => {
  const file = getFile(app, params.path as string);
  const content = await app.vault.read(file);
  const cache = getFileCache(app, file);
  return {
    content,
    properties: cache?.frontmatter ?? {},
    stat: { ctime: file.stat.ctime, mtime: file.stat.mtime, size: file.stat.size },
  };
};

const vaultWrite: MethodHandler = async (params, app) => {
  const filePath = validatePath(params.path as string);
  const content = params.content as string;
  const existing = app.vault.getAbstractFileByPath(filePath);

  if (existing && existing instanceof TFile) {
    await app.vault.modify(existing, content);
    return { success: true, path: filePath, created: false };
  }

  // Create parent folders if needed
  if (params.createFolders) {
    const dir = filePath.substring(0, filePath.lastIndexOf("/"));
    if (dir) {
      await ensureFolder(app, dir);
    }
  }

  await app.vault.create(filePath, content);
  return { success: true, path: filePath, created: true };
};

const vaultAppend: MethodHandler = async (params, app) => {
  const file = getFile(app, params.path as string);
  await app.vault.append(file, params.content as string);
  return { success: true };
};

const vaultModify: MethodHandler = async (params, app) => {
  const file = getFile(app, params.path as string);
  const transform = params.transform as string;
  await app.vault.process(file, (content: string) => {
    // Create a sandboxed function from the transform string
    const fn = new Function("content", transform);
    return fn(content) as string;
  });
  return { success: true };
};

const vaultDelete: MethodHandler = async (params, app) => {
  const file = getFile(app, params.path as string);
  const trash = params.trash !== false; // default true
  if (trash) {
    await app.vault.trash(file, false);
  } else {
    await app.vault.delete(file);
  }
  return { success: true };
};

const vaultList: MethodHandler = async (params, app) => {
  const basePath = params.path ? validatePath(params.path as string) : "";
  const recursive = params.recursive as boolean ?? false;
  const extension = params.extension as string | undefined;

  const allFiles = app.vault.getAllLoadedFiles();
  const results: Array<{
    path: string;
    name: string;
    isFolder: boolean;
    stat?: { ctime: number; mtime: number; size: number };
  }> = [];

  for (const f of allFiles) {
    // Filter by base path
    if (basePath && !f.path.startsWith(basePath)) continue;
    if (basePath && !recursive) {
      // Only direct children
      const relative = f.path.slice(basePath.length).replace(/^\//, "");
      if (relative.includes("/")) continue;
    }

    // Filter by extension
    if (extension && f instanceof TFile && !f.path.endsWith(extension)) continue;

    const entry: (typeof results)[0] = {
      path: f.path,
      name: f.name,
      isFolder: f instanceof TFolder,
    };

    if (f instanceof TFile) {
      entry.stat = { ctime: f.stat.ctime, mtime: f.stat.mtime, size: f.stat.size };
    }

    results.push(entry);
  }

  return { files: results };
};

const vaultSearch: MethodHandler = async (params, app) => {
  const query = (params.query as string).toLowerCase();
  const limit = (params.limit as number) ?? 20;
  const pathFilter = params.path ? validatePath(params.path as string) : "";

  const results: Array<{
    path: string;
    matches: Array<{ line: number; text: string; offset: number; length: number }>;
  }> = [];

  const files = app.vault.getMarkdownFiles();

  for (const file of files) {
    if (pathFilter && !file.path.startsWith(pathFilter)) continue;
    if (results.length >= limit) break;

    const content = await app.vault.cachedRead(file);
    const lines = content.split("\n");
    const matches: Array<{ line: number; text: string; offset: number; length: number }> = [];

    for (let i = 0; i < lines.length; i++) {
      const idx = lines[i].toLowerCase().indexOf(query);
      if (idx !== -1) {
        matches.push({
          line: i + 1,
          text: lines[i],
          offset: idx,
          length: query.length,
        });
      }
    }

    if (matches.length > 0) {
      results.push({ path: file.path, matches });
    }
  }

  return { results, total: results.length };
};

const vaultCreate: MethodHandler = async (params, app) => {
  const filePath = validatePath(params.path as string);

  // Check if file already exists
  if (app.vault.getAbstractFileByPath(filePath)) {
    return { path: filePath, created: false };
  }

  let content = "";

  // Use template if specified
  if (params.template) {
    const templateFile = getFile(app, params.template as string);
    content = await app.vault.read(templateFile);
  }

  // Add frontmatter properties if specified
  if (params.properties && typeof params.properties === "object") {
    const props = params.properties as Record<string, unknown>;
    const yaml = Object.entries(props)
      .map(([k, v]) => `${k}: ${JSON.stringify(v)}`)
      .join("\n");
    content = `---\n${yaml}\n---\n${content}`;
  }

  // Ensure parent folder exists
  const dir = filePath.substring(0, filePath.lastIndexOf("/"));
  if (dir) await ensureFolder(app, dir);

  await app.vault.create(filePath, content);
  return { path: filePath, created: true };
};

// ---------------------------------------------------------------------------
// Workspace handlers
// ---------------------------------------------------------------------------

const workspaceActive: MethodHandler = async (_params, app) => {
  const file = app.workspace.getActiveFile();
  if (!file) return { path: null, content: null, properties: null };

  const content = await app.vault.read(file);
  const cache = getFileCache(app, file);
  return {
    path: file.path,
    content,
    properties: cache?.frontmatter ?? {},
  };
};

const workspaceOpen: MethodHandler = async (params, app) => {
  const filePath = params.path as string;
  const newPane = params.newPane as boolean ?? false;
  await app.workspace.openLinkText(filePath, "", newPane);
  return { success: true };
};

const workspaceRecent: MethodHandler = async (params, app) => {
  const limit = (params.limit as number) ?? 10;
  const recentFiles = app.workspace.getLastOpenFiles();
  return { files: recentFiles.slice(0, limit) };
};

// ---------------------------------------------------------------------------
// Metadata handlers
// ---------------------------------------------------------------------------

const metadataTags: MethodHandler = async (_params, app) => {
  const tagCounts: Record<string, number> = {};
  // @ts-expect-error — getTags() exists on MetadataCache but isn't in the type definitions
  const rawTags = app.metadataCache.getTags() as Record<string, number>;
  for (const [tag, count] of Object.entries(rawTags)) {
    tagCounts[tag] = count;
  }
  const tags = Object.entries(tagCounts).map(([tag, count]) => ({ tag, count }));
  tags.sort((a, b) => b.count - a.count);
  return { tags };
};

const metadataBacklinks: MethodHandler = async (params, app) => {
  const targetPath = validatePath(params.path as string);
  const resolvedLinks = app.metadataCache.resolvedLinks;
  const links: Array<{ path: string }> = [];

  for (const [sourcePath, targets] of Object.entries(resolvedLinks)) {
    if (targetPath in targets) {
      links.push({ path: sourcePath });
    }
  }

  return { links };
};

const metadataForwardLinks: MethodHandler = async (params, app) => {
  const sourcePath = validatePath(params.path as string);
  const resolvedLinks = app.metadataCache.resolvedLinks;
  const targets = resolvedLinks[sourcePath] ?? {};
  const links = Object.keys(targets).map((path) => ({ path }));
  return { links };
};

const metadataProperties: MethodHandler = async (params, app) => {
  const file = getFile(app, params.path as string);
  const cache = getFileCache(app, file);
  return { properties: cache?.frontmatter ?? {} };
};

const metadataGraph: MethodHandler = async (params, app) => {
  const startPath = validatePath(params.path as string);
  const maxDepth = (params.depth as number) ?? 1;
  const resolvedLinks = app.metadataCache.resolvedLinks;

  const visited = new Set<string>();
  const nodes: Array<{ path: string; name: string; degree: number }> = [];
  const edges: Array<{ source: string; target: string; type: string }> = [];
  const queue: Array<{ path: string; depth: number }> = [{ path: startPath, depth: 0 }];

  while (queue.length > 0) {
    const { path: currentPath, depth } = queue.shift()!;
    if (visited.has(currentPath)) continue;
    visited.add(currentPath);

    const outgoing = resolvedLinks[currentPath] ?? {};
    const outDegree = Object.keys(outgoing).length;

    // Count incoming links
    let inDegree = 0;
    for (const targets of Object.values(resolvedLinks)) {
      if (currentPath in targets) inDegree++;
    }

    const file = app.vault.getAbstractFileByPath(currentPath);
    nodes.push({
      path: currentPath,
      name: file?.name ?? currentPath.split("/").pop() ?? currentPath,
      degree: outDegree + inDegree,
    });

    // Forward links
    for (const target of Object.keys(outgoing)) {
      edges.push({ source: currentPath, target, type: "link" });
      if (depth < maxDepth && !visited.has(target)) {
        queue.push({ path: target, depth: depth + 1 });
      }
    }

    // Backlinks (only at depth < maxDepth)
    if (depth < maxDepth) {
      for (const [sourcePath, targets] of Object.entries(resolvedLinks)) {
        if (currentPath in targets && !visited.has(sourcePath)) {
          edges.push({ source: sourcePath, target: currentPath, type: "link" });
          queue.push({ path: sourcePath, depth: depth + 1 });
        }
      }
    }
  }

  return { nodes, edges };
};

// ---------------------------------------------------------------------------
// Daily note handlers
// ---------------------------------------------------------------------------

const dailyToday: MethodHandler = async (_params, app) => {
  // Try to use the daily notes plugin's settings for path format
  const today = new Date();
  const dateStr = today.toISOString().split("T")[0]; // YYYY-MM-DD

  // Check common daily note paths
  const possiblePaths = [
    `daily/${dateStr}.md`,
    `Daily Notes/${dateStr}.md`,
    `${dateStr}.md`,
  ];

  // Check if daily notes plugin is enabled and get its settings
  // @ts-expect-error — accessing internal plugins
  const dailyPlugin = app.internalPlugins?.getPluginById?.("daily-notes");
  if (dailyPlugin?.enabled) {
    const dailySettings = dailyPlugin.instance?.options;
    if (dailySettings?.folder) {
      possiblePaths.unshift(`${dailySettings.folder}/${dateStr}.md`);
    }
  }

  // Find existing daily note
  for (const p of possiblePaths) {
    const file = app.vault.getAbstractFileByPath(p);
    if (file && file instanceof TFile) {
      const content = await app.vault.read(file);
      return { path: file.path, content, isNew: false };
    }
  }

  // Create new daily note at the first candidate path
  const newPath = possiblePaths[0];
  const dir = newPath.substring(0, newPath.lastIndexOf("/"));
  if (dir) await ensureFolder(app, dir);

  const content = `# ${today.toLocaleDateString("en-US", { weekday: "long", year: "numeric", month: "long", day: "numeric" })}\n\n`;
  await app.vault.create(newPath, content);
  return { path: newPath, content, isNew: true };
};

const dailyAppend: MethodHandler = async (params, app) => {
  // Get today's note (creates if needed)
  const todayResult = (await dailyToday({}, app, {} as PiPluginSettings)) as {
    path: string;
    content: string;
    isNew: boolean;
  };
  const file = getFile(app, todayResult.path);
  const appendContent = params.content as string;
  const heading = params.heading as string | undefined;

  if (heading) {
    // Insert under a specific heading
    const content = await app.vault.read(file);
    const headingPattern = new RegExp(`^(#{1,6})\\s+${escapeRegex(heading)}\\s*$`, "m");
    const match = headingPattern.exec(content);

    if (match) {
      const insertPos = match.index + match[0].length;
      const newContent = content.slice(0, insertPos) + "\n" + appendContent + content.slice(insertPos);
      await app.vault.modify(file, newContent);
    } else {
      // Heading not found — append at end with heading
      await app.vault.append(file, `\n## ${heading}\n${appendContent}`);
    }
  } else {
    await app.vault.append(file, "\n" + appendContent);
  }

  return { success: true, path: file.path };
};

// ---------------------------------------------------------------------------
// Vault management handlers
// ---------------------------------------------------------------------------

const vaultMove: MethodHandler = async (params, app) => {
  const oldPath = validatePath(params.path as string);
  const newPath = validatePath(params.newPath as string);
  const file = getFile(app, oldPath);

  // Ensure destination folder exists
  const dir = newPath.substring(0, newPath.lastIndexOf("/"));
  if (dir) await ensureFolder(app, dir);

  // Use fileManager.renameFile which updates all internal links
  // @ts-expect-error — renameFile exists on FileManager
  await app.fileManager.renameFile(file, newPath);
  return { success: true, oldPath, newPath };
};

const vaultPropertiesSet: MethodHandler = async (params, app) => {
  const file = getFile(app, params.path as string);
  const newProps = params.properties as Record<string, unknown>;

  await app.vault.process(file, (content: string) => {
    // Parse existing frontmatter
    const fmMatch = content.match(/^---\n([\s\S]*?)\n---/);
    let existingProps: Record<string, unknown> = {};
    let body = content;

    if (fmMatch) {
      // Simple YAML parse — handles key: value lines
      const fmBlock = fmMatch[1];
      body = content.slice(fmMatch[0].length).replace(/^\n/, "");
      for (const line of fmBlock.split("\n")) {
        const colonIdx = line.indexOf(":");
        if (colonIdx > 0) {
          const key = line.slice(0, colonIdx).trim();
          const val = line.slice(colonIdx + 1).trim();
          try {
            existingProps[key] = JSON.parse(val);
          } catch {
            existingProps[key] = val;
          }
        }
      }
    }

    // Merge new properties
    const merged = { ...existingProps, ...newProps };

    // Remove properties set to null
    for (const [k, v] of Object.entries(merged)) {
      if (v === null) delete merged[k];
    }

    // Rebuild frontmatter
    const yaml = Object.entries(merged)
      .map(([k, v]) => `${k}: ${typeof v === "string" ? v : JSON.stringify(v)}`)
      .join("\n");

    return `---\n${yaml}\n---\n${body}`;
  });

  return { success: true };
};

// ---------------------------------------------------------------------------
// Metadata analysis handlers
// ---------------------------------------------------------------------------

const metadataUnresolved: MethodHandler = async (params, app) => {
  const pathFilter = params.path ? validatePath(params.path as string) : "";
  // @ts-expect-error — unresolvedLinks exists on MetadataCache
  const unresolvedLinks = app.metadataCache.unresolvedLinks as Record<string, Record<string, number>>;
  const results: Array<{ source: string; target: string }> = [];

  for (const [source, targets] of Object.entries(unresolvedLinks)) {
    if (pathFilter && !source.startsWith(pathFilter)) continue;
    for (const target of Object.keys(targets)) {
      results.push({ source, target });
    }
  }

  return { links: results };
};

const metadataOrphans: MethodHandler = async (params, app) => {
  const pathFilter = params.path ? validatePath(params.path as string) : "";
  const resolvedLinks = app.metadataCache.resolvedLinks;
  const files = app.vault.getMarkdownFiles();

  // Build set of files that are linked TO
  const linkedTo = new Set<string>();
  for (const targets of Object.values(resolvedLinks)) {
    for (const target of Object.keys(targets)) {
      linkedTo.add(target);
    }
  }

  const orphans: string[] = [];
  for (const file of files) {
    if (pathFilter && !file.path.startsWith(pathFilter)) continue;

    const hasIncoming = linkedTo.has(file.path);
    const outgoing = resolvedLinks[file.path];
    const hasOutgoing = outgoing && Object.keys(outgoing).length > 0;

    if (!hasIncoming && !hasOutgoing) {
      orphans.push(file.path);
    }
  }

  return { files: orphans };
};

const metadataTasks: MethodHandler = async (params, app) => {
  const pathFilter = params.path ? validatePath(params.path as string) : "";
  const filter = (params.filter as string) ?? "all";
  const files = app.vault.getMarkdownFiles();

  const tasks: Array<{ path: string; line: number; text: string; completed: boolean }> = [];
  const taskPattern = /^(\s*)- \[([ xX])\]\s+(.*)$/;

  for (const file of files) {
    if (pathFilter && !file.path.startsWith(pathFilter)) continue;

    const content = await app.vault.cachedRead(file);
    const lines = content.split("\n");

    for (let i = 0; i < lines.length; i++) {
      const match = taskPattern.exec(lines[i]);
      if (!match) continue;

      const completed = match[2] !== " ";
      if (filter === "open" && completed) continue;
      if (filter === "completed" && !completed) continue;

      tasks.push({
        path: file.path,
        line: i + 1,
        text: match[3],
        completed,
      });
    }
  }

  return { tasks };
};

// ---------------------------------------------------------------------------
// Eval handler
// ---------------------------------------------------------------------------

// ---------------------------------------------------------------------------
// Search with context (grep-style)
// ---------------------------------------------------------------------------

const vaultSearchContext: MethodHandler = async (params, app) => {
  const query = (params.query as string).toLowerCase();
  const contextLines = (params.context as number) ?? 2;
  const limit = (params.limit as number) ?? 20;
  const pathFilter = params.path ? validatePath(params.path as string) : "";

  const results: Array<{
    path: string;
    matches: Array<{ line: number; text: string; before: string[]; after: string[] }>;
  }> = [];

  const files = app.vault.getMarkdownFiles();

  for (const file of files) {
    if (pathFilter && !file.path.startsWith(pathFilter)) continue;
    if (results.length >= limit) break;

    const content = await app.vault.cachedRead(file);
    const lines = content.split("\n");
    const matches: Array<{ line: number; text: string; before: string[]; after: string[] }> = [];

    for (let i = 0; i < lines.length; i++) {
      if (lines[i].toLowerCase().includes(query)) {
        matches.push({
          line: i + 1,
          text: lines[i],
          before: lines.slice(Math.max(0, i - contextLines), i),
          after: lines.slice(i + 1, i + 1 + contextLines),
        });
      }
    }

    if (matches.length > 0) {
      results.push({ path: file.path, matches });
    }
  }

  return { results, total: results.length };
};

// ---------------------------------------------------------------------------
// Workspace commands
// ---------------------------------------------------------------------------

const workspaceCommands: MethodHandler = async (params, app) => {
  const query = (params.query as string | undefined)?.toLowerCase() ?? "";
  const allCommands = (app as any).commands?.commands ?? {};

  const commands: Array<{ id: string; name: string }> = [];
  for (const [id, cmd] of Object.entries(allCommands)) {
    const name = (cmd as any).name ?? id;
    if (!query || id.toLowerCase().includes(query) || name.toLowerCase().includes(query)) {
      commands.push({ id, name });
    }
  }

  commands.sort((a, b) => a.name.localeCompare(b.name));
  return { commands };
};

const workspaceExecuteCommand: MethodHandler = async (params, app) => {
  const id = params.id as string;
  (app as any).commands.executeCommandById(id);
  return { success: true };
};

// ---------------------------------------------------------------------------
// Bases
// ---------------------------------------------------------------------------

const vaultBasesRead: MethodHandler = async (params, app) => {
  const file = getFile(app, params.path as string);
  const raw = await app.vault.read(file);

  // Parse YAML — bases files are YAML
  let parsed: unknown = null;
  try {
    // Use a simple YAML parse approach — Obsidian has yaml built in
    const yaml = (window as any).require?.("js-yaml") ?? null;
    if (yaml) {
      parsed = yaml.load(raw);
    }
  } catch {
    // If YAML parsing fails, just return raw
  }

  return { raw, parsed };
};

const vaultBasesList: MethodHandler = async (params, app) => {
  const pathFilter = params.path ? validatePath(params.path as string) : "";
  const bases: Array<{ path: string; name: string }> = [];

  const files = app.vault.getFiles();
  for (const file of files) {
    if (file.extension !== "base") continue;
    if (pathFilter && !file.path.startsWith(pathFilter)) continue;
    bases.push({ path: file.path, name: file.basename });
  }

  return { bases };
};

// ---------------------------------------------------------------------------
// Eval
// ---------------------------------------------------------------------------

const evalHandler: MethodHandler = async (params, app) => {
  const code = params.code as string;
  // Execute in app context — `app` is available to the code
  const fn = new Function("app", `return (async () => { ${code} })()`);
  const result = await fn(app);
  return { result: result ?? null };
};

// ---------------------------------------------------------------------------
// Registration
// ---------------------------------------------------------------------------

/** Register all JSON-RPC method handlers on the bridge server. */
export function registerHandlers(server: BridgeServer): void {
  server.registerHandler(Methods.VAULT_READ, vaultRead);
  server.registerHandler(Methods.VAULT_WRITE, vaultWrite);
  server.registerHandler(Methods.VAULT_APPEND, vaultAppend);
  server.registerHandler(Methods.VAULT_MODIFY, vaultModify);
  server.registerHandler(Methods.VAULT_DELETE, vaultDelete);
  server.registerHandler(Methods.VAULT_LIST, vaultList);
  server.registerHandler(Methods.VAULT_SEARCH, vaultSearch);
  server.registerHandler(Methods.VAULT_CREATE, vaultCreate);
  server.registerHandler(Methods.WORKSPACE_ACTIVE, workspaceActive);
  server.registerHandler(Methods.WORKSPACE_OPEN, workspaceOpen);
  server.registerHandler(Methods.WORKSPACE_RECENT, workspaceRecent);
  server.registerHandler(Methods.METADATA_TAGS, metadataTags);
  server.registerHandler(Methods.METADATA_BACKLINKS, metadataBacklinks);
  server.registerHandler(Methods.METADATA_FORWARD_LINKS, metadataForwardLinks);
  server.registerHandler(Methods.METADATA_PROPERTIES, metadataProperties);
  server.registerHandler(Methods.METADATA_GRAPH, metadataGraph);
  server.registerHandler(Methods.VAULT_MOVE, vaultMove);
  server.registerHandler(Methods.VAULT_PROPERTIES_SET, vaultPropertiesSet);
  server.registerHandler(Methods.METADATA_UNRESOLVED, metadataUnresolved);
  server.registerHandler(Methods.METADATA_ORPHANS, metadataOrphans);
  server.registerHandler(Methods.METADATA_TASKS, metadataTasks);
  server.registerHandler(Methods.DAILY_TODAY, dailyToday);
  server.registerHandler(Methods.DAILY_APPEND, dailyAppend);
  server.registerHandler(Methods.EVAL, evalHandler);
  server.registerHandler(Methods.VAULT_SEARCH_CONTEXT, vaultSearchContext);
  server.registerHandler(Methods.WORKSPACE_COMMANDS, workspaceCommands);
  server.registerHandler(Methods.WORKSPACE_EXECUTE_COMMAND, workspaceExecuteCommand);
  server.registerHandler(Methods.VAULT_BASES_READ, vaultBasesRead);
  server.registerHandler(Methods.VAULT_BASES_LIST, vaultBasesList);
}

// ---------------------------------------------------------------------------
// Utilities
// ---------------------------------------------------------------------------

async function ensureFolder(app: App, folderPath: string): Promise<void> {
  const normalized = normalizePath(folderPath);
  if (app.vault.getAbstractFileByPath(normalized)) return;

  const parts = normalized.split("/");
  let current = "";
  for (const part of parts) {
    current = current ? `${current}/${part}` : part;
    if (!app.vault.getAbstractFileByPath(current)) {
      await app.vault.createFolder(current);
    }
  }
}

function escapeRegex(str: string): string {
  return str.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}
