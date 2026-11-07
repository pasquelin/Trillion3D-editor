import { useEffect } from 'react'
import { generation } from '@/services/generation'
import { useLatest } from './useLatest'

/**
 * Runs `purge` whenever the key in force changes — AI Desktop Studio's `useAccountChange`: a cache
 * of answers added later subscribes here rather than being added to a list somewhere else. The
 * keys being read at start is no change: every read of the service waits for them.
 */
export function useAccountChange(purge: () => void): void {
  // Read at event time and never subscribed to: a caller passing a fresh closure would otherwise
  // re-subscribe on every render.
  const latest = useLatest(purge)

  useEffect(() => generation.accounts.onActiveChange(() => latest.current()), [latest])
}
