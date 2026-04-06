# Pi Obsidian Extension

A [pi](https://github.com/mariozechner/pi-coding-agent) extension that gives pi access to your Obsidian vault through the plugin's WebSocket bridge.

## What It Does

- Connects to the Obsidian plugin's bridge server on `localhost:27182`
- Registers 25 tools for vault operations (read, write, search, tags, links, properties, etc.)
- Injects vault context (active note, recent files, tags) into each pi session
- Listens for workspace events (active note changes)

## Install

```bash
# macOS/Linux
cp -r pi-extension ~/.pi/agent/extensions/obsidian
cd ~/.pi/agent/extensions/obsidian && npm install

# Windows (PowerShell)
xcopy pi-extension "$env:USERPROFILE\.pi\agent\extensions\obsidian" /E /I
cd "$env:USERPROFILE\.pi\agent\extensions\obsidian"
npm install
```

Restart pi for the extension to load.

## Requirements

- The obsidian-pi plugin must be installed and running in Obsidian
- Pi reads the connection details from `~/.pi/obsidian-bridge.json` (written automatically by the plugin)

## How It Works

On `session_start`, the extension reads the auth file and connects to the bridge via WebSocket. If Obsidian isn't running, it silently skips. Pi works fine without it.

Run `/obsidian` inside pi to check connection status.

## Tools

All tools are prefixed with `obsidian_`. See the [main README](../README.md) for the full list.
