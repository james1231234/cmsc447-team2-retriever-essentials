import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from "react"
import {
  UNAUTHORIZED_EVENT,
  api,
  getToken,
  setToken,
  type AuthResponse,
  type Permission,
  type User,
  type UserRole,
} from "../lib/api"

export type { User, UserRole }

interface AuthContextValue {
  user: User | null
  /** True while we check a saved token on page load. */
  checking: boolean
  login: (email: string, password: string, remember: boolean) => Promise<void>
  loginWithMyUmbc: (email: string, remember: boolean) => Promise<void>
  createAccount: (
    account: { name: string; email: string; password: string; role: UserRole },
    remember: boolean,
  ) => Promise<void>
  logout: () => Promise<void>
  refreshUser: () => Promise<void>
  setUser: (user: User) => void
  can: (permission: Permission) => boolean
}

const AuthContext = createContext<AuthContextValue | null>(null)

export function AuthProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<User | null>(null)
  const [checking, setChecking] = useState(() => Boolean(getToken()))

  const refreshUser = useCallback(async () => {
    const { user } = await api<{ user: User }>("/api/auth/me")
    setUser(user)
  }, [])

  // Restore a saved session on load.
  useEffect(() => {
    if (!getToken()) return
    refreshUser()
      .catch(() => setToken(null))
      .finally(() => setChecking(false))
  }, [refreshUser])

  // Any 401 from the API (expired/revoked session) signs the user out.
  useEffect(() => {
    const onUnauthorized = () => {
      setToken(null)
      setUser(null)
    }
    window.addEventListener(UNAUTHORIZED_EVENT, onUnauthorized)
    return () => window.removeEventListener(UNAUTHORIZED_EVENT, onUnauthorized)
  }, [])

  const value = useMemo<AuthContextValue>(() => {
    const start = (res: AuthResponse, remember: boolean) => {
      setToken(res.token, remember)
      setUser(res.user)
    }
    return {
      user,
      checking,
      login: async (email, password, remember) => {
        start(await api<AuthResponse>("/api/auth/login", { body: { email, password, remember } }), remember)
      },
      loginWithMyUmbc: async (email, remember) => {
        start(await api<AuthResponse>("/api/auth/myumbc", { body: { email, remember } }), remember)
      },
      createAccount: async (account, remember) => {
        start(await api<AuthResponse>("/api/auth/register", { body: { ...account, remember } }), remember)
      },
      logout: async () => {
        try {
          await api("/api/auth/logout", { method: "POST" })
        } catch {
          // already signed out on the server
        }
        setToken(null)
        setUser(null)
      },
      refreshUser,
      setUser,
      can: (permission) => Boolean(user?.permissions.includes(permission)),
    }
  }, [user, checking, refreshUser])

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>
}

export function useAuth() {
  const context = useContext(AuthContext)
  if (!context) throw new Error("useAuth must be used inside AuthProvider")
  return context
}
