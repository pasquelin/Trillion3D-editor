import { useEffect, useSyncExternalStore } from 'react'
import {
  engineSchema,
  loadEngineSchema,
  onEngineSchema,
  type EngineSchema,
} from '@/engine/engineSchema'

/**
 * The engine's settings surface for a panel: at once when `main.tsx` has loaded it (the usual
 * case, so sections never pop in), else once it arrives — and again once a form has asked for
 * the fields' sentences (`wantEngineDescriptions`).
 */
export function useEngineSchema(): EngineSchema | null {
  const schema = useSyncExternalStore(onEngineSchema, engineSchema)
  useEffect(() => {
    if (schema) return
    loadEngineSchema().catch((error: unknown) =>
      console.warn('[trillion3d-editor] the engine schema could not be loaded', error),
    )
  }, [schema])
  return schema
}
