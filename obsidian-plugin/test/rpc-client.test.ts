// ============================================================================
// Unit tests for PiRpcClient JSONL parsing and event routing.
// Run with: npx tsx test/rpc-client.test.ts
// ============================================================================

import { readFileSync } from "fs";
import { join } from "path";

// ---------------------------------------------------------------------------
// Minimal mock of the JSONL parser logic (extracted from PiRpcClient)
// We test the parsing separately from child_process spawning.
// ---------------------------------------------------------------------------

interface ParsedMessage {
  type: string;
  [key: string]: unknown;
}

class JsonlParser {
  private buffer = "";
  readonly messages: ParsedMessage[] = [];

  /** Feed raw data (simulating stdout chunks). */
  feed(data: string): void {
    this.buffer += data;
    let idx: number;
    while ((idx = this.buffer.indexOf("\n")) !== -1) {
      let line = this.buffer.slice(0, idx);
      this.buffer = this.buffer.slice(idx + 1);
      if (line.endsWith("\r")) line = line.slice(0, -1);
      if (!line) continue;
      try {
        this.messages.push(JSON.parse(line));
      } catch {
        console.warn("Parse error:", line.slice(0, 100));
      }
    }
  }

  /** Check if buffer has incomplete data. */
  get hasPartial(): boolean {
    return this.buffer.length > 0;
  }
}

// ---------------------------------------------------------------------------
// Test helpers
// ---------------------------------------------------------------------------

let passed = 0;
let failed = 0;

function assert(condition: boolean, msg: string): void {
  if (condition) {
    passed++;
    console.log(`  ✅ ${msg}`);
  } else {
    failed++;
    console.error(`  ❌ ${msg}`);
  }
}

function assertEqual(actual: unknown, expected: unknown, msg: string): void {
  if (JSON.stringify(actual) === JSON.stringify(expected)) {
    passed++;
    console.log(`  ✅ ${msg}`);
  } else {
    failed++;
    console.error(`  ❌ ${msg}`);
    console.error(`     Expected: ${JSON.stringify(expected)}`);
    console.error(`     Actual:   ${JSON.stringify(actual)}`);
  }
}

function loadFixture(name: string): string {
  return readFileSync(join(__dirname, "fixtures", name), "utf-8");
}

// ---------------------------------------------------------------------------
// Tests
// ---------------------------------------------------------------------------

console.log("\n=== JSONL Parser Tests ===\n");

// Test 1: Parse simple-response fixture
console.log("Test 1: Parse simple-response fixture");
{
  const parser = new JsonlParser();
  parser.feed(loadFixture("simple-response.jsonl"));
  assert(parser.messages.length === 22, `Parsed 22 messages (got ${parser.messages.length})`);
  assert(!parser.hasPartial, "No partial data remaining");

  // Check for expected event types
  const types = parser.messages.map((m) => m.type);
  assert(types.includes("response"), "Contains response events");
  assert(types.includes("agent_start"), "Contains agent_start");
  assert(types.includes("message_update"), "Contains message_update");
  assert(types.includes("agent_end"), "Contains agent_end");
}

// Test 2: Parse tool-call fixture
console.log("\nTest 2: Parse tool-call fixture");
{
  const parser = new JsonlParser();
  parser.feed(loadFixture("tool-call.jsonl"));
  assert(parser.messages.length === 37, `Parsed 37 messages (got ${parser.messages.length})`);

  const types = parser.messages.map((m) => m.type);
  assert(types.includes("tool_execution_start"), "Contains tool_execution_start");
  assert(types.includes("tool_execution_update"), "Contains tool_execution_update");
  assert(types.includes("tool_execution_end"), "Contains tool_execution_end");

  // Find the tool execution events
  const toolStarts = parser.messages.filter((m) => m.type === "tool_execution_start");
  assert(toolStarts.length >= 1, `Has at least 1 tool start (got ${toolStarts.length})`);
  assert(toolStarts[0].toolName === "bash", `Tool name is bash (got ${toolStarts[0].toolName})`);
}

// Test 3: Split buffering — feed data in chunks
console.log("\nTest 3: Split buffering across chunks");
{
  const parser = new JsonlParser();
  const fullData = loadFixture("simple-response.jsonl");

  // Split into random-sized chunks
  let offset = 0;
  const chunkSizes = [3, 7, 15, 1, 50, 200, 5, 100, 2];
  let chunkIdx = 0;
  while (offset < fullData.length) {
    const size = chunkSizes[chunkIdx % chunkSizes.length];
    parser.feed(fullData.slice(offset, offset + size));
    offset += size;
    chunkIdx++;
  }

  assert(parser.messages.length === 22, `Chunked parse got 22 messages (got ${parser.messages.length})`);
  assert(!parser.hasPartial, "No leftover after complete data");
}

