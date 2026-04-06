// ============================================================================
// Obsidian Pi Bridge — Shared Protocol Types
// JSON-RPC 2.0 over WebSocket on localhost:27182
// ============================================================================

// ---------------------------------------------------------------------------
// JSON-RPC 2.0 base types
// ---------------------------------------------------------------------------

export interface JsonRpcRequest {
  jsonrpc: "2.0";
  id: number | string;
  method: string;
  params?: Record<string, unknown>;
}

export interface JsonRpcResponse {
  jsonrpc: "2.0";
  id: number | string;
  result?: unknown;
  error?: JsonRpcError;
}

export interface JsonRpcNotification {
  jsonrpc: "2.0";
  method: string;
  params?: Record<string, unknown>;
}

export interface JsonRpcError {
  code: number;
  message: string;
  data?: unknown;
}

// Standard JSON-RPC error codes
export const ErrorCodes = {
  PARSE_ERROR: -32700,
  INVALID_REQUEST: -32600,
  METHOD_NOT_FOUND: -32601,
  INVALID_PARAMS: -32602,
  INTERNAL_ERROR: -32603,
  // Custom codes
  NOT_AUTHENTICATED: -32000,
  VAULT_ERROR: -32001,
  FILE_NOT_FOUND: -32002,
  FILE_ALREADY_EXISTS: -32003,
  READ_ONLY_MODE: -32004,
  RATE_LIMITED: -32005,
} as const;

// ---------------------------------------------------------------------------
// Auth (first message on connection)
// ---------------------------------------------------------------------------

export interface AuthMessage {
  type: "auth";
  token: string;
}

export interface AuthResponse {
  type: "auth";
  success: boolean;
  vault?: string;
  error?: string;
}

// ---------------------------------------------------------------------------
// Method names
// ---------------------------------------------------------------------------

export const Methods = {
  // Vault
  VAULT_READ: "vault.read",
  VAULT_WRITE: "vault.write",
  VAULT_APPEND: "vault.append",
  VAULT_MODIFY: "vault.modify",
  VAULT_DELETE: "vault.delete",
  VAULT_LIST: "vault.list",
  VAULT_SEARCH: "vault.search",
  VAULT_CREATE: "vault.create",

  // Workspace
  WORKSPACE_ACTIVE: "workspace.active",
  WORKSPACE_OPEN: "workspace.open",
  WORKSPACE_RECENT: "workspace.recent",

  // Metadata
  METADATA_TAGS: "metadata.tags",
  METADATA_BACKLINKS: "metadata.backlinks",
  METADATA_FORWARD_LINKS: "metadata.forwardLinks",
  METADATA_PROPERTIES: "metadata.properties",
  METADATA_GRAPH: "metadata.graph",

  // Vault management
  VAULT_MOVE: "vault.move",
  VAULT_PROPERTIES_SET: "vault.propertiesSet",

  // Metadata analysis
  METADATA_UNRESOLVED: "metadata.unresolved",
  METADATA_ORPHANS: "metadata.orphans",
  METADATA_TASKS: "metadata.tasks",

  // Daily notes
  DAILY_TODAY: "daily.today",
  DAILY_APPEND: "daily.append",

  // Eval
  EVAL: "eval",

  // Commands
  WORKSPACE_COMMANDS: "workspace.commands",
  WORKSPACE_EXECUTE_COMMAND: "workspace.executeCommand",

  // Search with context
  VAULT_SEARCH_CONTEXT: "vault.searchContext",

  // Bases
  VAULT_BASES_READ: "vault.basesRead",
  VAULT_BASES_LIST: "vault.basesList",
} as const;

export type MethodName = (typeof Methods)[keyof typeof Methods];

// ---------------------------------------------------------------------------
// Event names (server → client notifications)
// ---------------------------------------------------------------------------

export const Events = {
  WORKSPACE_ACTIVE_CHANGED: "workspace.activeChanged",
  VAULT_MODIFIED: "vault.modified",
  VAULT_CREATED: "vault.created",
  VAULT_DELETED: "vault.deleted",
  VAULT_RENAMED: "vault.renamed",
} as const;

export type EventName = (typeof Events)[keyof typeof Events];

// ---------------------------------------------------------------------------
// Common types
// ---------------------------------------------------------------------------

export interface FileStat {
  ctime: number;
  mtime: number;
  size: number;
}

export interface FileEntry {
  path: string;
  name: string;
  isFolder: boolean;
  stat?: FileStat;
}

export interface SearchMatch {
  path: string;
  matches: Array<{
    line: number;
    text: string;
    offset: number;
    length: number;
  }>;
}

