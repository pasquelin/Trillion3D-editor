import { useEffect, useState } from 'react'
import { useShallow } from 'zustand/react/shallow'
import {
  ancestorsOf,
  hlodForm,
  layerName,
  layersOf,
  streamingOff,
  type Options,
} from '@/features/compile/hlodModel'
import { newestCompileOf, useCompileStore } from '@/features/compile/compileStore'
import { COMPILE_FILE, effectiveOptions, readModelSettings } from '@/features/compile/modelSettings'
import { compiledManifestPath, modelFolderOfManifest } from '@/model/compiledModel'
import type { Level } from '@/model/level'
import { useLevelStore } from '@/stores/level'
import { onFileChange, useProjectStore } from '@/stores/project'
import { isAtOrUnder } from '@shared/domain/folder'
import { joinPath } from '@/vfs/types'

/**
 * How many HLOD levels a compile with `options` builds: its layers' longest chain, the first
 * layer level 0. None without HLOD, nor with streaming off: nothing then stands in.
 */
export function builtLevels(options: Options): number {
  if (hlodForm(options) === 'none' || streamingOff(options)) return 0
  const layers = layersOf(options)
  return Math.max(0, ...layers.map(layer => 1 + ancestorsOf(layers, layerName(layer)).length))
}

/** The folders of the compiled models the scene places, each once. */
const modelFolders = (level: Level | null): string[] =>
  [
    ...new Set(
      (level?.actors ?? []).flatMap(actor =>
        actor.kind === 'model' && actor.source ? [modelFolderOfManifest(actor.source)] : [],
      ),
    ),
  ].sort()

/**
 * The options the model `folder` was built with: its last compile here, one-off options included
 * (`compile.model`'s, which its settings never keep), else what its settings ask.
 */
async function builtOptions(folder: string): Promise<Options> {
  const built = newestCompileOf(
    useCompileStore.getState().jobs,
    job => job.target === folder && job.state === 'done',
  )
  return built ? built.options : effectiveOptions(await readModelSettings(folder))
}

/**
 * The most HLOD levels a model of the open scene was built with (`builtOptions`), read again as a
 * model's settings change or a compile of it lands: what a stage's eye can show. The scene's own
 * actors have no stand-ins until the engine bakes a scene.
 */
export function useBuiltLevels(): number {
  const folders = useLevelStore(useShallow(state => modelFolders(state.level)))
  const fs = useProjectStore(state => state.fs)
  // The project's defaults stand under every model's own options.
  const defaults = useProjectStore(state => state.project?.compiler)
  const [levels, setLevels] = useState<ReadonlyMap<string, number>>(new Map())

  useEffect(() => {
    if (!fs) return
    let live = true
    const read = (folder: string) =>
      void builtOptions(folder)
        .then(builtLevels)
        // A settings file that does not read is a model that builds nothing known.
        .catch(() => 0)
        .then(count => {
          if (live) setLevels(held => new Map(held).set(folder, count))
        })
    for (const folder of folders) read(folder)
    // Its settings changed, or a compile of it landed: its manifest written — in another tab
    // too —, or its job here done, which comes just after.
    const stopFiles = onFileChange(change => {
      for (const folder of folders)
        if (
          isAtOrUnder(joinPath(folder, COMPILE_FILE), change.path) ||
          isAtOrUnder(compiledManifestPath(folder), change.path)
        )
          read(folder)
    })
    const stopJobs = useCompileStore.subscribe((state, previous) => {
      if (state.jobs === previous.jobs) return
      for (const job of state.jobs) {
        if (job.state !== 'done' || !folders.includes(job.target)) continue
        if (previous.jobs.find(one => one.id === job.id)?.state !== 'done') read(job.target)
      }
    })
    return () => {
      live = false
      stopFiles()
      stopJobs()
    }
  }, [folders, fs, defaults])

  return Math.max(0, ...folders.map(folder => levels.get(folder) ?? 0))
}
