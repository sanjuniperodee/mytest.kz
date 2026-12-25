import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from "react"
import { mutate as globalMutate } from "swr"
import { clearChatMediaCache } from "@/lib/social/media"
import { ApiError, api, onSessionExpired } from "./client"
import {
  Scope,
  clearTokens,
  getAccessToken,
  getRefreshToken,
  hydrateTokens,
  setTokens,
} from "./storage"
import type { AuthResponse, User } from "./types"

interface AuthContextValue {
  user: User | null
  isLoading: boolean
  isAuthenticated: boolean
  /** Signed in on this device, but the profile could not be loaded: offer a retry, not the login form. */
  isUnreachable: boolean
  scope: Scope
  signOut: () => void
  setSession: (data: AuthResponse) => Promise<void>
  /** Reloads the profile in place; the screen stays mounted. */
  refresh: () => Promise<User | null>
}

const PROFILE_TIMEOUT_MS = 20_000

const AuthContext = createContext<AuthContextValue | null>(null)

export function AuthProvider({
  children,
  scope = "user",
}: {
  children: ReactNode
  scope?: Scope
}) {
  const [user, setUser] = useState<User | null>(null)
  const [isLoading, setLoading] = useState(true)
  const [hasLoadFailed, setLoadFailed] = useState(false)

  const loadCurrentUser = useCallback(async (): Promise<User | null> => {
    if (!getAccessToken(scope)) {
      setUser(null)
      return null
    }
    try {
      const me = await api<User>("/users/me", { scope, timeoutMs: PROFILE_TIMEOUT_MS })
      if (!getAccessToken(scope)) return null // signed out while the profile was loading
      setLoadFailed(false)
      setUser(me)
      return me
    } catch (error) {
      // `api` has already tried to refresh the session, so a 401 here is the server's final word.
      if (error instanceof ApiError && error.status === 401) {
        await clearTokens(scope)
        setLoadFailed(false)
        setUser(null)
      } else {
        setLoadFailed(true)
      }
      return null
    }
  }, [scope])

  useEffect(() => {
    let cancelled = false

    async function bootstrapSession() {
      setLoading(true)
      try {
        await hydrateTokens(scope)
        if (!cancelled) await loadCurrentUser()
      } finally {
        if (!cancelled) setLoading(false)
      }
    }

    void bootstrapSession()

    return () => {
      cancelled = true
    }
  }, [loadCurrentUser, scope])

  // Any request can find out that the session is over, not only the profile one.
  useEffect(
    () =>
      onSessionExpired((expired) => {
        if (expired !== scope) return
        setLoadFailed(false)
        setUser(null)
      }),
    [scope],
  )

  const setSession = useCallback(
    async (data: AuthResponse) => {
      await setTokens(scope, data)
      setLoadFailed(false)
      setUser(data.user)
      setLoading(false)
    },
    [scope],
  )

  const signOut = useCallback(async () => {
    const refreshToken = getRefreshToken(scope)
    // Revoke the session server-side; signing out locally must not depend on it.
    if (refreshToken) {
      void api("/auth/logout", {
        method: "POST",
        auth: false,
        body: { refreshToken },
        scope,
      }).catch(() => {})
    }
    await clearTokens(scope)
    clearChatMediaCache()
    // Cached answers belong to the previous account.
    void globalMutate(() => true, undefined, { revalidate: false })
    setLoadFailed(false)
    setUser(null)
    setLoading(false)
  }, [scope])

  const refresh = useCallback(() => loadCurrentUser(), [loadCurrentUser])

  const value = useMemo<AuthContextValue>(
    () => ({
      user,
      isLoading,
      isAuthenticated: !!user,
      isUnreachable: !user && hasLoadFailed,
      scope,
      signOut,
      setSession,
      refresh,
    }),
    [user, isLoading, hasLoadFailed, scope, signOut, setSession, refresh],
  )

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>
}

export function useAuth() {
  const ctx = useContext(AuthContext)
  if (!ctx) throw new Error("useAuth must be used within AuthProvider")
  return ctx
}
