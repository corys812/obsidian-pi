// Re-export shared protocol types for the pi extension.
// We duplicate key interfaces here to avoid path dependency on the shared/ dir
// when the extension is installed standalone at ~/.pi/agent/extensions/obsidian/

// ---------------------------------------------------------------------------
// JSON-RPC 2.0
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

// ---------------------------------------------------------------------------
// Auth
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

export interface BridgeAuthFile {
  port: number;
  token: string;
  vault: string;
}

// ---------------------------------------------------------------------------
// Method names (mirrored from shared/protocol.ts)
// ---------------------------------------------------------------------------

export const Methods = {
  VAULT_READ: "vault.read",
  VAULT_WRITE: "vault.write",
  VAULT_APPEND: "vault.append",
  VAULT_DELETE: "vault.delete",
  VAULT_LIST: "vault.list",
  VAULT_SEARCH: "vault.search",
  VAULT_CREATE: "vault.create",
  VAULT_MOVE: "vault.move",
  VAULT_PROPERTIES_SET: "vault.propertiesSet",
  WORKSPACE_ACTIVE: "workspace.active",
  WORKSPACE_OPEN: "workspace.open",
  WORKSPACE_RECENT: "workspace.recent",
  METADATA_TAGS: "metadata.tags",
  METADATA_BACKLINKS: "metadata.backlinks",
  METADATA_FORWARD_LINKS: "metadata.forwardLinks",
  METADATA_PROPERTIES: "metadata.properties",
  METADATA_GRAPH: "metadata.graph",
  METADATA_UNRESOLVED: "metadata.unresolved",
  METADATA_ORPHANS: "metadata.orphans",
  METADATA_TASKS: "metadata.tasks",
  DAILY_TODAY: "daily.today",
  DAILY_APPEND: "daily.append",
  EVAL: "eval",
  VAULT_SEARCH_CONTEXT: "vault.searchContext",
  WORKSPACE_COMMANDS: "workspace.commands",
  WORKSPACE_EXECUTE_COMMAND: "workspace.executeCommand",
  VAULT_BASES_READ: "vault.basesRead",
  VAULT_BASES_LIST: "vault.basesList",
} as const;

export const Events = {
  WORKSPACE_ACTIVE_CHANGED: "workspace.activeChanged",
  VAULT_MODIFIED: "vault.modified",
  VAULT_CREATED: "vault.created",
  VAULT_DELETED: "vault.deleted",
  VAULT_RENAMED: "vault.renamed",
} as const;
