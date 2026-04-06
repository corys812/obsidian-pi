# obsidian-pi

A native chat sidebar for [pi](https://github.com/mariozechner/pi-coding-agent) inside Obsidian, with full vault awareness.

## Why This Exists

I left Obsidian for a while. VS Code plus Claude Code gave me an AI that could read files, run scripts, and manage data, so I ended up living there instead. But I missed the vault. The graph, the links, the way everything stays out of your way. Going back to a note app with no AI behind it wasn't an option.

What I wanted was a chat that could do real work inside my vault. Read notes, search across projects, update frontmatter, create files, pull data from external systems. Not a wrapper around an API. A proper tool-using agent in the sidebar.

I'm not a developer, so I couldn't build that from scratch. I needed AI tooling that was good enough to close the gap.

**[Pi](https://github.com/mariozechner/pi-coding-agent)** by [Mario Zechner](https://github.com/mariozechner) is what got me there. It's an open-source coding agent in the same vein as Claude Code, but fully open, extensible, and model-agnostic. It works with Anthropic, OpenAI, Google, whatever. The extension system is solid, the RPC protocol is built for embedding in other apps, and the whole thing is well-architected. Mario did really good work on this.

The plugin spawns pi inside Obsidian and renders the conversation natively. Pi handles LLM calls, tool execution, sessions, and extensions. This is just a frontend. The whole project was built in a single session using pi itself as the coding agent.

> **Proof of concept.** Built and tested on Windows. Clone it, hack on it, make it yours.

## Prerequisites

- **[pi](https://github.com/mariozechner/pi-coding-agent)** installed and on your PATH. Verify: `pi --version`
- **An API key configured in pi** (Anthropic, OpenAI, Google, etc.)
- **Obsidian desktop** (Windows, macOS, or Linux). Not mobile. Needs Electron.
- **Node.js 18+** for building

## Getting Started

### 1. Clone into your vault's plugins folder

```bash
cd /path/to/your/vault/.obsidian/plugins/
git clone https://github.com/corys812/obsidian-pi.git
```

### 2. Build the plugin

```bash
cd obsidian-pi/obsidian-plugin
npm install
npm run build
```

### 3. Copy build output up one level

Obsidian expects `main.js`, `manifest.json`, and `styles.css` in the plugin root:

```bash
cp main.js manifest.json styles.css ..
```

Windows:
```powershell
copy main.js ..\ ; copy manifest.json ..\ ; copy styles.css ..\
```

### 4. Enable the plugin

Restart Obsidian. Go to **Settings > Community Plugins**, turn off Restricted Mode if needed, and enable "Obsidian Pi Bridge".

### 5. Open the chat

Click the 🤖 icon in the left ribbon, or press **Ctrl+Shift+L**, or use Command Palette > "Open Pi Chat".

### 6. (Optional) Install the pi extension for vault tools

Without the extension, pi works in the chat but can't access your vault through Obsidian's API. With it, you get 25 tools for reading, writing, searching notes, managing properties, and more.

```bash
# macOS/Linux
cp -r pi-extension ~/.pi/agent/extensions/obsidian
cd ~/.pi/agent/extensions/obsidian && npm install

# Windows (PowerShell)
xcopy pi-extension "$env:USERPROFILE\.pi\agent\extensions\obsidian" /E /I
cd "$env:USERPROFILE\.pi\agent\extensions\obsidian"
npm install
```

Restart pi or the chat view for the extension to load.

<details>
<summary>Full tool list (25 tools)</summary>

| Tool | Description |
|------|-------------|
| `obsidian_read` | Read note content + frontmatter |
| `obsidian_write` | Create or overwrite a note |
| `obsidian_append` | Append content to a note |
| `obsidian_delete` | Delete a note (trash by default) |
| `obsidian_move` | Move/rename (updates all links) |
| `obsidian_list` | List files/folders |
| `obsidian_search` | Full-text search |
| `obsidian_search_context` | Grep-style search with context lines |
| `obsidian_active` | Get the currently active note |
| `obsidian_open` | Open a note in the editor |
| `obsidian_recent` | Recently opened files |
| `obsidian_tags` | All tags with counts |
| `obsidian_links` | Backlinks and forward links |
| `obsidian_graph` | Local graph neighborhood (n hops) |
| `obsidian_properties` | Set/update frontmatter |
| `obsidian_unresolved` | Broken wikilinks |
| `obsidian_orphans` | Notes with no links in or out |
| `obsidian_tasks` | Checkbox tasks (open/completed/all) |
| `obsidian_daily` | Get or create today's daily note |
| `obsidian_daily_append` | Append to daily note |
| `obsidian_commands` | List all Obsidian commands |
| `obsidian_run_command` | Execute a command by ID |
| `obsidian_bases_list` | List .base files |
| `obsidian_bases_read` | Read/parse a Base definition |
| `obsidian_eval` | Run JS in Obsidian's app context |

</details>

## Features

**Chat:**
- Streaming markdown rendered by Obsidian's native renderer
- Collapsible thinking blocks
- Collapsible tool call blocks with per-tool icons, streaming output, and copy buttons
- Open-in-vault button (↗) on file-related tool results
- Code block copy buttons on hover
- Copy and retry icons on messages
- Timestamps

**Input:**
- `@` to search and attach vault files (shown as removable chips)
- `/` to browse pi commands, skills, and templates
- Drag and drop files onto the chat
- Steer and After buttons during streaming
- Up/Down arrow for input history

**Sessions:**
- Auto-resume last session on open
- 📂 Browse and switch previous sessions
- ➕ New session
- Stored in `vault/.pi/chat-sessions/`

**Footer:**
- Click model name to switch models (searchable picker)
- Click thinking level to cycle
- Streaming indicator, cost, context usage %

## The Pi Extension

The plugin runs the chat UI and the vault bridge. The pi extension is the other half. It runs inside pi and connects to the bridge to register vault tools.

Without the extension, pi can chat but can't touch your vault through Obsidian's API. With it, pi gets 25 tools covering file operations, search, metadata, daily notes, properties, Bases, and an eval escape hatch for anything else.

The extension auto-connects on session start by reading `~/.pi/obsidian-bridge.json` (written by the plugin). If Obsidian isn't running, it silently skips. Pi still works fine without it.

Run `/obsidian` inside pi to check the connection.

See [pi-extension/README.md](pi-extension/README.md) for install instructions and details.

## Vault Configuration

```
your-vault/
├── .pi/
│   ├── chat-prompt.md       ← appended to system prompt
│   ├── chat-sessions/       ← conversation history
│   └── skills/              ← vault-specific skills (auto-discovered)
│       └── my-skill/
│           └── SKILL.md
└── AGENTS.md                ← vault-level instructions for pi
```

## Architecture

```
┌──────────────────────────────────────────────────┐
│  Obsidian Plugin                                 │
│                                                  │
│  ┌──────────────────┐       ┌─────────────────┐  │
│  │  Chat View       │       │  Vault Bridge   │  │
│  │  (RPC client)    │       │  (WebSocket)    │  │
│  │                  │       │  :27182         │  │
│  │  child_process   │       │  JSON-RPC 2.0   │  │
│  │  pi --mode rpc   │       │                 │  │
│  └──────────────────┘       └─────────────────┘  │
│         │ stdin/stdout (JSONL)       ▲           │
│         ▼                            │ WS        │
│      [pi process]  ◄────────────────┘            │
│      (all tools, extensions, skills)             │
└──────────────────────────────────────────────────┘
```

## Known Limitations

- **Windows-focused.** Built and tested on Windows. macOS/Linux probably works but hasn't been tested.
- **Ancestor CLAUDE.md.** Pi reads CLAUDE.md/AGENTS.md from parent directories. Put an AGENTS.md in your vault root to override.
- **Hot reload.** Toggling the plugin can leave stale pi processes. Full restart is cleaner.
- **No mobile.** Requires Electron.

## Credits

Built on [pi](https://github.com/mariozechner/pi-coding-agent) by [Mario Zechner](https://github.com/mariozechner). Go star it. It's doing the real work.

## License

MIT
