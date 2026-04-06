#!/usr/bin/env node
// Capture pi RPC session output for test fixtures.
// Usage: node capture-fixture.js <fixture-name> <prompt>
// Example: node capture-fixture.js simple-response "Reply with exactly: The answer is 4."

const { spawn } = require("child_process");
const fs = require("fs");
const path = require("path");

const fixtureName = process.argv[2] || "test";
const promptText = process.argv[3] || "Say hello";
const outFile = path.join(__dirname, "fixtures", `${fixtureName}.jsonl`);

const pi = spawn("pi", ["--mode", "rpc", "--no-session"], {
  cwd: process.cwd(),
  stdio: ["pipe", "pipe", "pipe"],
  shell: true,
});

const lines = [];
let buffer = "";
let agentEnded = false;

pi.stdout.on("data", (chunk) => {
  buffer += chunk.toString();
  let idx;
  while ((idx = buffer.indexOf("\n")) !== -1) {
    const line = buffer.slice(0, idx).replace(/\r$/, "");
    buffer = buffer.slice(idx + 1);
    if (!line) continue;
    lines.push(line);
    
    // Pretty-print to console
    try {
      const parsed = JSON.parse(line);
      console.log(`[${parsed.type}]`, parsed.type === "message_update" 
        ? parsed.assistantMessageEvent?.type 
        : parsed.id || parsed.toolName || "");
      
      if (parsed.type === "agent_end") {
        agentEnded = true;
        // Wait a moment for any trailing events, then kill
        setTimeout(() => {
          pi.stdin.end();
          setTimeout(() => pi.kill(), 500);
        }, 1000);
      }
    } catch {}
  }
});

pi.stderr.on("data", (chunk) => {
  process.stderr.write(chunk);
});

pi.on("close", (code) => {
  fs.writeFileSync(outFile, lines.join("\n") + "\n");
  console.log(`\nCaptured ${lines.length} events → ${outFile}`);
  process.exit(0);
});

// Send get_state first, then prompt after a brief delay
pi.stdin.write(JSON.stringify({ id: "state-1", type: "get_state" }) + "\n");

setTimeout(() => {
  console.log(`\nSending prompt: ${promptText}\n`);
  pi.stdin.write(JSON.stringify({ id: "prompt-1", type: "prompt", message: promptText }) + "\n");
}, 1000);

// Safety timeout
setTimeout(() => {
  console.log("\nTimeout - killing pi");
  pi.stdin.end();
  setTimeout(() => pi.kill(), 500);
}, 60000);
