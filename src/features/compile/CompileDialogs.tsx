import { lazy, Suspense } from 'react'
import { useCompileStore } from './compileStore'
import { usePreparing } from './prepareModels'

/** Fetched when first opened, as the shell's other windows (`Dialogs.tsx`). */
const CompileWindow = lazy(async () => ({
  default: (await import('./CompileWindow')).CompileWindow,
}))
const PrepareWindow = lazy(async () => ({
  default: (await import('./PrepareWindow')).PrepareWindow,
}))

/**
 * The Compilation window and the Preparing window, mounted once by the shell; each drawn only
 * while open. A model's own settings are in its tab; the project's in Réglages › Compiler.
 */
export function CompileDialogs() {
  const windowOpen = useCompileStore(state => state.windowOpen)
  const preparing = usePreparing(state => (state.batch?.shown ? state.batch : null))
  return (
    <Suspense fallback={null}>
      {windowOpen && <CompileWindow />}
      {preparing && <PrepareWindow batch={preparing} />}
    </Suspense>
  )
}
