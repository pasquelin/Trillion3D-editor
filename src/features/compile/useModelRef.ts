import { useState } from 'react'
import { useFilesSettled } from '@/hooks/useFilesSettled'
import { isCompiledManifest } from '@/model/compiledModel'
import { isModelSource } from '@/model/project'
import type { FileChange } from '@/stores/project'
import { basename } from '@/vfs/types'
import { COMPILE_FILE } from './modelSettings'
import { resolveModel, type ModelRef } from './modelTarget'

/** The changes that may change what a model is: its manifest, its settings, a source, a removal. */
const touchesModels = ({ path, kind }: FileChange): boolean =>
  kind === 'remove' ||
  isCompiledManifest(path) ||
  basename(path) === COMPILE_FILE ||
  isModelSource(path)

/** The model `path` names (`resolveModel`), followed as compiles and moves change it. */
export function useModelRef(path: string | null): ModelRef | null {
  const [found, setFound] = useState<{ path: string; ref: ModelRef | null } | null>(null)
  useFilesSettled(
    async (_fs, alive) => {
      if (path === null) return
      try {
        const ref = await resolveModel(path)
        if (alive()) setFound({ path, ref })
      } catch {
        // No model there any more: the window says so rather than showing the last one.
        if (alive()) setFound({ path, ref: null })
      }
    },
    [path],
    touchesModels,
  )
  return found?.path === path ? found.ref : null
}
