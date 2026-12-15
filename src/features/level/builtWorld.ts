import { create } from 'zustand'
import {
  meshKeyOf,
  meshPartsOf,
  meshPoseOf,
  onceParts,
  stampsFor,
  stampKeyOf,
} from '@/features/compile/meshIdentity'
import { leftOutReason, worldEntryAt, worldPlaceOf } from '@/features/compile/sceneWorld'
import { entersPartition } from '@/features/level/partitionRule'
import {
  BUILT_SETTINGS_FILE,
  BUILT_WORLD_FILE,
  sceneHlodFolder,
  worldActorsIn,
  type WorldActorEntry,
} from '@/features/compile/worldFile'
import { compiledManifestPath, modelFolderOfManifest } from '@/model/compiledModel'
import { MODEL_OBJECT_FIELDS } from '@/model/engineFields'
import { actorsById } from '@/model/hierarchy'
import type { ActorOf, Level } from '@/model/level'
import type { MaterialAsset } from '@/model/materialAsset'
import { sourceModelName } from '@/model/project'
import { materialDocuments } from '@/features/material/materialDocuments'
import { drawnKeyOf } from '@/model/materialDrawn'
import { levelDocumentState, SCENE_DOCUMENT, useLevelStore } from '@/stores/level'
import { writeLog } from '@/stores/editor'
import { messageOf } from '@shared/guards'
import {
  fileRevision,
  onFileChange,
  onProjectChange,
  projectFs,
  ProjectChanged,
} from '@/stores/project'
import { isAtOrUnder } from '@shared/domain/folder'
import { basename, joinPath, normalizePath, readText } from '@/vfs/types'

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

/** How long the built meshes' materials wait for the edits of one to pause before being read. */
const RESTAMP_DELAY_MS = 200

/**
 * What a world entry says of an actor, its source by its model's name, and `own` its model's own
 * engine fields: equal, unchanged. A built world holds none of those — the engine clears the grass
 * under it as one model, by its own root (`undersideObjects.ts`) —, so a model that sets one is
 * drawn by its own model, which reads it.
 */
const entryKey = (
  entry: Omit<WorldActorEntry, 'source'>,
  model: string,
  own: Record<string, unknown> | null = null,
): string =>
  JSON.stringify([
    model,
    entry.translation,
    entry.rotation,
    entry.scale,
    entry.settings ?? null,
    own,
  ])

/** The engine fields `actor`'s model takes (`MODEL_OBJECT_FIELDS`) that it sets; null for none. */
function modelFieldsOf(actor: ActorOf<'model'>): Record<string, unknown> | null {
  const object = actor.engine?.object
  const set = MODEL_OBJECT_FIELDS.flatMap(name => {
    const value = object?.[name]
    return value === undefined || value === null ? [] : [[name, value] as const]
  })
  return set.length ? Object.fromEntries(set) : null
}

/** What is known of the built meshes' materials, replaced as a unit (`followBuiltWorld`). */
type Reading = {
  /** What it was read for: the build and the materials its meshes wear; '' for nothing asked. */
  for: string
  /** Which material files place their maps by the world; null while not read yet. */
  placed: ReadonlyMap<string, boolean> | null
  /** Each material's stamp, by `stampKeyOf`. */
  stamps: ReadonlyMap<string, string>
  /** The files those stamps come from: a change to one reads them again. */
  deps: ReadonlySet<string>
}

/** A reading with every material file's placement known and no stamp: nothing left to read. */
const KNOWN: Reading = { for: '', placed: new Map(), stamps: new Map(), deps: new Set() }
const UNREAD: Reading = { ...KNOWN, placed: null }

/** What a built entry's source names of a mesh, parsed once per entry. */
const parsed = new WeakMap<WorldActorEntry, ReturnType<typeof meshPartsOf>>()
function partsOf(entry: WorldActorEntry): ReturnType<typeof meshPartsOf> {
  if (!parsed.has(entry)) parsed.set(entry, meshPartsOf(entry.source))
  return parsed.get(entry) ?? null
}

/**
 * The built entries' actors that changed since: their place, their rule, their model, a field of
 * their model's own the built world does not hold (`entryKey`), or a reason to leave them out
 * (hidden, made skinned or emptied, driven by the game, a model with no source) that they have
 * come to have. A mesh is compared by what it is made of (`meshKeyOf`) always; its
 * pose only where its maps lie by the world, which `placed` — which material files place theirs so
 * — says, and a mesh wearing a material file is taken as built there while `placed` is `null`, not
 * read yet: opening a scene must not flash such meshes as changed. Its material is read apart
 * (`stamps`, by the material it wears now): one not read yet is taken as built.
 */
export function staleActors(
  level: Level,
  built: readonly WorldActorEntry[],
  reading: Pick<Reading, 'placed' | 'stamps'> = KNOWN,
): string[] {
  const { stamps, placed } = reading
  const byId = actorsById(level)
  return built.flatMap(entry => {
    const actor = byId.get(entry.id)
    if (!actor || !entersPartition(actor) || leftOutReason(actor) !== null) return [entry.id]
    const place = worldPlaceOf(actor, byId)
    const now = worldEntryAt(actor, place)
    if (actor.kind === 'model') {
      if (!actor.source) return [entry.id]
      const model = basename(modelFolderOfManifest(actor.source))
      return entryKey(now, model, modelFieldsOf(actor)) ===
        entryKey(entry, sourceModelName(entry.source))
        ? []
        : [entry.id]
    }
    const parts = partsOf(entry)
    const poseKnown = placed !== null || actor.materialFile === undefined
    const same =
      parts !== null &&
      entryKey(now, meshKeyOf(actor)) === entryKey(entry, parts.key) &&
      (!poseKnown || meshPoseOf(actor, place, placed ?? undefined) === parts.pose) &&
      (stamps.get(stampKeyOf(actor)) ?? parts.stamp) === parts.stamp
    return same ? [] : [entry.id]
  })
}

