import { useCallback, useEffect, useState } from "react"
import { api } from "./api"

/** Fetch `path` (re-fetching when it changes). Returns data, loading, error and reload(). */
export function useApi<T>(path: string | null) {
  const [data, setData] = useState<T | null>(null)
  const [loading, setLoading] = useState(Boolean(path))
  const [error, setError] = useState("")
  const [version, setVersion] = useState(0)

  useEffect(() => {
    if (!path) return
    let cancelled = false
    setLoading(true)
    setError("")
    api<T>(path)
      .then((result) => !cancelled && setData(result))
      .catch((err: Error) => !cancelled && setError(err.message))
      .finally(() => !cancelled && setLoading(false))
    return () => {
      cancelled = true
    }
  }, [path, version])

  const reload = useCallback(() => setVersion((v) => v + 1), [])
  return { data, loading, error, reload }
}

export const PERIOD_OPTIONS = [
  { value: "semester", label: "This semester" },
  { value: "30d", label: "Past 30 days" },
  { value: "year", label: "Academic year" },
] as const
