import { create } from 'zustand'
import { sceneWorldEntryOf } from '@/features/compile/sceneWorld'
import {
  BUILT_SETTINGS_FILE,
  BUILT_WORLD_FILE,
  sceneHlodFolder,
  worldActorsIn,
  type WorldActorEntry,
} from '@/features/compile/worldFile'
import { compiledManifestPath, modelFolderOfManifest } from '@/model/compiledModel'
import { actorsById } from '@/model/hierarchy'
import type { Level } from '@/model/level'
import { sourceModelName } from '@/model/project'
import { levelDocumentState, SCENE_DOCUMENT, useLevelStore } from '@/stores/level'
import {
  fileRevision,
  onFileChange,
  onProjectChange,
  projectFs,
  ProjectChanged,
} from '@/stores/project'
import { isAtOrUnder } from '@shared/domain/folder'
import { basename, joinPath, readText } from '@/vfs/types'

/**
 * The open scene's built HLOD (`level.buildHlod`): the world its build left beside it, which
 * actors it holds, and which of them changed since — moved, edited, gone —, which it still shows
 * as they were built. The edit view draws it in place of its actors while none changed.
 */

export type BuiltWorld = {
  scene: string
  /** The built world's manifest, and the revision it was read at: a new build loads again. */
  manifest: string
  revision: number
  /** The actors it holds, by id. */
  actors: string[]
  /** Those changed or gone since the build. */
  stale: string[]
  /** The scene's HLOD settings it was built with; null for a build made before they were kept. */
  settings: string | null
}

export const useBuiltWorld = create<{ built: BuiltWorld | null }>(() => ({ built: null }))

/** What a world entry says of an actor, its source by its model's name: equal, unchanged. */
const entryKey = (entry: Omit<WorldActorEntry, 'source'>, model: string): string =>
  JSON.stringify([model, entry.translation, entry.rotation, entry.scale, entry.settings ?? null])

/** The built entries' actors that changed since: their place, their rule or their model. */
export function staleActors(level: Level, built: readonly WorldActorEntry[]): string[] {
  const byId = actorsById(level)
  return built.flatMap(entry => {
    const actor = byId.get(entry.id)
    const now = actor && actor.kind === 'model' ? sceneWorldEntryOf(level, actor, byId) : null
    const same =
      now !== null &&
      actor?.kind === 'model' &&
      entryKey(now, basename(modelFolderOfManifest(actor.source))) ===
        entryKey(entry, sourceModelName(entry.source))
    return same ? [] : [entry.id]
  })
}

/** The scene, edited or waiting behind a model open as a scene: the one a built world is of. */
const sceneNow = () => levelDocumentState(SCENE_DOCUMENT)

/**
 * Follows the open scene's built world: read when the scene opens and when its build's folder
 * changes, its actors compared with the scene at each edit. A model edited meanwhile changes none.
 */
export function followBuiltWorld(): () => void {
  let held: {
    scene: string
    manifest: string
    revision: number
    entries: WorldActorEntry[]
    settings: string | null
  } | null = null
  let serial = 0
  const tell = (built: BuiltWorld | null) => {
    const now = useBuiltWorld.getState().built
    if (JSON.stringify(now) !== JSON.stringify(built)) useBuiltWorld.setState({ built })
  }
  const compare = () => {
    const level = sceneNow()?.level ?? null
    if (!held || !level) return tell(null)
    tell({
      scene: held.scene,
      manifest: held.manifest,
      revision: held.revision,
      actors: held.entries.map(entry => entry.id),
      stale: staleActors(level, held.entries),
      settings: held.settings,
    })
  }
  const read = async () => {
    const mine = ++serial
    const scene = sceneNow()?.path ?? null
    held = null
    if (!scene) return compare()
    const folder = sceneHlodFolder(scene)
    const manifest = compiledManifestPath(folder)
    try {
      const fs = projectFs()
      const [entry, text, settings] = await Promise.all([
        fs.stat(manifest),
        readText(fs, joinPath(folder, BUILT_WORLD_FILE)).catch(() => null),
        readText(fs, joinPath(folder, BUILT_SETTINGS_FILE)).catch(() => null),
      ])
      if (mine !== serial) return
      held =
        entry?.kind === 'file' && text !== null
          ? {
              scene,
              manifest,
              revision: fileRevision(manifest),
              entries: worldActorsIn(text),
              settings,
            }
          : null
    } catch (error) {
      // A world file that does not read is no build; another project opening is no fault.
      if (!(error instanceof ProjectChanged)) held = null
    }
    if (mine === serial) compare()
  }
  void read()
  let seen = sceneNow()
  const stopLevel = useLevelStore.subscribe(() => {
    const now = sceneNow()
    const [opened, edited] = [now?.opening !== seen?.opening, now?.level !== seen?.level]
    seen = now
    if (opened) void read()
    else if (edited) compare()
  })
  const stopFiles = onFileChange(change => {
    const scene = sceneNow()?.path
    if (scene && isAtOrUnder(change.path, sceneHlodFolder(scene))) void read()
  })
  const stopProject = onProjectChange(() => void read())
  return () => {
    stopLevel()
    stopFiles()
    stopProject()
  }
}