export interface TagCount {
  tag: string;
  count: number;
}

export interface LinkEntry {
  path: string;
  displayText?: string;
}

export interface GraphNode {
  path: string;
  name: string;
  /** Number of connections */
  degree: number;
}

export interface GraphEdge {
  source: string;
  target: string;
  /** e.g. "link", "embed" */
  type: string;
}

// ---------------------------------------------------------------------------
// vault.read
// ---------------------------------------------------------------------------

export interface VaultReadParams {
  path: string;
}

export interface VaultReadResult {
  content: string;
  properties: Record<string, unknown>;
  stat: FileStat;
}

// ---------------------------------------------------------------------------
// vault.write
// ---------------------------------------------------------------------------

export interface VaultWriteParams {
  path: string;
  content: string;
  /** If true, create parent folders as needed */
  createFolders?: boolean;
}

export interface VaultWriteResult {
  success: boolean;
  path: string;
  created: boolean;
}

// ---------------------------------------------------------------------------
// vault.append
// ---------------------------------------------------------------------------

export interface VaultAppendParams {
  path: string;
  content: string;
}

export interface VaultAppendResult {
  success: boolean;
}

// ---------------------------------------------------------------------------
// vault.modify
// ---------------------------------------------------------------------------

export interface VaultModifyParams {
  path: string;
  /** JavaScript function body as string: receives `content` arg, returns new content */
  transform: string;
}

export interface VaultModifyResult {
  success: boolean;
}

// ---------------------------------------------------------------------------
// vault.delete
// ---------------------------------------------------------------------------

export interface VaultDeleteParams {
  path: string;
  /** Move to system trash instead of permanent delete (default true) */
  trash?: boolean;
}

export interface VaultDeleteResult {
  success: boolean;
}

// ---------------------------------------------------------------------------
// vault.list
// ---------------------------------------------------------------------------

export interface VaultListParams {
  /** Folder path to list (default: vault root) */
  path?: string;
  /** Include files in subfolders recursively */
  recursive?: boolean;
  /** Filter by extension (e.g. ".md") */
  extension?: string;
}

export interface VaultListResult {
  files: FileEntry[];
}

// ---------------------------------------------------------------------------
// vault.search
// ---------------------------------------------------------------------------

export interface VaultSearchParams {
  query: string;
  /** Max results (default 20) */
  limit?: number;
  /** Restrict to folder path */
  path?: string;
}

export interface VaultSearchResult {
  results: SearchMatch[];
  total: number;
}

// ---------------------------------------------------------------------------
// vault.create
// ---------------------------------------------------------------------------

export interface VaultCreateParams {
  path: string;
  /** Template file path to use as starting content */
  template?: string;
  /** Frontmatter properties to set */
  properties?: Record<string, unknown>;
}

export interface VaultCreateResult {
  path: string;
  created: boolean;
}

// ---------------------------------------------------------------------------
// workspace.active
// ---------------------------------------------------------------------------

// No params needed
export type WorkspaceActiveParams = Record<string, never>;

export interface WorkspaceActiveResult {
  path: string | null;
  content: string | null;
  properties: Record<string, unknown> | null;
}

// ---------------------------------------------------------------------------
// workspace.open
// ---------------------------------------------------------------------------

export interface WorkspaceOpenParams {
  path: string;
  /** Open in a new pane/split */
  newPane?: boolean;
}

export interface WorkspaceOpenResult {
  success: boolean;
}

// ---------------------------------------------------------------------------
// workspace.recent
// ---------------------------------------------------------------------------

export interface WorkspaceRecentParams {
  /** Max number of recent files (default 10) */
  limit?: number;
}

export interface WorkspaceRecentResult {
  files: string[];
}

// ---------------------------------------------------------------------------
// metadata.tags
// ---------------------------------------------------------------------------

// No params needed
export type MetadataTagsParams = Record<string, never>;

export interface MetadataTagsResult {
  tags: TagCount[];
}

// ---------------------------------------------------------------------------
// metadata.backlinks
// ---------------------------------------------------------------------------

export interface MetadataBacklinksParams {
  path: string;
}

export interface MetadataBacklinksResult {
  links: LinkEntry[];
}

// ---------------------------------------------------------------------------
// metadata.forwardLinks
// ---------------------------------------------------------------------------

export interface MetadataForwardLinksParams {
  path: string;
}

export interface MetadataForwardLinksResult {
  links: LinkEntry[];
}

// ---------------------------------------------------------------------------
// metadata.properties
// ---------------------------------------------------------------------------

export interface MetadataPropertiesParams {
  path: string;
}

