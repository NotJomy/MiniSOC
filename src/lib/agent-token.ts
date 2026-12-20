import { createHash, randomBytes } from "node:crypto";

export const TOKEN_PREFIX = "msoc_";
// 32 random bytes in base64url = 43 characters (256 bits of entropy).
const TOKEN_PATTERN = /^msoc_[A-Za-z0-9_-]{43}$/;
const BEARER_PATTERN = /^Bearer (msoc_[A-Za-z0-9_-]{43})$/;

/** Creates a new agent token. Show it once; only its hash is stored. */
export function generateToken(): string {
  return TOKEN_PREFIX + randomBytes(32).toString("base64url");
}

/** SHA-256 hex digest. Tokens are high-entropy random, so a fast hash is appropriate. */
export function hashToken(token: string): string {
  return createHash("sha256").update(token).digest("hex");
}

/** Short, non-secret label shown in listings (e.g. `msoc_AbCd`). */
export function tokenPrefix(token: string): string {
  return token.slice(0, TOKEN_PREFIX.length + 4);
}

export function isTokenFormat(value: string): boolean {
  return TOKEN_PATTERN.test(value);
}

/** Extracts a well-formed token from an Authorization header; null rejects before any DB call. */
export function parseBearer(header: string | null): string | null {
  const match = header ? BEARER_PATTERN.exec(header) : null;
  return match ? match[1] : null;
}
