import { AUTH_TOKEN_PATH } from "../constants";
import type { PiPluginSettings } from "../settings";

const fs = window.require("fs") as typeof import("fs");
const path = window.require("path") as typeof import("path");
const crypto = window.require("crypto") as typeof import("crypto");

// ---------------------------------------------------------------------------
// Token auth file written to ~/.pi/obsidian-bridge.json
// ---------------------------------------------------------------------------

interface BridgeAuthFile {
  port: number;
  token: string;
  vault: string;
}

/** Generate a cryptographically secure auth token. */
export function generateToken(): string {
  return crypto.randomBytes(32).toString("hex");
}

/** Write the auth file so the pi extension can discover and connect. */
export function writeAuthFile(settings: PiPluginSettings, vaultName: string): void {
  const data: BridgeAuthFile = {
    port: settings.port,
    token: settings.authToken,
    vault: vaultName,
  };
  const dir = path.dirname(AUTH_TOKEN_PATH);
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(AUTH_TOKEN_PATH, JSON.stringify(data, null, 2), "utf-8");
}

/** Remove the auth file on plugin unload. */
export function removeAuthFile(): void {
  try {
    fs.unlinkSync(AUTH_TOKEN_PATH);
  } catch { /* file may not exist */ }
}

/** Constant-time string comparison to prevent timing attacks. */
export function validateToken(provided: string, expected: string): boolean {
  if (typeof provided !== "string" || typeof expected !== "string") return false;
  if (provided.length !== expected.length) return false;
  return crypto.timingSafeEqual(Buffer.from(provided), Buffer.from(expected));
}
