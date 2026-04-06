import type { ExtensionAPI } from "@mariozechner/pi-coding-agent";
import { Type } from "@sinclair/typebox";
import type { BridgeClient } from "./client";
import { Methods } from "./types";

/** Register all Obsidian vault tools. */
export function registerTools(pi: ExtensionAPI, client: BridgeClient): void {
  // -----------------------------------------------------------------------
  // obsidian_read — Read a note's content and properties
  // -----------------------------------------------------------------------
  pi.registerTool({
    name: "obsidian_read",
    label: "Obsidian Read",
    description: "Read a note's content and frontmatter properties from the Obsidian vault.",
    promptSnippet: "Read a note from the Obsidian vault by path",
    parameters: Type.Object({
      path: Type.String({ description: "Note path relative to vault root (e.g. 'daily/2026-04-06.md')" }),
    }),
    async execute(_id, params) {
      const result = await client.call(Methods.VAULT_READ, { path: params.path });
      return { content: [{ type: "text", text: JSON.stringify(result, null, 2) }], details: result };
    },
  });

  // -----------------------------------------------------------------------
  // obsidian_search — Full-text search across vault
  // -----------------------------------------------------------------------
  pi.registerTool({
    name: "obsidian_search",
    label: "Obsidian Search",
    description: "Search for text across all notes in the Obsidian vault. Returns matching files with line numbers and context.",
    promptSnippet: "Search the Obsidian vault by text query",
    parameters: Type.Object({
      query: Type.String({ description: "Search text" }),
      limit: Type.Optional(Type.Number({ description: "Max results (default 20)" })),
      path: Type.Optional(Type.String({ description: "Restrict search to this folder path" })),
    }),
    async execute(_id, params) {
      const result = await client.call(Methods.VAULT_SEARCH, params);
      return { content: [{ type: "text", text: JSON.stringify(result, null, 2) }], details: result };
    },
  });

  // -----------------------------------------------------------------------
  // obsidian_write — Create or update a note
  // -----------------------------------------------------------------------
  pi.registerTool({
    name: "obsidian_write",
    label: "Obsidian Write",
    description: "Create a new note or overwrite an existing one in the Obsidian vault.",
    promptSnippet: "Write/create a note in the Obsidian vault",
    parameters: Type.Object({
      path: Type.String({ description: "Note path (e.g. 'projects/my-project.md')" }),
      content: Type.String({ description: "Full note content (markdown)" }),
      createFolders: Type.Optional(Type.Boolean({ description: "Create parent folders if needed (default false)" })),
    }),
    async execute(_id, params) {
      const result = await client.call(Methods.VAULT_WRITE, params);
      return { content: [{ type: "text", text: JSON.stringify(result) }], details: result };
    },
  });

  // -----------------------------------------------------------------------
  // obsidian_append — Append content to a note
  // -----------------------------------------------------------------------
  pi.registerTool({
    name: "obsidian_append",
    label: "Obsidian Append",
    description: "Append content to the end of an existing note.",
    promptSnippet: "Append content to an Obsidian note",
    parameters: Type.Object({
      path: Type.String({ description: "Note path" }),
      content: Type.String({ description: "Content to append" }),
    }),
    async execute(_id, params) {
      const result = await client.call(Methods.VAULT_APPEND, params);
      return { content: [{ type: "text", text: JSON.stringify(result) }], details: result };
    },
  });

  // -----------------------------------------------------------------------
  // obsidian_active — Get the currently active note
  // -----------------------------------------------------------------------
  pi.registerTool({
    name: "obsidian_active",
    label: "Obsidian Active Note",
    description: "Get the path, content, and properties of the note currently open in Obsidian.",
    promptSnippet: "Get the currently active note in Obsidian",
    parameters: Type.Object({}),
    async execute() {
      const result = await client.call(Methods.WORKSPACE_ACTIVE);
      return { content: [{ type: "text", text: JSON.stringify(result, null, 2) }], details: result };
    },
  });

  // -----------------------------------------------------------------------
  // obsidian_open — Open a note in Obsidian
  // -----------------------------------------------------------------------
  pi.registerTool({
    name: "obsidian_open",
    label: "Obsidian Open",
    description: "Open a note in the Obsidian editor.",
    promptSnippet: "Open a note in Obsidian's editor",
    parameters: Type.Object({
      path: Type.String({ description: "Note path to open" }),
      newPane: Type.Optional(Type.Boolean({ description: "Open in a new pane (default false)" })),
    }),
    async execute(_id, params) {
      const result = await client.call(Methods.WORKSPACE_OPEN, params);
      return { content: [{ type: "text", text: JSON.stringify(result) }], details: result };
    },
  });

  // -----------------------------------------------------------------------
  // obsidian_tags — List all tags with counts
  // -----------------------------------------------------------------------
  pi.registerTool({
    name: "obsidian_tags",
    label: "Obsidian Tags",
    description: "List all tags in the vault with their usage counts, sorted by frequency.",
    promptSnippet: "List all tags in the Obsidian vault",
    parameters: Type.Object({}),
    async execute() {
      const result = await client.call(Methods.METADATA_TAGS);
      return { content: [{ type: "text", text: JSON.stringify(result, null, 2) }], details: result };
    },
  });

  // -----------------------------------------------------------------------
  // obsidian_links — Get backlinks and forward links for a note
  // -----------------------------------------------------------------------
  pi.registerTool({
    name: "obsidian_links",
    label: "Obsidian Links",
    description: "Get backlinks (notes linking TO this note) and forward links (notes this note links TO).",
    promptSnippet: "Get backlinks and forward links for an Obsidian note",
    parameters: Type.Object({
      path: Type.String({ description: "Note path" }),
    }),
    async execute(_id, params) {
      const [backlinks, forwardLinks] = await Promise.all([
        client.call(Methods.METADATA_BACKLINKS, { path: params.path }),
        client.call(Methods.METADATA_FORWARD_LINKS, { path: params.path }),
      ]);
      const result = { backlinks, forwardLinks };
      return { content: [{ type: "text", text: JSON.stringify(result, null, 2) }], details: result };
    },
  });

  // -----------------------------------------------------------------------
  // obsidian_daily — Get or create today's daily note
  // -----------------------------------------------------------------------
  pi.registerTool({
    name: "obsidian_daily",
    label: "Obsidian Daily Note",
    description: "Get today's daily note content. Creates the note if it doesn't exist yet.",
    promptSnippet: "Get or create today's daily note",
    parameters: Type.Object({}),
    async execute() {
      const result = await client.call(Methods.DAILY_TODAY);
      return { content: [{ type: "text", text: JSON.stringify(result, null, 2) }], details: result };
    },
  });

  // -----------------------------------------------------------------------
  // obsidian_daily_append — Append to today's daily note
  // -----------------------------------------------------------------------
  pi.registerTool({
    name: "obsidian_daily_append",
    label: "Obsidian Daily Append",
    description: "Append content to today's daily note. Optionally place under a specific heading.",
    promptSnippet: "Append content to today's daily note",
    parameters: Type.Object({
      content: Type.String({ description: "Content to append" }),
      heading: Type.Optional(Type.String({ description: "Heading to append under (e.g. 'Notes', 'Tasks')" })),
    }),
    async execute(_id, params) {
      const result = await client.call(Methods.DAILY_APPEND, params);
      return { content: [{ type: "text", text: JSON.stringify(result) }], details: result };
    },
  });

  // -----------------------------------------------------------------------
  // obsidian_graph — Local graph neighborhood around a note
  // -----------------------------------------------------------------------
  pi.registerTool({
    name: "obsidian_graph",
    label: "Obsidian Graph",
    description: "Get the local link graph around a note — connected notes within N hops.",
    promptSnippet: "Get local graph neighborhood around an Obsidian note",
    parameters: Type.Object({
      path: Type.String({ description: "Note path" }),
      depth: Type.Optional(Type.Number({ description: "Number of hops (default 1)" })),
    }),
    async execute(_id, params) {
      const result = await client.call(Methods.METADATA_GRAPH, params);
      return { content: [{ type: "text", text: JSON.stringify(result, null, 2) }], details: result };
    },
  });

  // -----------------------------------------------------------------------
  // obsidian_recent — List recently opened files
  // -----------------------------------------------------------------------
  pi.registerTool({
    name: "obsidian_recent",
    label: "Obsidian Recent",
    description: "List the most recently opened files in Obsidian.",
    promptSnippet: "List recently opened files in Obsidian",
    parameters: Type.Object({
      limit: Type.Optional(Type.Number({ description: "Max number of files (default 10)" })),
    }),
    async execute(_id, params) {
      const result = await client.call(Methods.WORKSPACE_RECENT, params);
      return { content: [{ type: "text", text: JSON.stringify(result, null, 2) }], details: result };
    },
  });

  // -----------------------------------------------------------------------
  // obsidian_list — List files/folders in a path
  // -----------------------------------------------------------------------
  pi.registerTool({
    name: "obsidian_list",
    label: "Obsidian List",
    description: "List files and folders at a path in the vault.",
    promptSnippet: "List files/folders in the Obsidian vault",
    parameters: Type.Object({
      path: Type.Optional(Type.String({ description: "Folder path (default: vault root)" })),
      recursive: Type.Optional(Type.Boolean({ description: "Include subfolders (default false)" })),
      extension: Type.Optional(Type.String({ description: "Filter by extension (e.g. '.md')" })),
    }),
    async execute(_id, params) {
      const result = await client.call(Methods.VAULT_LIST, params);
      return { content: [{ type: "text", text: JSON.stringify(result, null, 2) }], details: result };
    },
  });

  // -----------------------------------------------------------------------
  // obsidian_delete — Delete a note
  // -----------------------------------------------------------------------
  pi.registerTool({
    name: "obsidian_delete",
    label: "Obsidian Delete",
    description: "Delete a note from the vault. Moves to system trash by default.",
    promptSnippet: "Delete a note from the Obsidian vault",
    parameters: Type.Object({
      path: Type.String({ description: "Note path to delete" }),
      trash: Type.Optional(Type.Boolean({ description: "Move to trash instead of permanent delete (default true)" })),
    }),
    async execute(_id, params) {
      const result = await client.call(Methods.VAULT_DELETE, params);
      return { content: [{ type: "text", text: JSON.stringify(result) }], details: result };
    },
  });

  // -----------------------------------------------------------------------
  // obsidian_move — Move/rename a note (updates all internal links)
  // -----------------------------------------------------------------------
  pi.registerTool({
    name: "obsidian_move",
    label: "Obsidian Move",
    description: "Move or rename a note. Automatically updates all internal links pointing to it.",
    promptSnippet: "Move/rename an Obsidian note (updates links)",
    parameters: Type.Object({
      path: Type.String({ description: "Current note path" }),
      newPath: Type.String({ description: "New path (e.g. 'archive/old-note.md')" }),
    }),
    async execute(_id, params) {
      const result = await client.call(Methods.VAULT_MOVE, params);
      return { content: [{ type: "text", text: JSON.stringify(result) }], details: result };
    },
  });

  // -----------------------------------------------------------------------
  // obsidian_properties — Set frontmatter properties on a note
  // -----------------------------------------------------------------------
  pi.registerTool({
    name: "obsidian_properties",
    label: "Obsidian Properties",
    description: "Set or update frontmatter properties on a note. Merges with existing properties. Set a property to null to remove it.",
    promptSnippet: "Set frontmatter properties on an Obsidian note",
    parameters: Type.Object({
      path: Type.String({ description: "Note path" }),
      properties: Type.Record(Type.String(), Type.Unknown(), { description: "Properties to set (e.g. {status: 'done', priority: 1}). Set to null to remove." }),
    }),
    async execute(_id, params) {
      const result = await client.call(Methods.VAULT_PROPERTIES_SET, params);
      return { content: [{ type: "text", text: JSON.stringify(result) }], details: result };
    },
  });

  // -----------------------------------------------------------------------
  // obsidian_unresolved — Find broken/unresolved wikilinks
  // -----------------------------------------------------------------------
  pi.registerTool({
    name: "obsidian_unresolved",
    label: "Obsidian Unresolved Links",
    description: "Find all broken wikilinks in the vault — links that point to notes that don't exist.",
    promptSnippet: "Find broken wikilinks in the Obsidian vault",
    parameters: Type.Object({
      path: Type.Optional(Type.String({ description: "Restrict to folder path" })),
    }),
    async execute(_id, params) {
      const result = await client.call(Methods.METADATA_UNRESOLVED, params);
      return { content: [{ type: "text", text: JSON.stringify(result, null, 2) }], details: result };
    },
  });

  // -----------------------------------------------------------------------
  // obsidian_orphans — Find orphan notes (no links in or out)
  // -----------------------------------------------------------------------
  pi.registerTool({
    name: "obsidian_orphans",
    label: "Obsidian Orphans",
    description: "Find orphan notes — notes with no incoming or outgoing links.",
    promptSnippet: "Find orphan notes in the Obsidian vault",
    parameters: Type.Object({
      path: Type.Optional(Type.String({ description: "Restrict to folder path" })),
    }),
    async execute(_id, params) {
      const result = await client.call(Methods.METADATA_ORPHANS, params);
      return { content: [{ type: "text", text: JSON.stringify(result, null, 2) }], details: result };
    },
  });

  // -----------------------------------------------------------------------
  // obsidian_tasks — Extract checkbox tasks from notes
  // -----------------------------------------------------------------------
  pi.registerTool({
    name: "obsidian_tasks",
    label: "Obsidian Tasks",
    description: "Extract checkbox tasks (- [ ] and - [x]) from notes. Filter by open, completed, or all.",
    promptSnippet: "Extract tasks/checkboxes from Obsidian notes",
    parameters: Type.Object({
      path: Type.Optional(Type.String({ description: "Restrict to a specific file or folder path" })),
      filter: Type.Optional(Type.Union([
        Type.Literal("all"),
        Type.Literal("open"),
        Type.Literal("completed"),
      ], { description: "Filter: 'all' (default), 'open', 'completed'" })),
    }),
    async execute(_id, params) {
      const result = await client.call(Methods.METADATA_TASKS, params);
      return { content: [{ type: "text", text: JSON.stringify(result, null, 2) }], details: result };
    },
  });

  // -----------------------------------------------------------------------
  // obsidian_eval — Execute JavaScript in Obsidian's app context
  // -----------------------------------------------------------------------
  pi.registerTool({
    name: "obsidian_eval",
    label: "Obsidian Eval",
    description: "Execute arbitrary JavaScript in Obsidian's app context. The `app` variable gives access to the full Obsidian API (vault, workspace, metadataCache, plugins, etc.). Use for advanced operations not covered by other tools.",
    promptSnippet: "Execute JavaScript in Obsidian's app context",
    parameters: Type.Object({
      code: Type.String({ description: "JavaScript code to execute. Has access to `app`. Use `return` to send back a value." }),
    }),
    async execute(_id, params) {
      const result = await client.call(Methods.EVAL, params);
      return { content: [{ type: "text", text: JSON.stringify(result, null, 2) }], details: result };
    },
  });

  // -----------------------------------------------------------------------
  // obsidian_search_context — Grep-style search with surrounding lines
  // -----------------------------------------------------------------------
  pi.registerTool({
    name: "obsidian_search_context",
    label: "Obsidian Search Context",
    description: "Search for text across vault notes and return matching lines with surrounding context (like grep -C). Useful for seeing how a term is used in context.",
    promptSnippet: "Grep-style search with context lines in the Obsidian vault",
    parameters: Type.Object({
      query: Type.String({ description: "Search text" }),
      context: Type.Optional(Type.Number({ description: "Lines of context before and after each match (default 2)" })),
      limit: Type.Optional(Type.Number({ description: "Max results (default 20)" })),
      path: Type.Optional(Type.String({ description: "Restrict search to this folder path" })),
    }),
    async execute(_id, params) {
      const result = await client.call(Methods.VAULT_SEARCH_CONTEXT, params);
      return { content: [{ type: "text", text: JSON.stringify(result, null, 2) }], details: result };
    },
  });

  // -----------------------------------------------------------------------
  // obsidian_commands — List available Obsidian commands
  // -----------------------------------------------------------------------
  pi.registerTool({
    name: "obsidian_commands",
    label: "Obsidian Commands",
    description: "List all available Obsidian commands (including plugin commands). Optionally filter by query. Returns command IDs and names.",
    promptSnippet: "List available Obsidian commands",
    parameters: Type.Object({
      query: Type.Optional(Type.String({ description: "Filter commands by name or ID" })),
    }),
    async execute(_id, params) {
      const result = await client.call(Methods.WORKSPACE_COMMANDS, params);
      return { content: [{ type: "text", text: JSON.stringify(result, null, 2) }], details: result };
    },
  });

  // -----------------------------------------------------------------------
  // obsidian_run_command — Execute an Obsidian command by ID
  // -----------------------------------------------------------------------
  pi.registerTool({
    name: "obsidian_run_command",
    label: "Obsidian Run Command",
    description: "Execute an Obsidian command by its ID. Use obsidian_commands to find available command IDs first. Can trigger any command including plugin commands.",
    promptSnippet: "Execute an Obsidian command by ID",
    parameters: Type.Object({
      id: Type.String({ description: "Command ID to execute (e.g. 'editor:toggle-bold', 'app:reload')" }),
    }),
    async execute(_id, params) {
      const result = await client.call(Methods.WORKSPACE_EXECUTE_COMMAND, params);
      return { content: [{ type: "text", text: JSON.stringify(result) }], details: result };
    },
  });

  // -----------------------------------------------------------------------
  // obsidian_bases_list — List all .base files in the vault
  // -----------------------------------------------------------------------
  pi.registerTool({
    name: "obsidian_bases_list",
    label: "Obsidian Bases List",
    description: "List all Obsidian Bases (.base files) in the vault. Bases are database-style views of notes with filters, formulas, and views.",
    promptSnippet: "List Obsidian Bases (.base files) in the vault",
    parameters: Type.Object({
      path: Type.Optional(Type.String({ description: "Restrict to folder path" })),
    }),
    async execute(_id, params) {
      const result = await client.call(Methods.VAULT_BASES_LIST, params);
      return { content: [{ type: "text", text: JSON.stringify(result, null, 2) }], details: result };
    },
  });

  // -----------------------------------------------------------------------
  // obsidian_bases_read — Read and parse a .base file
  // -----------------------------------------------------------------------
  pi.registerTool({
    name: "obsidian_bases_read",
    label: "Obsidian Bases Read",
    description: "Read an Obsidian Base (.base file) and return its YAML definition. Returns the raw YAML and parsed structure including filters, formulas, properties, and views.",
    promptSnippet: "Read an Obsidian Base definition (.base file)",
    parameters: Type.Object({
      path: Type.String({ description: "Path to the .base file" }),
    }),
    async execute(_id, params) {
      const result = await client.call(Methods.VAULT_BASES_READ, params);
      return { content: [{ type: "text", text: JSON.stringify(result, null, 2) }], details: result };
    },
  });
}