export interface MetadataPropertiesResult {
  properties: Record<string, unknown>;
}

// ---------------------------------------------------------------------------
// metadata.graph
// ---------------------------------------------------------------------------

export interface MetadataGraphParams {
  path: string;
  /** Number of hops from the starting note (default 1) */
  depth?: number;
}

export interface MetadataGraphResult {
  nodes: GraphNode[];
  edges: GraphEdge[];
}

// ---------------------------------------------------------------------------
// daily.today
// ---------------------------------------------------------------------------

// No params needed
export type DailyTodayParams = Record<string, never>;

export interface DailyTodayResult {
  path: string;
  content: string;
  isNew: boolean;
}

// ---------------------------------------------------------------------------
// daily.append
// ---------------------------------------------------------------------------

export interface DailyAppendParams {
  content: string;
  /** Optional heading to append under */
  heading?: string;
}

export interface DailyAppendResult {
  success: boolean;
  path: string;
}

// ---------------------------------------------------------------------------
// vault.move
// ---------------------------------------------------------------------------

export interface VaultMoveParams {
  path: string;
  newPath: string;
}

export interface VaultMoveResult {
  success: boolean;
  oldPath: string;
  newPath: string;
}

// ---------------------------------------------------------------------------
// vault.propertiesSet
// ---------------------------------------------------------------------------

export interface VaultPropertiesSetParams {
  path: string;
  /** Properties to set (merged with existing frontmatter) */
  properties: Record<string, unknown>;
}

export interface VaultPropertiesSetResult {
  success: boolean;
}

// ---------------------------------------------------------------------------
// metadata.unresolved
// ---------------------------------------------------------------------------

export interface MetadataUnresolvedParams {
  /** Restrict to folder path */
  path?: string;
}

export interface MetadataUnresolvedResult {
  links: Array<{
    /** The note containing the broken link */
    source: string;
    /** The unresolved link target */
    target: string;
  }>;
}

// ---------------------------------------------------------------------------
// metadata.orphans
// ---------------------------------------------------------------------------

export interface MetadataOrphansParams {
  /** Restrict to folder path */
  path?: string;
}

export interface MetadataOrphansResult {
  files: string[];
}

// ---------------------------------------------------------------------------
// metadata.tasks
// ---------------------------------------------------------------------------

export interface MetadataTasksParams {
  /** Restrict to a specific file path */
  path?: string;
  /** Filter: "all" (default), "open", "completed" */
  filter?: "all" | "open" | "completed";
}

export interface MetadataTasksResult {
  tasks: Array<{
    path: string;
    line: number;
    text: string;
    completed: boolean;
  }>;
}

// ---------------------------------------------------------------------------
// eval
// ---------------------------------------------------------------------------

export interface EvalParams {
  /** JavaScript code to execute in the Obsidian app context. Receives `app` as a variable. */
  code: string;
}

export interface EvalResult {
  result: unknown;
}

// ---------------------------------------------------------------------------
// workspace.commands
// ---------------------------------------------------------------------------

export interface WorkspaceCommandsParams {
  /** Optional search filter for command names/IDs */
  query?: string;
}

export interface WorkspaceCommandsResult {
  commands: Array<{
    id: string;
    name: string;
  }>;
}

// ---------------------------------------------------------------------------
// workspace.executeCommand
// ---------------------------------------------------------------------------

export interface WorkspaceExecuteCommandParams {
  /** Command ID to execute */
  id: string;
}

export interface WorkspaceExecuteCommandResult {
  success: boolean;
}

// ---------------------------------------------------------------------------
// vault.searchContext
// ---------------------------------------------------------------------------

export interface VaultSearchContextParams {
  query: string;
  /** Lines of context before and after each match (default 2) */
  context?: number;
  /** Max results (default 20) */
  limit?: number;
  /** Restrict to folder path */
  path?: string;
}

export interface VaultSearchContextResult {
  results: Array<{
    path: string;
    matches: Array<{
      line: number;
      text: string;
      before: string[];
      after: string[];
    }>;
  }>;
  total: number;
}

// ---------------------------------------------------------------------------
// vault.basesRead
// ---------------------------------------------------------------------------

export interface VaultBasesReadParams {
  /** Path to the .base file */
  path: string;
}

export interface VaultBasesReadResult {
  /** Raw YAML content */
  raw: string;
  /** Parsed YAML as object */
  parsed: unknown;
}

// ---------------------------------------------------------------------------
// vault.basesList
// ---------------------------------------------------------------------------

export interface VaultBasesListParams {
  /** Restrict to folder path */
  path?: string;
}

