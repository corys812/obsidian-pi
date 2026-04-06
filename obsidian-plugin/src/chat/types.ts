// ============================================================================
// Pi RPC Protocol Types
// Mapped from: pi-coding-agent/docs/rpc.md
// ============================================================================

// ---------------------------------------------------------------------------
// Commands (client → pi via stdin)
// ---------------------------------------------------------------------------

export interface RpcCommand {
  id?: string | number;
  type: string;
}

export interface PromptCommand extends RpcCommand {
  type: "prompt";
  message: string;
  images?: ImageContent[];
  streamingBehavior?: "steer" | "followUp";
}

export interface SteerCommand extends RpcCommand {
  type: "steer";
  message: string;
  images?: ImageContent[];
}

export interface FollowUpCommand extends RpcCommand {
  type: "follow_up";
  message: string;
  images?: ImageContent[];
}

export interface AbortCommand extends RpcCommand {
  type: "abort";
}

export interface GetStateCommand extends RpcCommand {
  type: "get_state";
}

export interface GetMessagesCommand extends RpcCommand {
  type: "get_messages";
}

export interface SetModelCommand extends RpcCommand {
  type: "set_model";
  provider: string;
  modelId: string;
}

export interface CycleModelCommand extends RpcCommand {
  type: "cycle_model";
}

export interface SetThinkingLevelCommand extends RpcCommand {
  type: "set_thinking_level";
  level: ThinkingLevel;
}

export interface CycleThinkingLevelCommand extends RpcCommand {
  type: "cycle_thinking_level";
}

export interface CompactCommand extends RpcCommand {
  type: "compact";
  customInstructions?: string;
}

export interface NewSessionCommand extends RpcCommand {
  type: "new_session";
  parentSession?: string;
}

export interface ForkCommand extends RpcCommand {
  type: "fork";
  entryId: string;
}

export interface GetForkMessagesCommand extends RpcCommand {
  type: "get_fork_messages";
}

export interface GetSessionStatsCommand extends RpcCommand {
  type: "get_session_stats";
}

export interface GetAvailableModelsCommand extends RpcCommand {
  type: "get_available_models";
}

export interface GetCommandsCommand extends RpcCommand {
  type: "get_commands";
}

export interface SetAutoCompactionCommand extends RpcCommand {
  type: "set_auto_compaction";
  enabled: boolean;
}

export interface BashCommand extends RpcCommand {
  type: "bash";
  command: string;
}

export interface SetSessionNameCommand extends RpcCommand {
  type: "set_session_name";
  name: string;
}

export interface SwitchSessionCommand extends RpcCommand {
  type: "switch_session";
  sessionPath: string;
}

export interface GetLastAssistantTextCommand extends RpcCommand {
  type: "get_last_assistant_text";
}

export interface ExportHtmlCommand extends RpcCommand {
  type: "export_html";
  outputPath?: string;
}

export type AnyRpcCommand =
  | PromptCommand
  | SteerCommand
  | FollowUpCommand
  | AbortCommand
  | GetStateCommand
  | GetMessagesCommand
  | SetModelCommand
  | CycleModelCommand
  | SetThinkingLevelCommand
  | CycleThinkingLevelCommand
  | CompactCommand
  | NewSessionCommand
  | ForkCommand
  | GetForkMessagesCommand
  | GetSessionStatsCommand
  | GetAvailableModelsCommand
  | GetCommandsCommand
  | SetAutoCompactionCommand
  | BashCommand
  | SetSessionNameCommand
  | SwitchSessionCommand
  | GetLastAssistantTextCommand
  | ExportHtmlCommand;

// ---------------------------------------------------------------------------
// Responses (pi → client via stdout, have "type": "response")
// ---------------------------------------------------------------------------

export interface RpcResponse {
  type: "response";
  id?: string | number;
  command: string;
  success: boolean;
  error?: string;
  data?: unknown;
}

export interface GetStateData {
  model: Model | null;
  thinkingLevel: ThinkingLevel;
  isStreaming: boolean;
  isCompacting: boolean;
  steeringMode: "all" | "one-at-a-time";
  followUpMode: "all" | "one-at-a-time";
  sessionFile: string | null;
  sessionId: string | null;
  sessionName?: string;
  autoCompactionEnabled: boolean;
  messageCount: number;
  pendingMessageCount: number;
}

export interface GetMessagesData {
  messages: AgentMessage[];
}

