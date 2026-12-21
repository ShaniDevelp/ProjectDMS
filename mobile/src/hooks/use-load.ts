import { useFocusEffect } from "expo-router";
import { useCallback, useRef, useState } from "react";
import { api } from "@/lib/api";

/** GET `path` when the screen comes into view (and on pull-to-refresh). Keeps the last data while refreshing. */
export function useLoad<T>(path: string) {
  const [data, setData] = useState<T | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [refreshing, setRefreshing] = useState(false);
  const seq = useRef(0);

  const load = useCallback(
    async (pull = false) => {
      const n = ++seq.current;
      if (pull) setRefreshing(true);
      try {
        const d = await api<T>(path);
        if (n === seq.current) {
          setData(d);
          setError(null);
        }
      } catch (e) {
        if (n === seq.current) setError(e instanceof Error ? e.message : "Could not load");
      } finally {
        if (n === seq.current) setRefreshing(false);
      }
    },
    [path],
  );

  useFocusEffect(
    useCallback(() => {
      void load();
    }, [load]),
  );

  return { data, error, refreshing, reload: () => load(true) };
}
