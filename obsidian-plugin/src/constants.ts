import { join } from "path";
import { homedir } from "os";

/** Default WebSocket port — Euler's number (e ≈ 2.7182) */
export const DEFAULT_PORT = 27182;

/** Obsidian ItemView type identifier */
export const VIEW_TYPE_CHAT = "pi-chat";

/** Where the plugin writes the auth token for the pi extension to read */
export const AUTH_TOKEN_PATH = join(homedir(), ".pi", "obsidian-bridge.json");

/** Keepalive ping interval (ms) */
export const WS_PING_INTERVAL = 30_000;

/** Auth timeout — client must authenticate within this window (ms) */
export const AUTH_TIMEOUT = 5_000;

/** Max write operations per second (rate limiting) */
export const WRITE_RATE_LIMIT = 10;
