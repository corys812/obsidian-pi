# Chat View Architecture

The chat view spawns `pi --mode rpc` as a child process and renders the conversation in a native Obsidian sidebar panel.

## Component Model

```
ChatView (chat-view.ts)
├── StatusBar (status-bar.ts)
│   ├── TopBar — session controls (📋 🔍 📂 ➕)
│   └── FooterBar — model, thinking, context %, cost, streaming
├── Messages area — scrollable div of rendered messages
│   ├── MessageRenderer (markdown-renderer.ts) — streaming + finalized markdown
│   ├── ToolRenderer (tool-renderer.ts) — collapsible tool call blocks
│   └── renderThinkingBlock — collapsible thinking content
├── InputBar (input-bar.ts) — textarea, autocomplete, file chips, steer/follow-up
├── DialogHandler (dialog-handler.ts) — extension UI → Obsidian modals
└── PiRpcClient (pi-rpc-client.ts) — child process, JSONL protocol
    └── StreamHandler (stream-handler.ts) — accumulates streaming deltas
```

## Data Flow

1. User types in InputBar → `onSubmit` callback → `ChatView.handleSubmit()`
2. ChatView calls `PiRpcClient.prompt(text)` → writes JSON to pi's stdin
3. Pi streams events on stdout → PiRpcClient parses JSONL → emits typed events
4. ChatView routes events:
   - `message_update` → StreamHandler → MessageRenderer (streaming preview)
   - `message_end` → MessageRenderer.finalize() (full Obsidian markdown)
   - `tool_execution_*` → ToolRenderer (collapsible blocks)
   - `extension_ui_request` → DialogHandler (Obsidian modals)
   - `agent_start/end` → InputBar streaming state + StatusBar indicators

## Key Files

| File | Lines | Purpose |
|------|-------|---------|
| `types.ts` | 751 | Complete Pi RPC protocol type definitions |
| `pi-rpc-client.ts` | 429 | Spawn pi, JSONL parsing, typed event emitter, command methods |
| `stream-handler.ts` | 181 | Accumulates text/thinking/toolcall deltas with debounced render |
| `markdown-renderer.ts` | 191 | Streaming preview (lightweight) + finalized render (MarkdownRenderer) |
| `tool-renderer.ts` | 232 | Collapsible tool blocks with per-tool-type formatting |
| `input-bar.ts` | 517 | Textarea, @file autocomplete, /command autocomplete, file chips, steer/follow-up |
| `status-bar.ts` | 233 | TopBar (session controls) + FooterBar (model/status) |
| `dialog-handler.ts` | 330 | Maps extension_ui_request → Obsidian Modal/SuggestModal/Notice |
| `chat-view.ts` | ~700 | Main ItemView orchestrating all components |

## Protocol Notes

- Pi RPC uses JSONL (one JSON object per line) over stdin/stdout
- The JSONL parser splits on `\n` only — NOT readline (which breaks on U+2028/U+2029)
- Commands have an `id` field for request-response correlation
- Events stream asynchronously (no id)
- `extension_ui_request` events require an `extension_ui_response` back on stdin

## Session Management

- Sessions stored in `vault/.pi/chat-sessions/`
- `--continue` flag auto-resumes the last session
- `--session-dir` points to vault-local storage
- `--append-system-prompt` injects `vault/.pi/chat-prompt.md`

## Adding a New Feature

1. If it's a new UI component, create a new `.ts` file in this directory
2. Wire it into `chat-view.ts` in the `onOpen()` method
3. Add CSS classes to `styles.css` (use Obsidian CSS variables for theme compatibility)
4. If it needs new RPC commands, add types to `types.ts` and methods to `pi-rpc-client.ts`
