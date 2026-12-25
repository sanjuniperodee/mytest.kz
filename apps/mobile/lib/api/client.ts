import { requireApiOrigin, getApiOrigin } from "@/lib/config"
import { getRequestLocale } from "./locale"
import { createSessionRefresher, type RefreshResult } from "./session-refresh"
import {
  Scope,
  clearTokens,
  getAccessToken,
  getRefreshToken,
  setTokens,
} from "./storage"

const API_PREFIX = "/api/v1"
/** Generous: when the answer to a refresh is lost, the old refresh token no longer works. */
const REFRESH_TIMEOUT_MS = 30_000

export class ApiError extends Error {
  status: number
  body: unknown
  constructor(status: number, message: string, body: unknown) {
    super(message)
    this.status = status
    this.body = body
  }
}

interface ApiOptions {
  method?: "GET" | "POST" | "PATCH" | "PUT" | "DELETE"
  body?: unknown
  query?: Record<string, string | number | boolean | undefined | null>
  headers?: Record<string, string>
  scope?: Scope
  auth?: boolean
  formData?: FormData
  /** Gives up like a lost connection. Without it a hung request can wait for minutes. */
  timeoutMs?: number
}

function buildUrl(path: string, query?: ApiOptions["query"]) {
  const origin = requireApiOrigin()
  const basePath = API_PREFIX + (path.startsWith("/") ? path : `/${path}`)
  const url = new URL(basePath, `${origin}/`)
  if (query) {
    for (const [k, v] of Object.entries(query)) {
      if (v === undefined || v === null || v === "") continue
      url.searchParams.set(k, String(v))
    }
  }
  return url.toString()
}

async function fetchWithTimeout(url: string, init: RequestInit, timeoutMs?: number): Promise<Response> {
  if (!timeoutMs) return fetch(url, init)
  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), timeoutMs)
  try {
    return await fetch(url, { ...init, signal: controller.signal })
  } finally {
    clearTimeout(timer)
  }
}

async function exchangeRefreshToken(refreshToken: string): Promise<unknown> {
  const res = await fetchWithTimeout(
    buildUrl("/auth/refresh"),
    {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ refreshToken }),
    },
    REFRESH_TIMEOUT_MS,
  )
  if (!res.ok) throw new ApiError(res.status, res.statusText || "Session refresh failed", null)
  return res.json()
}

const createScopeRefresher = (scope: Scope) =>
  createSessionRefresher({
    getRefreshToken: () => getRefreshToken(scope),
    saveTokens: (tokens) => setTokens(scope, tokens),
    clearTokens: () => clearTokens(scope),
    exchange: exchangeRefreshToken,
  })

const refreshers: Record<Scope, () => Promise<RefreshResult>> = {
  user: createScopeRefresher("user"),
  admin: createScopeRefresher("admin"),
}

type ExpiryListener = (scope: Scope) => void
const expiryListeners = new Set<ExpiryListener>()

/** Called when the server has refused to prolong a session. Returns the unsubscribe function. */
export function onSessionExpired(listener: ExpiryListener): () => void {
  expiryListeners.add(listener)
  return () => void expiryListeners.delete(listener)
}

/** Exchanges the stored refresh token for a new access token. Only a refusal by the server signs out. */
export async function refreshSession(scope: Scope): Promise<RefreshResult> {
  const result = await refreshers[scope]()
  if (result.status === "expired") for (const listener of expiryListeners) listener(scope)
  return result
}

export async function api<T = unknown>(path: string, opts: ApiOptions = {}): Promise<T> {
  const scope: Scope = opts.scope ?? "user"
  const url = buildUrl(path, opts.query)
  const useAuth = opts.auth ?? Boolean(getAccessToken(scope))

  const doFetch = async (): Promise<Response> => {
    const headers: Record<string, string> = {
      "Accept-Language": getRequestLocale(),
      ...(opts.headers || {}),
    }
    let body: BodyInit | undefined
    if (opts.formData) {
      body = opts.formData
    } else if (opts.body !== undefined) {
      headers["Content-Type"] = headers["Content-Type"] || "application/json"
      body = JSON.stringify(opts.body)
    }
    if (useAuth) {
      const token = getAccessToken(scope)
      if (token) headers.Authorization = `Bearer ${token}`
    }
    return fetchWithTimeout(url, { method: opts.method || "GET", headers, body }, opts.timeoutMs)
  }

  let res = await doFetch()

  if (res.status === 401 && useAuth) {
    const refreshed = await refreshSession(scope)
    // Not a 401 for the caller: nobody has said yet that the student is signed out.
    if (refreshed.status === "unavailable") throw refreshed.error
    if (refreshed.status === "refreshed") res = await doFetch()
  }

  const contentType = res.headers.get("content-type") || ""
  const isJson = contentType.includes("application/json")
  const payload = isJson ? await res.json().catch(() => null) : await res.text().catch(() => null)

  if (!res.ok) {
    const message =
      (isJson && payload && typeof payload === "object" && "message" in payload
        ? String((payload as { message: unknown }).message)
        : null) || res.statusText || "Request failed"
    throw new ApiError(res.status, message, payload)
  }

  return payload as T
}

export function resolveMediaUrl(path: string | null | undefined): string {
  if (!path) return ""
  if (/^https?:\/\//i.test(path)) return path
  const origin = getApiOrigin()
  if (!origin) return path
  if (path.startsWith("/uploads")) {
    return `${origin}/api/media${path}`
  }
  return path.startsWith("/") ? `${origin}${path}` : `${origin}/${path}`
}
