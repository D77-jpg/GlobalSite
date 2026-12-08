import { useEffect, useState } from "react";
import { api, readQueryCache, writeQueryCache } from "./api";

// Stale-while-revalidate per path: instant smooth navigation without cross-query leaks.
export function useCatalogueQuery(path: string | null, pollMs = 0) {
  const [result, setResult] = useState<
    { path: string; value: any } | undefined
  >(() => {
    const cached = readQueryCache(path);
    return path && cached !== undefined ? { path, value: cached } : undefined;
  });
  const [failure, setFailure] = useState<{ path: string; error: unknown }>();
  const [version, setVersion] = useState(0);
  useEffect(() => {
    if (!path) return;
    let live = true;
    let timer: ReturnType<typeof setTimeout>;
    const cached = readQueryCache(path);
    if (cached !== undefined) setResult({ path, value: cached });
    const load = async () => {
      try {
        const value = await api(path);
        if (live) {
          writeQueryCache(path, value);
          setResult({ path, value });
          setFailure(undefined);
        }
      } catch (error) {
        if (live) setFailure({ path, error });
      } finally {
        if (live && pollMs) timer = setTimeout(load, pollMs);
      }
    };
    void load();
    return () => {
      live = false;
      clearTimeout(timer);
    };
  }, [path, pollMs, version]);
  return {
    data: result?.path === path ? result?.value : readQueryCache(path),
    error: failure?.path === path ? failure?.error : undefined,
    reload: () => setVersion((version) => version + 1),
    replace: (value: any) => {
      if (path) {
        writeQueryCache(path, value);
        setResult({ path, value });
      }
    },
  };
}
