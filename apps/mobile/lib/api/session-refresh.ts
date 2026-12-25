export interface AuthTokens {
  accessToken: string
  refreshToken: string
}

export type RefreshResult =
  | { status: "refreshed" }
  /** The server refused the refresh token: only signing in again helps. */
  | { status: "expired" }
  /** No usable answer. The session may well be alive, so the tokens stay. */
  | { status: "unavailable"; error: unknown }

interface RefresherOptions {
  getRefreshToken: () => string | null
  saveTokens: (tokens: AuthTokens) => Promise<void>
  clearTokens: () => Promise<void>
  /** Resolves with the response body; rejects with an error that has the HTTP `status`, if there was one. */
  exchange: (refreshToken: string) => Promise<unknown>
}

const isAuthTokens = (body: unknown): body is AuthTokens => {
  const tokens = body as Partial<AuthTokens> | null
  return typeof tokens?.accessToken === "string" && typeof tokens.refreshToken === "string"
}

const isRefusal = (error: unknown) => {
  const status = (error as { status?: unknown } | null)?.status
  return status === 401 || status === 403
}

/** Parallel callers share one exchange: the server revokes the session when a refresh token is used twice. */
export function createSessionRefresher(options: RefresherOptions): () => Promise<RefreshResult> {
  let running: Promise<RefreshResult> | null = null

  const run = async (): Promise<RefreshResult> => {
    const { getRefreshToken, saveTokens, clearTokens, exchange } = options
    const used = getRefreshToken()
    if (!used) {
      await clearTokens()
      return { status: "expired" }
    }
    const outcome = await exchange(used).then(
      (body) => ({ body, error: null }),
      (error: unknown) => ({ body: null, error }),
    )

    // The student signed out or in while the answer was on its way: it belongs to the old session.
    const current = getRefreshToken()
    if (current !== used) return { status: current ? "refreshed" : "expired" }

    if (isAuthTokens(outcome.body)) {
      await saveTokens(outcome.body)
      return { status: "refreshed" }
    }
    if (isRefusal(outcome.error)) {
      await clearTokens()
      return { status: "expired" }
    }
    return { status: "unavailable", error: outcome.error ?? new Error("Unexpected answer to a session refresh") }
  }

  return () => {
    running ??= run().finally(() => {
      running = null
    })
    return running
  }
}