export interface GetSessionStatsData {
  sessionFile: string | null;
  sessionId: string | null;
  userMessages: number;
  assistantMessages: number;
  toolCalls: number;
  toolResults: number;
  totalMessages: number;
  tokens: {
    input: number;
    output: number;
    cacheRead: number;
    cacheWrite: number;
    total: number;
  };
  cost: number;
  contextUsage?: {
    tokens: number | null;
    contextWindow: number;
    percent: number | null;
  };
}

export interface GetForkMessagesData {
  messages: Array<{ entryId: string; text: string }>;
}

export interface ForkData {
  text: string;
  cancelled: boolean;
}

export interface NewSessionData {
  cancelled: boolean;
}

export interface GetAvailableModelsData {
  models: Model[];
}

export interface CycleModelData {
  model: Model;
  thinkingLevel: ThinkingLevel;
  isScoped: boolean;
}

export interface GetCommandsData {
  commands: Array<{
    name: string;
    description?: string;
    source: "extension" | "prompt" | "skill";
    location?: "user" | "project" | "path";
    path?: string;
  }>;
}

// ---------------------------------------------------------------------------
// Events (pi → client via stdout, async during agent operation)
// ---------------------------------------------------------------------------

export interface AgentStartEvent {
  type: "agent_start";
}

export interface AgentEndEvent {
  type: "agent_end";
  messages: AgentMessage[];
}

export interface TurnStartEvent {
  type: "turn_start";
}

export interface TurnEndEvent {
  type: "turn_end";
  message: AgentMessage;
  toolResults: AgentMessage[];
}

export interface MessageStartEvent {
  type: "message_start";
  message: AgentMessage;
}

export interface MessageUpdateEvent {
  type: "message_update";
  message: AgentMessage;
  assistantMessageEvent: AssistantMessageDelta;
}

export interface MessageEndEvent {
  type: "message_end";
  message: AgentMessage;
}

export interface ToolExecutionStartEvent {
  type: "tool_execution_start";
  toolCallId: string;
  toolName: string;
  args: Record<string, unknown>;
}

export interface ToolExecutionUpdateEvent {
  type: "tool_execution_update";
  toolCallId: string;
  toolName: string;
  args: Record<string, unknown>;
  partialResult: ToolResult;
}

export interface ToolExecutionEndEvent {
  type: "tool_execution_end";
  toolCallId: string;
  toolName: string;
  result: ToolResult;
  isError: boolean;
}

export interface QueueUpdateEvent {
  type: "queue_update";
  steering: string[];
  followUp: string[];
}

export interface CompactionStartEvent {
  type: "compaction_start";
  reason: "manual" | "threshold" | "overflow";
}

export interface CompactionEndEvent {
  type: "compaction_end";
  reason: "manual" | "threshold" | "overflow";
  result: {
    summary: string;
    firstKeptEntryId: string;
    tokensBefore: number;
    details: Record<string, unknown>;
  } | null;
  aborted: boolean;
  willRetry: boolean;
  errorMessage?: string;
}

export interface AutoRetryStartEvent {
  type: "auto_retry_start";
  attempt: number;
  maxAttempts: number;
  delayMs: number;
  errorMessage: string;
}

export interface AutoRetryEndEvent {
  type: "auto_retry_end";
  success: boolean;
  attempt: number;
  finalError?: string;
}

export interface ExtensionErrorEvent {
  type: "extension_error";
  extensionPath: string;
  event: string;
  error: string;
}

export type RpcEvent =
  | AgentStartEvent
  | AgentEndEvent
  | TurnStartEvent
  | TurnEndEvent
  | MessageStartEvent
  | MessageUpdateEvent
  | MessageEndEvent
  | ToolExecutionStartEvent
  | ToolExecutionUpdateEvent
  | ToolExecutionEndEvent
  | QueueUpdateEvent
  | CompactionStartEvent
  | CompactionEndEvent
  | AutoRetryStartEvent
  | AutoRetryEndEvent
  | ExtensionErrorEvent
  | ExtensionUIRequest;

// ---------------------------------------------------------------------------
// Extension UI Protocol (sub-protocol over RPC)
// ---------------------------------------------------------------------------

export interface ExtensionUIRequestBase {
  type: "extension_ui_request";
  id: string;
  method: string;
}

export interface ConfirmUIRequest extends ExtensionUIRequestBase {
  method: "confirm";
  title: string;
  message: string;
  timeout?: number;
}

export interface SelectUIRequest extends ExtensionUIRequestBase {
  method: "select";
  title: string;
  options: string[];
  timeout?: number;
}

