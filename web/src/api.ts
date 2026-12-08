let refresh: Promise<Response> | undefined;
const queryCache = new Map<string, any>();
const MAX_CACHE_ENTRIES = 80;

export function readQueryCache<T = any>(key: string | null): T | undefined {
  return key ? (queryCache.get(key) as T | undefined) : undefined;
}

export function writeQueryCache(key: string | null, value: any): void {
  if (!key) return;
  if (queryCache.has(key)) queryCache.delete(key);
  queryCache.set(key, value);
  if (queryCache.size > MAX_CACHE_ENTRIES) {
    const oldest = queryCache.keys().next().value;
    if (oldest !== undefined) queryCache.delete(oldest);
  }
}

export function clearQueryCache(): void {
  queryCache.clear();
}

export class ApiError extends Error {
  constructor(
    public code: string,
    public status: number,
  ) {
    super(code);
  }
}
const csrf = () =>
  document.cookie
    .split(";")
    .map((x) => x.trim())
    .find((x) => x.startsWith("gs_csrf="))
    ?.slice(8) ?? "";
export async function api<T = any>(
  path: string,
  method = "GET",
  data?: unknown,
  headers: Record<string, string> = {},
): Promise<T> {
  if (
    ["/auth/logout", "/auth/login", "/auth/register", "/auth/2fa/verify"].includes(
      path,
    )
  ) {
    clearQueryCache();
  }
  const run = () =>
    fetch("/api/v1" + path, {
      method,
      credentials: "same-origin",
      headers: {
        ...(data && !(data instanceof FormData)
          ? { "Content-Type": "application/json" }
          : {}),
        "X-CSRF-Token": csrf(),
        ...headers,
      },
      ...(data
        ? { body: data instanceof FormData ? data : JSON.stringify(data) }
        : {}),
    });
  let response = await run();
  if (
    response.status === 401 &&
    !["/auth/login", "/auth/refresh", "/auth/2fa/verify"].includes(path)
  ) {
    refresh ??= fetch("/api/v1/auth/refresh", {
      method: "POST",
      credentials: "same-origin",
      headers: { "X-CSRF-Token": csrf() },
    }).finally(() => {
      refresh = undefined;
    });
    if ((await refresh).ok) response = await run();
  }
  if (response.status === 401) clearQueryCache();
  const body = await response.json().catch(() => ({}));
  if (!response.ok)
    throw new ApiError(body.error?.code ?? "INTERNAL_ERROR", response.status);
  return body.data;
}