/** The mesh actors of `built` as `level` has them now. */
function builtMeshActors(level: Level, built: readonly WorldActorEntry[]): ActorOf<'mesh'>[] {
  const byId = actorsById(level)
  return built.flatMap(entry => {
    const actor = byId.get(entry.id)
    return actor?.kind === 'mesh' && partsOf(entry) ? [actor] : []
  })
}

/** The materials a set of built meshes wear, as one text: what the stamps are read for. */
const stampKeysOf = (meshes: readonly ActorOf<'mesh'>[]): string =>
  [...new Set(meshes.map(stampKeyOf))].sort().join('\n')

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
  let reading = UNREAD
  let readSerial = 0
  /** The built meshes of the level last asked, kept while its actors and the build are the same. */
  let wearing: { actors: Level['actors']; entries: WorldActorEntry[]; wanted: string } | null = null
  const buildOf = () => (held ? `${held.manifest}?${held.revision}` : '')

  /** What the stamps are wanted for: the build, and the materials its meshes wear now. */
  const wantedFor = (level: Level): string => {
    if (!held) return ''
    if (wearing?.actors !== level.actors || wearing.entries !== held.entries)
      wearing = {
        actors: level.actors,
        entries: held.entries,
        wanted: `${buildOf()}\n${stampKeysOf(builtMeshActors(level, held.entries))}`,
      }
    return wearing.wanted
  }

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
      stale: staleActors(level, held.entries, reading),
      settings: held.settings,
    })
  }
  /**
   * Reads the materials again when what they are wanted for changed (an edit of a mesh's
   * material, another build); the same asked already, running or done, is kept: a drag changes
   * none, and no read is cancelled.
   */
  const ask = () => {
    const level = sceneNow()?.level ?? null
    if (level && held && wantedFor(level) !== reading.for) void restamp()
  }
  /**
   * The built meshes' materials read, as the editor holds them (`engineMeshParts('open')`): which
   * files place their maps by the world, and each material's stamp. A stamp is the material's, not
   * the pose's: a drag never reads one.
   */
  const restamp = async () => {
    const mine = ++readSerial
    const level = sceneNow()?.level ?? null
    if (!level || !held) return
    const wearers = builtMeshActors(level, held.entries)
    const wanted = wantedFor(level)
    reading = { ...reading, for: wanted }
    if (wearers.length === 0) {
      reading = { ...KNOWN, for: wanted }
      return
    }
    try {
      const { engineMeshParts } = await import('@/features/compile/meshWorldParts')
      const read = await stampsFor(wearers, onceParts(engineMeshParts('open')))
      if (mine !== readSerial) return
      reading = {
        for: wanted,
        placed: read.placed,
        stamps: new Map([...read.stamps].map(([key, one]) => [key, one.stamp])),
        deps: new Set([...read.stamps.values()].flatMap(one => one.files)),
      }
      compare()
    } catch (error) {
      // A project closing, or a file that does not read: the next compare asks again.
      if (mine === readSerial) reading = { ...reading, for: '' }
      if (!(error instanceof ProjectChanged))
        writeLog('warning', 'compile', `A mesh material is not read: ${messageOf(error)}`)
    }
  }
  /** A material file or document changed: read once the edits pause, as a slider drags many. */
  let soon: ReturnType<typeof setTimeout> | null = null
  const restampSoon = () => {
    if (soon !== null) clearTimeout(soon)
    soon = setTimeout(() => {
      soon = null
      void restamp()
    }, RESTAMP_DELAY_MS)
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
    if (mine !== serial) return
    // Another build reads its materials afresh; the files written under the folder during one say
    // nothing of them.
    if (!reading.for.startsWith(`${buildOf()}\n`)) reading = UNREAD
    compare()
    ask()
  }
  void read()
  let seen = sceneNow()
  const stopLevel = useLevelStore.subscribe(() => {
    const now = sceneNow()
    const [opened, edited] = [now?.opening !== seen?.opening, now?.level !== seen?.level]
    seen = now
    if (opened) void read()
    else if (edited) {
      compare()
      ask()
    }
  })
  const stopFiles = onFileChange(change => {
    const scene = sceneNow()?.path
    if (scene && isAtOrUnder(change.path, sceneHlodFolder(scene))) void read()
    else if (reading.deps.has(normalizePath(change.path))) restampSoon()
  })
  // A material document open changing (before it is saved) or closing without being saved is what
  // the viewport draws: the mesh wearing it shows live once its stamp differs from the built one,
  // and the built world comes back when the edit is discarded.
  const stopMaterials = materialDocuments.useEntries.subscribe(({ entries }, previous) => {
    const touched = (
      path: string,
      before: MaterialAsset | undefined,
      after: MaterialAsset | undefined,
    ) =>
      reading.deps.has(normalizePath(path)) &&
      before !== after &&
      (before === undefined || after === undefined || drawnKeyOf(before) !== drawnKeyOf(after))
    const paths = new Set([...Object.keys(entries), ...Object.keys(previous.entries)])
    if ([...paths].some(path => touched(path, previous.entries[path]?.value, entries[path]?.value)))
      restampSoon()
  })
  const stopProject = onProjectChange(() => void read())
  return () => {
    if (soon !== null) clearTimeout(soon)
    stopMaterials()
    stopLevel()
    stopFiles()
    stopProject()
  }
}
