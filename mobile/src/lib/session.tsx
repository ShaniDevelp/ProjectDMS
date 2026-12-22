import * as SecureStore from "expo-secure-store";
import { createContext, use, useCallback, useEffect, useMemo, useState, type ReactNode } from "react";
import { api, ApiError, setToken, setUnauthorizedHandler } from "./api";
import { registerPush, unregisterPush } from "./push";
import type { Me, Role } from "./types";

const TOKEN_KEY = "bayyan.session";

type SignInResult = { ok: true } | { ok: false; error: string } | { ok: false; choose: Role[] };

type Session = {
  me: Me | null;
  isLoading: boolean;
  signIn: (email: string, password: string, role?: Role) => Promise<SignInResult>;
  signOut: () => Promise<void>;
  /** Move this session to the other app role; the screens change with it. */
  switchRole: (role: Role) => Promise<string | null>;
};

const SessionContext = createContext<Session | null>(null);

export function useSession() {
  const s = use(SessionContext);
  if (!s) throw new Error("useSession must be used inside <SessionProvider />");
  return s;
}

/** Keeps the signed-in user: the token lives in the phone's secure storage, and is checked with the server at start. */
export function SessionProvider({ children }: { children: ReactNode }) {
  const [me, setMe] = useState<Me | null>(null);
  const [isLoading, setLoading] = useState(true);

  const clear = useCallback(async () => {
    setToken(null);
    setMe(null);
    await SecureStore.deleteItemAsync(TOKEN_KEY).catch(() => undefined);
  }, []);

  useEffect(() => {
    setUnauthorizedHandler(() => void clear());
    (async () => {
      try {
        const saved = await SecureStore.getItemAsync(TOKEN_KEY);
        if (saved) {
          setToken(saved);
          const who = await api<Me>("/me");
          setMe(who);
          void registerPush();
        }
      } catch (e) {
        // Offline at start: keep the token and try again next launch; a rejected token is dropped.
        if (e instanceof ApiError && (e.status === 401 || e.status === 403)) await clear();
      } finally {
        setLoading(false);
      }
    })();
    return () => setUnauthorizedHandler(null);
  }, [clear]);

  const signIn = useCallback(async (email: string, password: string, role?: Role): Promise<SignInResult> => {
    try {
      const res = await api<{ token: string; role: Role } | { choose: Role[] }>("/login", { body: { email: email.trim(), password, role } });
      if ("choose" in res) return { ok: false, choose: res.choose };
      setToken(res.token);
      await SecureStore.setItemAsync(TOKEN_KEY, res.token);
      setMe(await api<Me>("/me"));
      void registerPush();
      return { ok: true };
    } catch (e) {
      await clear();
      return { ok: false, error: e instanceof Error ? e.message : "Could not sign in" };
    }
  }, [clear]);

  const signOut = useCallback(async () => {
    await unregisterPush();
    await api("/logout", { body: {} }).catch(() => undefined);
    await clear();
  }, [clear]);

  const switchRole = useCallback(async (role: Role): Promise<string | null> => {
    try {
      await api("/switch-role", { body: { role } });
      setMe(await api<Me>("/me"));
      return null;
    } catch (e) {
      return e instanceof Error ? e.message : "Could not switch";
    }
  }, []);

  const value = useMemo(() => ({ me, isLoading, signIn, signOut, switchRole }), [me, isLoading, signIn, signOut, switchRole]);
  return <SessionContext value={value}>{children}</SessionContext>;
}
