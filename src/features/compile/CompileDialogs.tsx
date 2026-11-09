import { lazy, Suspense } from 'react'
import { useCompileStore } from './compileStore'
import { usePreparing } from './prepareModels'

/** Fetched when first opened, as the shell's other windows (`Dialogs.tsx`). */
const CompileWindow = lazy(async () => ({
  default: (await import('./CompileWindow')).CompileWindow,
}))
const ModelSettingsWindow = lazy(async () => ({
  default: (await import('./ModelSettingsWindow')).ModelSettingsWindow,
}))
const PrepareWindow = lazy(async () => ({
  default: (await import('./PrepareWindow')).PrepareWindow,
}))

/**
 * The Compilation window, a model's compile settings window and the Preparing window, mounted once
 * by the shell; each drawn only while open, the model's over the Compilation window it is opened
 * from. The project's default options live in Project Settings › Compiler.
 */
export function CompileDialogs() {
  const windowOpen = useCompileStore(state => state.windowOpen)
  const inspecting = useCompileStore(state => state.inspecting)
  const preparing = usePreparing(state => (state.batch?.shown ? state.batch : null))
  return (
    <Suspense fallback={null}>
      {windowOpen && <CompileWindow />}
      {inspecting && <ModelSettingsWindow key={inspecting} model={inspecting} />}
      {preparing && <PrepareWindow batch={preparing} />}
    </Suspense>
  )
}
