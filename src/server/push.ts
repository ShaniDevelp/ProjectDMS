import "server-only";
import { and, eq, gt, inArray, isNotNull } from "drizzle-orm";
import { authDb } from "@/db";
import { sessions } from "@/db/schema";

const EXPO_PUSH_URL = "https://exp.host/--/api/v2/push/send";
const isExpoToken = (t: string) => /^Expo(nent)?PushToken\[[^\]]+\]$/.test(t);

/** Remember the phone's push token on this session (cleared with the session at sign-out). */
export async function savePushToken(sessionId: number, token: string | null) {
  if (token !== null && !isExpoToken(token)) throw new Error("Not an Expo push token");
  await authDb.update(sessions).set({ pushToken: token }).where(eq(sessions.id, sessionId));
}

type PushMsg = { title: string; body?: string | null; href?: string | null };

/**
 * Send a phone notification to every device the user is signed in on with the app. Never throws: a push must
 * not fail the real action. Tokens Expo reports as gone are forgotten.
 */
export async function pushToUser(userId: number, msg: PushMsg) {
  try {
    const rows = await authDb
      .select({ token: sessions.pushToken })
      .from(sessions)
      .where(and(eq(sessions.userId, userId), isNotNull(sessions.pushToken), gt(sessions.expiresAt, new Date())));
    await sendPush(rows.map((r) => r.token!), msg);
  } catch (err) {
    console.error("push failed", err);
  }
}

/** Notify every signed-in phone, across all businesses (e.g. a new app version). Returns how many phones. */
export async function pushToAllApps(msg: PushMsg) {
  const rows = await authDb
    .select({ token: sessions.pushToken })
    .from(sessions)
    .where(and(isNotNull(sessions.pushToken), gt(sessions.expiresAt, new Date())));
  return sendPush(rows.map((r) => r.token!), msg);
}

/** Expo accepts at most 100 messages per request. */
async function sendPush(all: string[], msg: PushMsg) {
  const tokens = [...new Set(all.filter(isExpoToken))];
  for (let i = 0; i < tokens.length; i += 100) {
    const chunk = tokens.slice(i, i + 100);
    const res = await fetch(EXPO_PUSH_URL, {
      method: "POST",
      headers: { "content-type": "application/json", accept: "application/json" },
      body: JSON.stringify(chunk.map((to) => ({ to, title: msg.title, body: msg.body ?? undefined, data: { href: msg.href ?? null }, sound: "default" }))),
      signal: AbortSignal.timeout(5000),
    });
    const out = (await res.json().catch(() => null)) as { data?: { status: string; details?: { error?: string } }[] } | null;
    const gone = (out?.data ?? []).flatMap((t, j) => (t.status === "error" && t.details?.error === "DeviceNotRegistered" ? [chunk[j]] : []));
    if (gone.length) await authDb.update(sessions).set({ pushToken: null }).where(inArray(sessions.pushToken, gone));
  }
  return tokens.length;
}
