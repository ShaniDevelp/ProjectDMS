import { createHash, randomBytes } from "node:crypto";

/** Opaque random token for cookies and one-time links. Only `hash` is ever stored. */
export function newToken(): { token: string; hash: string } {
  const token = randomBytes(32).toString("base64url");
  return { token, hash: hashToken(token) };
}

export const hashToken = (token: string): string => createHash("sha256").update(token).digest("hex");