export interface InputUIRequest extends ExtensionUIRequestBase {
  method: "input";
  title: string;
  placeholder?: string;
  timeout?: number;
}

export interface EditorUIRequest extends ExtensionUIRequestBase {
  method: "editor";
  title: string;
  prefill?: string;
  timeout?: number;
}

export interface NotifyUIRequest extends ExtensionUIRequestBase {
  method: "notify";
  message: string;
  notifyType?: "info" | "warning" | "error";
}

export interface SetStatusUIRequest extends ExtensionUIRequestBase {
  method: "setStatus";
  statusKey: string;
  statusText?: string;
}

export interface SetWidgetUIRequest extends ExtensionUIRequestBase {
  method: "setWidget";
  widgetKey: string;
  widgetLines?: string[];
  widgetPlacement?: "aboveEditor" | "belowEditor";
}

export interface SetTitleUIRequest extends ExtensionUIRequestBase {
  method: "setTitle";
  title: string;
}

export interface SetEditorTextUIRequest extends ExtensionUIRequestBase {
  method: "set_editor_text";
  text: string;
}

export type ExtensionUIRequest =
  | ConfirmUIRequest
  | SelectUIRequest
  | InputUIRequest
  | EditorUIRequest
  | NotifyUIRequest
  | SetStatusUIRequest
  | SetWidgetUIRequest
  | SetTitleUIRequest
  | SetEditorTextUIRequest;

// Dialog requests (require a response)
export type DialogUIRequest =
  | ConfirmUIRequest
  | SelectUIRequest
  | InputUIRequest
  | EditorUIRequest;

// Fire-and-forget requests (no response needed)
export type FireAndForgetUIRequest =
  | NotifyUIRequest
  | SetStatusUIRequest
  | SetWidgetUIRequest
  | SetTitleUIRequest
  | SetEditorTextUIRequest;

export interface ExtensionUIResponse {
  type: "extension_ui_response";
  id: string;
  value?: string;
  confirmed?: boolean;
  cancelled?: boolean;
}

// ---------------------------------------------------------------------------
// Message types (shared across events and responses)
// ---------------------------------------------------------------------------

export type ThinkingLevel = "off" | "minimal" | "low" | "medium" | "high" | "xhigh";

export interface Model {
  id: string;
  name: string;
  api: string;
  provider: string;
  baseUrl: string;
  reasoning: boolean;
  input: string[];
  contextWindow: number;
  maxTokens: number;
  cost: {
    input: number;
    output: number;
    cacheRead: number;
    cacheWrite: number;
  };
}

export interface TextContent {
  type: "text";
  text: string;
}

export interface ImageContent {
  type: "image";
  data: string;
  mimeType: string;
}

export interface ThinkingContent {
  type: "thinking";
  thinking: string;
}

export interface ToolCallContent {
  type: "toolCall";
  id: string;
  name: string;
  arguments: Record<string, unknown>;
}

export type ContentBlock = TextContent | ImageContent | ThinkingContent | ToolCallContent;

export interface UserMessage {
  role: "user";
  content: string | ContentBlock[];
  timestamp: number;
  attachments?: Attachment[];
}

export interface AssistantMessage {
  role: "assistant";
  content: ContentBlock[];
  api: string;
  provider: string;
  model: string;
  usage?: {
    input: number;
    output: number;
    cacheRead: number;
    cacheWrite: number;
    cost?: { input: number; output: number; cacheRead: number; cacheWrite: number; total: number };
  };
  stopReason: "stop" | "length" | "toolUse" | "error" | "aborted";
  timestamp: number;
}

export interface ToolResultMessage {
  role: "toolResult";
  toolCallId: string;
  toolName: string;
  content: ContentBlock[];
  isError: boolean;
  timestamp: number;
  details?: Record<string, unknown>;
}

export interface BashExecutionMessage {
  role: "bashExecution";
  command: string;
  output: string;
  exitCode: number;
  cancelled: boolean;
  truncated: boolean;
  fullOutputPath: string | null;
  timestamp: number;
}

export interface CustomMessage {
  role: "custom";
  customType: string;
  content: string;
  display: boolean;
  details?: Record<string, unknown>;
  timestamp: number;
}

export type AgentMessage =
  | UserMessage
  | AssistantMessage
  | ToolResultMessage
  | BashExecutionMessage
  | CustomMessage;

