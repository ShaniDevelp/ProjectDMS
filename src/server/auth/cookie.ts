import "server-only";
import { cookies } from "next/headers";
import { createSession, destroySession, SESSION_COOKIE } from "./session";

/** Create a session for `userId` and send its cookie. Always a fresh token (no session fixation). */
export async function startSession(userId: number, userAgent?: string | null) {
  const { token, expiresAt } = await createSession(userId, userAgent);
  (await cookies()).set(SESSION_COOKIE, token, {
    httpOnly: true,
    sameSite: "lax",
    secure: process.env.NODE_ENV === "production",
    path: "/",
    expires: expiresAt,
  });
}

export async function endSession() {
  const jar = await cookies();
  const token = jar.get(SESSION_COOKIE)?.value;
  if (token) await destroySession(token);
  jar.delete(SESSION_COOKIE);
}
