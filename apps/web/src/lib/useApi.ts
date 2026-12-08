import { useCallback, useEffect, useRef, useState } from 'react'
import { ApiError } from './api'

export type Resource<T> =
  | { state: 'loading'; data: undefined; error: undefined }
  | { state: 'ready'; data: T; error: undefined }
  | { state: 'error'; data: undefined; error: ApiError }

/**
 * Loads one API resource. Each run gets its own AbortController; a newer request (or unmount)
 * cancels the older one, and a stale response can never overwrite a newer result.
 */
export function useApi<T>(load: (signal: AbortSignal) => Promise<T>, deps: readonly unknown[]): Resource<T> & { reload: () => void } {
  const [resource, setResource] = useState<Resource<T>>({ state: 'loading', data: undefined, error: undefined })
  const [tick, setTick] = useState(0)
  const generation = useRef(0)
  const loader = useRef(load)
  loader.current = load
  useEffect(() => {
    const controller = new AbortController()
    const mine = ++generation.current
    setResource({ state: 'loading', data: undefined, error: undefined })
    loader.current(controller.signal).then(
      data => { if (generation.current === mine) setResource({ state: 'ready', data, error: undefined }) },
      (error: unknown) => {
        if (generation.current !== mine || controller.signal.aborted) return
        setResource({ state: 'error', data: undefined, error: error instanceof ApiError ? error : new ApiError('invalid-response', 'Unexpected client error while reading the API.') })
      },
    )
    return () => controller.abort()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [...deps, tick])
  const reload = useCallback(() => setTick(t => t + 1), [])
  return { ...resource, reload }
}
