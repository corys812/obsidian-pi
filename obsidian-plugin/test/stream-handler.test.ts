// ============================================================================
// Unit tests for StreamHandler
// Run with: npx tsx test/stream-handler.test.ts
// ============================================================================

import { readFileSync } from "fs";
import { join } from "path";

// We need to import without window.require — patch for Node context
import { StreamHandler } from "../src/chat/stream-handler";
import type { MessageUpdateEvent, MessageEndEvent } from "../src/chat/types";

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

let passed = 0;
let failed = 0;

function assert(condition: boolean, msg: string): void {
  if (condition) { passed++; console.log(`  ✅ ${msg}`); }
  else { failed++; console.error(`  ❌ ${msg}`); }
}

function assertEqual(actual: unknown, expected: unknown, msg: string): void {
  if (JSON.stringify(actual) === JSON.stringify(expected)) { passed++; console.log(`  ✅ ${msg}`); }
  else { failed++; console.error(`  ❌ ${msg}\n     Expected: ${JSON.stringify(expected)}\n     Actual:   ${JSON.stringify(actual)}`); }
}

function loadFixtureEvents(name: string): unknown[] {
  const raw = readFileSync(join(__dirname, "fixtures", name), "utf-8");
  return raw.trim().split("\n").map((line) => JSON.parse(line));
}

// ---------------------------------------------------------------------------
// Tests
// ---------------------------------------------------------------------------