export interface VaultBasesListResult {
  bases: Array<{ path: string; name: string }>;
}

// ---------------------------------------------------------------------------
// Event notification params
// ---------------------------------------------------------------------------

export interface WorkspaceActiveChangedParams {
  path: string | null;
  previousPath: string | null;
}

export interface VaultModifiedEventParams {
  path: string;
}

export interface VaultCreatedEventParams {
  path: string;
}

export interface VaultDeletedEventParams {
  path: string;
}

export interface VaultRenamedEventParams {
  oldPath: string;
  newPath: string;
}

// ---------------------------------------------------------------------------
// Method → Params/Result type map (for type-safe dispatch)
// ---------------------------------------------------------------------------

export interface MethodMap {
  [Methods.VAULT_READ]: { params: VaultReadParams; result: VaultReadResult };
  [Methods.VAULT_WRITE]: { params: VaultWriteParams; result: VaultWriteResult };
  [Methods.VAULT_APPEND]: { params: VaultAppendParams; result: VaultAppendResult };
  [Methods.VAULT_MODIFY]: { params: VaultModifyParams; result: VaultModifyResult };
  [Methods.VAULT_DELETE]: { params: VaultDeleteParams; result: VaultDeleteResult };
  [Methods.VAULT_LIST]: { params: VaultListParams; result: VaultListResult };
  [Methods.VAULT_SEARCH]: { params: VaultSearchParams; result: VaultSearchResult };
  [Methods.VAULT_CREATE]: { params: VaultCreateParams; result: VaultCreateResult };
  [Methods.WORKSPACE_ACTIVE]: { params: WorkspaceActiveParams; result: WorkspaceActiveResult };
  [Methods.WORKSPACE_OPEN]: { params: WorkspaceOpenParams; result: WorkspaceOpenResult };
  [Methods.WORKSPACE_RECENT]: { params: WorkspaceRecentParams; result: WorkspaceRecentResult };
  [Methods.METADATA_TAGS]: { params: MetadataTagsParams; result: MetadataTagsResult };
  [Methods.METADATA_BACKLINKS]: { params: MetadataBacklinksParams; result: MetadataBacklinksResult };
  [Methods.METADATA_FORWARD_LINKS]: { params: MetadataForwardLinksParams; result: MetadataForwardLinksResult };
  [Methods.METADATA_PROPERTIES]: { params: MetadataPropertiesParams; result: MetadataPropertiesResult };
  [Methods.METADATA_GRAPH]: { params: MetadataGraphParams; result: MetadataGraphResult };
  [Methods.VAULT_MOVE]: { params: VaultMoveParams; result: VaultMoveResult };
  [Methods.VAULT_PROPERTIES_SET]: { params: VaultPropertiesSetParams; result: VaultPropertiesSetResult };
  [Methods.METADATA_UNRESOLVED]: { params: MetadataUnresolvedParams; result: MetadataUnresolvedResult };
  [Methods.METADATA_ORPHANS]: { params: MetadataOrphansParams; result: MetadataOrphansResult };
  [Methods.METADATA_TASKS]: { params: MetadataTasksParams; result: MetadataTasksResult };
  [Methods.DAILY_TODAY]: { params: DailyTodayParams; result: DailyTodayResult };
  [Methods.DAILY_APPEND]: { params: DailyAppendParams; result: DailyAppendResult };
  [Methods.EVAL]: { params: EvalParams; result: EvalResult };
  [Methods.WORKSPACE_COMMANDS]: { params: WorkspaceCommandsParams; result: WorkspaceCommandsResult };
  [Methods.WORKSPACE_EXECUTE_COMMAND]: { params: WorkspaceExecuteCommandParams; result: WorkspaceExecuteCommandResult };
  [Methods.VAULT_SEARCH_CONTEXT]: { params: VaultSearchContextParams; result: VaultSearchContextResult };
  [Methods.VAULT_BASES_READ]: { params: VaultBasesReadParams; result: VaultBasesReadResult };
  [Methods.VAULT_BASES_LIST]: { params: VaultBasesListParams; result: VaultBasesListResult };
}

// ---------------------------------------------------------------------------
// Event → Params type map
// ---------------------------------------------------------------------------

export interface EventMap {
  [Events.WORKSPACE_ACTIVE_CHANGED]: WorkspaceActiveChangedParams;
  [Events.VAULT_MODIFIED]: VaultModifiedEventParams;
  [Events.VAULT_CREATED]: VaultCreatedEventParams;
  [Events.VAULT_DELETED]: VaultDeletedEventParams;
  [Events.VAULT_RENAMED]: VaultRenamedEventParams;
}
