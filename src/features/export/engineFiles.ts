import { z } from 'zod'
import type { EngineModule } from '@/engine/engineSchema'
import { moduleOn, type ProjectModules } from '@/engine/projectModules'
import { requiredOf } from '@/features/modules/moduleSwitch'

// The engine's files a project's game carries: the engine's build, but the files only modules the
// project switched off ask. A module off never asks its files (the engine's rule), so the game
// starts and plays without them, and weighs less.

/**
 * The files of the engine's build only modules ask, each with every module that asks it
 * (`modules.json`, `scripts/build-engine.ts`); a file it does not list is one any world may ask.
 */
export const ModuleFiles = z.record(z.string(), z.array(z.string()))
export type ModuleFiles = z.infer<typeof ModuleFiles>

/**
 * `files`, the engine's, but each one `moduleFiles` lists for modules that are all off — switched
 * off in the project's `modules`, and required by no module it leaves on (`engine`, the engine's
 * table: a module runs while one that runs requires it) — and the source map of each. A project
 * that switches nothing off keeps every file.
 */
export function engineFilesOf(
  files: readonly string[],
  moduleFiles: ModuleFiles,
  modules: ProjectModules,
  engine: readonly Pick<EngineModule, 'name' | 'requires'>[],
): string[] {
  const running = engine.filter(({ name }) => moduleOn(modules, name))
  const required = new Set(running.flatMap(({ name }) => requiredOf(engine, name)))
  const off = (name: string) => !moduleOn(modules, name) && !required.has(name)
  const left = (file: string) => {
    const askedBy = moduleFiles[file.replace(/\.map$/, '')] ?? []
    return askedBy.length > 0 && askedBy.every(off)
  }
  return files.filter(file => !left(file))
}