// Test 4: Partial line buffering
console.log("\nTest 4: Partial line stays in buffer");
{
  const parser = new JsonlParser();
  parser.feed('{"type":"agent_start"}\n{"type":"agen');
  assert(parser.messages.length === 1, "Only 1 complete message parsed");
  assert(parser.hasPartial, "Partial data in buffer");

  // Complete the line
  parser.feed('t_end","messages":[]}\n');
  assert(parser.messages.length === 2, "Now 2 messages after completing partial");
  assert(!parser.hasPartial, "No partial after completion");
  assertEqual(parser.messages[1].type, "agent_end", "Second message is agent_end");
}

// Test 5: JSON string containing literal newline escape
console.log("\nTest 5: JSON with escaped newlines in string values");
{
  const parser = new JsonlParser();
  // This is a single JSON line where a string value contains \n (escaped as \\n in JSON)
  parser.feed('{"type":"tool_execution_end","result":{"content":[{"type":"text","text":"line1\\nline2\\nline3"}]}}\n');
  assert(parser.messages.length === 1, "Parsed as single message");
  const text = (parser.messages[0] as any).result.content[0].text;
  assertEqual(text, "line1\nline2\nline3", "Newlines in JSON string are preserved");
}

// Test 6: Command-response correlation
console.log("\nTest 6: Command-response correlation by ID");
{
  const parser = new JsonlParser();
  parser.feed(loadFixture("simple-response.jsonl"));

  // Find the get_state response
  const stateResp = parser.messages.find(
    (m) => m.type === "response" && (m as any).command === "get_state",
  );
  assert(stateResp !== undefined, "Found get_state response");
  assert((stateResp as any).id === "state-1", `Response ID matches request (got ${(stateResp as any).id})`);
  assert((stateResp as any).success === true, "Response is successful");
  assert((stateResp as any).data?.model !== undefined, "Response data contains model");
}

// Test 7: Parse parallel tools fixture
console.log("\nTest 7: Parse parallel tools fixture");
{
  const parser = new JsonlParser();
  parser.feed(loadFixture("synthetic-parallel-tools.jsonl"));

  const toolStarts = parser.messages.filter((m) => m.type === "tool_execution_start");
  assertEqual(toolStarts.length, 2, "Has 2 tool execution starts");

  const toolIds = toolStarts.map((m) => (m as any).toolCallId);
  assert(toolIds.includes("call_001"), "Has call_001");
  assert(toolIds.includes("call_002"), "Has call_002");

  const toolEnds = parser.messages.filter((m) => m.type === "tool_execution_end");
  assertEqual(toolEnds.length, 2, "Has 2 tool execution ends");
}

// Test 8: Parse thinking fixture
console.log("\nTest 8: Parse thinking fixture");
{
  const parser = new JsonlParser();
  parser.feed(loadFixture("synthetic-thinking.jsonl"));

  const updates = parser.messages.filter((m) => m.type === "message_update");
  const thinkingStart = updates.find(
    (m) => (m as any).assistantMessageEvent?.type === "thinking_start",
  );
  const thinkingEnd = updates.find(
    (m) => (m as any).assistantMessageEvent?.type === "thinking_end",
  );
  assert(thinkingStart !== undefined, "Has thinking_start event");
  assert(thinkingEnd !== undefined, "Has thinking_end event");
  const thinkingContent = (thinkingEnd as any).assistantMessageEvent.content;
  assert(thinkingContent.includes("think about this"), `Thinking content captured (got ${thinkingContent.slice(0, 30)}...)`);
}

// Test 9: Parse extension UI requests
console.log("\nTest 9: Parse extension UI requests");
{
  const parser = new JsonlParser();
  parser.feed(loadFixture("synthetic-extension-ui.jsonl"));

  const uiRequests = parser.messages.filter((m) => m.type === "extension_ui_request");
  assertEqual(uiRequests.length, 9, "Has 9 UI requests");

  const methods = uiRequests.map((m) => (m as any).method);
  assert(methods.includes("confirm"), "Has confirm");
  assert(methods.includes("select"), "Has select");
  assert(methods.includes("input"), "Has input");
  assert(methods.includes("editor"), "Has editor");
  assert(methods.includes("notify"), "Has notify");
  assert(methods.includes("setStatus"), "Has setStatus");
}

// Test 10: \r\n line endings
console.log("\nTest 10: Handle \\r\\n line endings");
{
  const parser = new JsonlParser();
  parser.feed('{"type":"agent_start"}\r\n{"type":"agent_end","messages":[]}\r\n');
  assertEqual(parser.messages.length, 2, "Parsed 2 messages with \\r\\n endings");
}

// ---------------------------------------------------------------------------
// Summary
// ---------------------------------------------------------------------------

console.log(`\n=== Results: ${passed} passed, ${failed} failed ===\n`);
process.exit(failed > 0 ? 1 : 0);