async function main() {
console.log("\n=== StreamHandler Tests ===\n");

// Test 1: Text streaming accumulation
console.log("Test 1: Text streaming from simple-response fixture");
{
  const handler = new StreamHandler(0); // no debounce for testing
  let renderCount = 0;
  handler.onRender(() => renderCount++);

  const events = loadFixtureEvents("simple-response.jsonl");
  for (const event of events) {
    const e = event as { type: string };
    if (e.type === "message_update") {
      handler.handleUpdate(e as MessageUpdateEvent);
    } else if (e.type === "message_end") {
      // Only handle assistant message_end (not user message_end)
      const msg = (e as MessageEndEvent).message;
      if (msg.role === "assistant") {
        handler.handleEnd(e as MessageEndEvent);
      }
    }
  }

  const state = handler.getState();
  assert(state.text.length > 0, `Accumulated text: "${state.text.slice(0, 50)}..."`);
  assert(!state.active, "Stream is no longer active");
  assert(renderCount > 0, `Render called ${renderCount} times`);
}

// Test 2: Thinking accumulation
console.log("\nTest 2: Thinking from synthetic-thinking fixture");
{
  const handler = new StreamHandler(0);
  const events = loadFixtureEvents("synthetic-thinking.jsonl");

  for (const event of events) {
    const e = event as { type: string };
    if (e.type === "message_update") handler.handleUpdate(e as MessageUpdateEvent);
    else if (e.type === "message_end") {
      const msg = (e as MessageEndEvent).message;
      if (msg.role === "assistant") handler.handleEnd(e as MessageEndEvent);
    }
  }

  const state = handler.getState();
  assert(state.thinking.includes("think about this"), `Thinking text captured: "${state.thinking.slice(0, 40)}..."`);
  assert(state.text.includes("Based on my analysis"), `Text also captured: "${state.text.slice(0, 40)}..."`);
  assert(!state.isThinking, "No longer in thinking state");
}

// Test 3: Tool call tracking
console.log("\nTest 3: Tool calls from synthetic-parallel-tools fixture");
{
  const handler = new StreamHandler(0);
  const events = loadFixtureEvents("synthetic-parallel-tools.jsonl");

  for (const event of events) {
    const e = event as { type: string };
    if (e.type === "message_update") handler.handleUpdate(e as MessageUpdateEvent);
    else if (e.type === "message_end") {
      const msg = (e as MessageEndEvent).message;
      if (msg.role === "assistant" && state2ndPass) handler.handleEnd(e as MessageEndEvent);
    }
  }

  // After first assistant message (tool calls), check completed tool calls
  // We need to handle this differently — reset between messages
  const handler2 = new StreamHandler(0);
  let assistantMsgCount = 0;
  let firstState: ReturnType<typeof handler2.getState> | null = null;

  for (const event of events) {
    const e = event as { type: string };
    if (e.type === "message_start") {
      const msg = (e as any).message;
      if (msg.role === "assistant") {
        if (assistantMsgCount > 0) {
          firstState = { ...handler2.getState() };
          handler2.reset();
        }
        assistantMsgCount++;
      }
    }
    if (e.type === "message_update") handler2.handleUpdate(e as MessageUpdateEvent);
    if (e.type === "message_end" && (e as any).message.role === "assistant") {
      handler2.handleEnd(e as MessageEndEvent);
    }
  }

  assert(firstState !== null, "Captured first assistant message state");
  if (firstState) {
    assertEqual(firstState.completedToolCalls.length, 2, "First message has 2 completed tool calls");
    assertEqual(firstState.completedToolCalls[0]?.name, "bash", "First tool is bash");
    assertEqual(firstState.completedToolCalls[1]?.name, "read", "Second tool is read");
  }

  const finalState = handler2.getState();
  assert(finalState.text.includes("are the files"), `Final text: "${finalState.text}"`);
}
// Hack: needed for the simple loop above
var state2ndPass = true;

// Test 4: Debounce behavior (async)
console.log("\nTest 4: Debounce limits render frequency");
await (async () => {
  const handler = new StreamHandler(50); // 50ms debounce
  let renderCount = 0;
  handler.onRender(() => renderCount++);

  // Fire 50 rapid text_delta events
  for (let i = 0; i < 50; i++) {
    handler.handleUpdate({
      type: "message_update",
      message: { role: "assistant", content: [], api: "", provider: "", model: "", stopReason: "stop", timestamp: 0 },
      assistantMessageEvent: {
        type: "text_delta",
        contentIndex: 0,
        delta: `word${i} `,
        partial: {},
      },
    } as MessageUpdateEvent);
  }

  // Immediately after firing all events, render count should be low (debounced)
  assert(renderCount <= 2, `Render count immediately after: ${renderCount} (expected ≤2)`);

  // Wait for debounce to flush
  await new Promise((resolve) => setTimeout(resolve, 100));
  assert(renderCount >= 1, `Render count after debounce: ${renderCount} (expected ≥1)`);
  assert(renderCount <= 10, `Render count reasonable: ${renderCount} (expected ≤10 for 50 events)`);

  const state = handler.getState();
  assert(state.text.includes("word0"), "Text accumulated despite debounce");
  assert(state.text.includes("word49"), "All 50 words accumulated");
})();

// Test 5: Reset clears state
console.log("\nTest 5: Reset clears state");
{
  const handler = new StreamHandler(0);
  handler.handleUpdate({
    type: "message_update",
    message: { role: "assistant", content: [], api: "", provider: "", model: "", stopReason: "stop", timestamp: 0 },
    assistantMessageEvent: { type: "text_delta", contentIndex: 0, delta: "hello", partial: {} },
  } as MessageUpdateEvent);

  assert(handler.getState().text === "hello", "Has text before reset");
  handler.reset();
  assert(handler.getState().text === "", "Text cleared after reset");
  assert(handler.getState().active, "Active after reset (ready for new stream)");
}

// Test 6: Error handling
console.log("\nTest 6: Error delta sets error state");
{
  const handler = new StreamHandler(0);
  handler.handleUpdate({
    type: "message_update",
    message: { role: "assistant", content: [], api: "", provider: "", model: "", stopReason: "stop", timestamp: 0 },
    assistantMessageEvent: { type: "text_delta", contentIndex: 0, delta: "partial text", partial: {} },
  } as MessageUpdateEvent);
  handler.handleUpdate({
    type: "message_update",
    message: { role: "assistant", content: [], api: "", provider: "", model: "", stopReason: "stop", timestamp: 0 },
    assistantMessageEvent: { type: "error", reason: "aborted" },
  } as MessageUpdateEvent);

  const state = handler.getState();
  assert(!state.active, "Not active after error");
  assertEqual(state.error, "aborted", "Error reason captured");
  assert(state.text === "partial text", "Partial text preserved");
}

// ---------------------------------------------------------------------------
// Summary
// ---------------------------------------------------------------------------

console.log(`\n=== Results: ${passed} passed, ${failed} failed ===\n`);
process.exit(failed > 0 ? 1 : 0);
}

main();
