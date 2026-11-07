import { lazy, Suspense } from 'react'
import { useCompileStore } from './compileStore'

/** Fetched when first opened, as the shell's other windows (`Dialogs.tsx`). */
const CompileWindow = lazy(async () => ({
  default: (await import('./CompileWindow')).CompileWindow,
}))
const ModelSettingsWindow = lazy(async () => ({
  default: (await import('./ModelSettingsWindow')).ModelSettingsWindow,
}))

/**
 * The Compilation window and a model's compile settings window, mounted once by the shell; each
 * drawn only while open, the model's over the Compilation window it is opened from. The project's
 * default options live in Project Settings › Compiler.
 */
export function CompileDialogs() {
  const windowOpen = useCompileStore(state => state.windowOpen)
  const inspecting = useCompileStore(state => state.inspecting)
  return (
    <Suspense fallback={null}>
      {windowOpen && <CompileWindow />}
      {inspecting && <ModelSettingsWindow key={inspecting} model={inspecting} />}
    </Suspense>
  )
}