export interface Attachment {
  id: string;
  type: string;
  fileName: string;
  mimeType: string;
  size: number;
  content: string;
  extractedText?: string | null;
  preview?: string | null;
}

export interface ToolResult {
  content: ContentBlock[];
  details?: Record<string, unknown>;
}

// ---------------------------------------------------------------------------
// Streaming delta types (inside message_update events)
// ---------------------------------------------------------------------------

export interface StartDelta {
  type: "start";
}

export interface TextStartDelta {
  type: "text_start";
  contentIndex: number;
  partial: Record<string, unknown>;
}

export interface TextDeltaDelta {
  type: "text_delta";
  contentIndex: number;
  delta: string;
  partial: Record<string, unknown>;
}

export interface TextEndDelta {
  type: "text_end";
  contentIndex: number;
  content: string;
  partial: Record<string, unknown>;
}

export interface ThinkingStartDelta {
  type: "thinking_start";
  contentIndex: number;
  partial: Record<string, unknown>;
}

export interface ThinkingDeltaDelta {
  type: "thinking_delta";
  contentIndex: number;
  delta: string;
  partial: Record<string, unknown>;
}

export interface ThinkingEndDelta {
  type: "thinking_end";
  contentIndex: number;
  content: string;
  partial: Record<string, unknown>;
}

export interface ToolCallStartDelta {
  type: "toolcall_start";
  contentIndex: number;
  partial: Record<string, unknown>;
}

export interface ToolCallDeltaDelta {
  type: "toolcall_delta";
  contentIndex: number;
  delta: string;
  partial: Record<string, unknown>;
}

export interface ToolCallEndDelta {
  type: "toolcall_end";
  contentIndex: number;
  toolCall: ToolCallContent;
  partial: Record<string, unknown>;
}

export interface DoneDelta {
  type: "done";
  reason: "stop" | "length" | "toolUse";
}

export interface ErrorDelta {
  type: "error";
  reason: "aborted" | "error";
  error?: string;
}

export type AssistantMessageDelta =
  | StartDelta
  | TextStartDelta
  | TextDeltaDelta
  | TextEndDelta
  | ThinkingStartDelta
  | ThinkingDeltaDelta
  | ThinkingEndDelta
  | ToolCallStartDelta
  | ToolCallDeltaDelta
  | ToolCallEndDelta
  | DoneDelta
  | ErrorDelta;

// ---------------------------------------------------------------------------
// Convenience type guards
// ---------------------------------------------------------------------------

export function isRpcResponse(msg: unknown): msg is RpcResponse {
  return typeof msg === "object" && msg !== null && (msg as RpcResponse).type === "response";
}

export function isRpcEvent(msg: unknown): msg is RpcEvent {
  if (typeof msg !== "object" || msg === null) return false;
  const t = (msg as { type: string }).type;
  return t !== "response" && t !== undefined;
}

export function isExtensionUIRequest(msg: unknown): msg is ExtensionUIRequest {
  return typeof msg === "object" && msg !== null && (msg as ExtensionUIRequest).type === "extension_ui_request";
}

export function isDialogRequest(req: ExtensionUIRequest): req is DialogUIRequest {
  return ["confirm", "select", "input", "editor"].includes(req.method);
}

// ---------------------------------------------------------------------------
// RPC Client event map (for typed EventEmitter)
// ---------------------------------------------------------------------------

export interface PiRpcEventMap {
  // Agent lifecycle
  agent_start: AgentStartEvent;
  agent_end: AgentEndEvent;
  turn_start: TurnStartEvent;
  turn_end: TurnEndEvent;

  // Message streaming
  message_start: MessageStartEvent;
  message_update: MessageUpdateEvent;
  message_end: MessageEndEvent;

  // Tool execution
  tool_execution_start: ToolExecutionStartEvent;
  tool_execution_update: ToolExecutionUpdateEvent;
  tool_execution_end: ToolExecutionEndEvent;

  // Queue
  queue_update: QueueUpdateEvent;

  // Compaction
  compaction_start: CompactionStartEvent;
  compaction_end: CompactionEndEvent;

  // Retry
  auto_retry_start: AutoRetryStartEvent;
  auto_retry_end: AutoRetryEndEvent;

  // Extension UI
  extension_ui_request: ExtensionUIRequest;

  // Errors
  extension_error: ExtensionErrorEvent;

  // Client-side events (not from pi protocol)
  connected: { model: Model | null };
  disconnected: { reason: string; code?: number };
  error: { message: string };
  state_changed: GetStateData;
}
