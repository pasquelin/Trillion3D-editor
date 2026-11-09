import type { SceneMaterial, SceneMaterialPatch } from 'trillion3d'
import { create } from 'zustand'
import { RefusalForPerson } from '@/core/actions/registry'
import { BLOCKED } from '@/features/compile/compileUi'
import { jobIdIn } from '@/features/compile/jobSummary'
import { i18n } from '@/i18n/i18n'
import { withGltfJson } from '@/runtime/gltfContainer'
import { writeLog } from '@/stores/editor'
import { withoutKey } from '@shared/collections'
import { messageOf } from '@shared/guards'
import {
  enginePatchOf,
  valuesOfEngine,
  withMaterialChanges,
  type MaterialPatch,
  type MaterialValues,
} from './materialValues'
import { dropCharacterSteps, pushCharacterStep } from './profileEdits'
import { editSource, inModelSourceTurn, rewriteSource, type Recompiled } from './sourceFile'

/**
 * The materials a character's tab changed: live in its world, undone with the tab's other edits
 * (`pushCharacterStep`), unsaved until its source file holds them. By the world's id; each with its
 * name, which is how the file knows it.
 */

/** How a material's steps start, in the history its tab shares with other edits. */
const MATERIAL_STEP = 'material:'

/** Where a change waits for a list that reaches its material: no rank in any world's table. */
const WAITING = 'waiting:'
const isWaiting = (id: string): boolean => id.startsWith(WAITING)

type HeldMaterial = {
  name: string
  /** Whether its source knows it by a name of its own: only then can it be saved. */
  editable: boolean
  /** What the source file holds. */
  saved: MaterialValues
  now: MaterialValues
}

type HeldMaterials = Readonly<Record<string, HeldMaterial>>

export const useMaterialEdits = create<{ entries: Readonly<Record<string, HeldMaterials>> }>(
  () => ({ entries: {} }),
)

type Paint = (id: string, patch: SceneMaterialPatch) => void

/** The world each tab shows, which a change and its undo reach, and how much of its table it listed. */
const worlds = new Map<string, { paint: Paint; listed: number }>()

/**
 * A model's place, which its undo steps hold: a rename moves it under them, and another model
 * coming to the old path gets a place of its own.
 */
type Place = { manifest: string }

const places = new Map<string, Place>()

function placeOf(manifest: string): Place {
  const place = places.get(manifest) ?? { manifest }
  places.set(manifest, place)
  return place
}

const heldOf = (manifest: string): HeldMaterials =>
  useMaterialEdits.getState().entries[manifest] ?? {}

function put(manifest: string, materials: HeldMaterials): void {
  useMaterialEdits.setState(state => ({ entries: { ...state.entries, [manifest]: materials } }))
}

function paintPart(manifest: string, id: string, patch: MaterialPatch): void {
  if (Object.keys(patch).length === 0 || isWaiting(id)) return
  try {
    worlds.get(manifest)?.paint(id, enginePatchOf(patch))
  } catch (error) {
    // A move between opaque and transparent the world refuses in place: the recompile draws it.
    writeLog('info', 'character', `${manifest}: ${messageOf(error)}`)
  }
}

/** The transparency apart: refused in place, it would take the whole patch down with it. */
function paint(manifest: string, id: string, patch: MaterialPatch): void {
  const { alphaMode, alphaCutoff, ...live } = patch
  paintPart(manifest, id, live)
  paintPart(manifest, id, {
    ...(alphaMode === undefined ? {} : { alphaMode }),
    ...(alphaCutoff === undefined ? {} : { alphaCutoff }),
  })
}

/** The fields of `to` that differ from `from`. */
function changesOf(from: MaterialValues, to: MaterialValues): MaterialPatch {
  return Object.fromEntries(
    Object.entries(to).filter(([field, value]) => from[field as keyof MaterialValues] !== value), // `as`: its own keys
  )
}

const isChanged = (one: HeldMaterial): boolean =>
  Object.keys(changesOf(one.saved, one.now)).length > 0

export const materialEdits = {
  /**
   * A world has listed its materials, what its file holds. Those with unsaved changes keep them, by
   * name, since an id is only a rank in a world's table; the world is brought to them.
   */
  seed(
    manifest: string,
    materials: readonly (SceneMaterial & { inSource: boolean })[],
    world: Paint,
  ): void {
    // A world gone lists nothing, and a table may list only part of what it holds at first.
    if (materials.length === 0) return
    const known = worlds.get(manifest)
    if (known?.paint === world && materials.length <= known.listed) return
    worlds.set(manifest, { paint: world, listed: materials.length })
    const unsaved = Object.entries(heldOf(manifest)).filter(([, one]) => isChanged(one))
    const named = new Map(unsaved.map(([, one]) => [one.name, one]))
    const listed = Object.fromEntries(
      materials.map(one => {
        const values = valuesOfEngine(one)
        const kept = named.get(one.name)
        if (kept) paint(manifest, one.id, changesOf(kept.saved, kept.now))
        return [
          one.id,
          {
            name: one.name,
            editable: one.inSource,
            saved: kept?.saved ?? values,
            now: kept?.now ?? values,
          },
        ]
      }),
    )
    // A change this list has not reached waits for a later one.
    const reached = new Set(materials.map(one => one.name))
    const waiting = unsaved.filter(([, one]) => !reached.has(one.name))
    // Under a key of their own: a listed material may have taken their old rank.
    const parked = waiting.map(([, one]) => [`${WAITING}${one.name}`, one])
    put(manifest, { ...Object.fromEntries(parked), ...listed })
  },

  /** Whether a world has listed its materials: if not, a change reads them first. */
  knows: (manifest: string): boolean => worlds.has(manifest),

  /** A material the tab holds, by its id or its name, refused if it could not be saved. */
  idOf(manifest: string, material: string): string {
    const held = heldOf(manifest)
    // Its id first: a material may be named as another's id.
    const found = held[material]
      ? material
      : Object.keys(held).find(id => !isWaiting(id) && held[id]?.name === material)
    const one = found === undefined ? undefined : held[found]
    if (found === undefined || !one) throw new Error(`${manifest} holds no material ${material}`)
    if (!one.editable)
      throw new Error(
        `${one.name} has no place of its own in a glTF source: a change could not be saved`,
      )
    return found
  },

  /** Its world is gone: nothing to paint until the next one lists its materials. */
  letGoOfWorld(manifest: string): void {
    worlds.delete(manifest)
  },

  isDirty: (manifest: string): boolean => Object.values(heldOf(manifest)).some(isChanged),

  /** One undoable step. Merged with the last when the same field gesture made both. */
  change(manifest: string, id: string, patch: MaterialPatch): void {
    const before = heldOf(manifest)[id]?.now
    if (!before) throw new Error(`${manifest} holds no material ${id}`)
    const undone = Object.fromEntries(
      Object.keys(patch).map(field => [field, before[field as keyof MaterialValues]]), // `as`: named in a patch of those fields
    )
    const place = placeOf(manifest)
    const write = (values: MaterialPatch) => {
      const held = heldOf(place.manifest)
      const current = held[id]
      if (!current) return
      put(place.manifest, { ...held, [id]: { ...current, now: { ...current.now, ...values } } })
      paint(place.manifest, id, values)
    }
    pushCharacterStep(manifest, `${MATERIAL_STEP}${id}:${Object.keys(patch).join(',')}`, {
      apply: () => write(patch),
      revert: () => write(undone),
    })
  },

  /** What a material shows now, unsaved changes included. */
  now: (manifest: string, id: string): MaterialValues | undefined => heldOf(manifest)[id]?.now,

  /** What the source file does not hold yet, by material name. */
  changes: (manifest: string): ReadonlyMap<string, MaterialPatch> =>
    new Map(
      Object.values(heldOf(manifest))
        .map((one): [string, MaterialPatch] => [one.name, changesOf(one.saved, one.now)])
        .filter(([, patch]) => Object.keys(patch).length > 0),
    ),

  /**
   * The source file now holds `written`: an edit made while it was being written stays unsaved.
   */
  markSaved(manifest: string, written: HeldMaterials): void {
    const held = heldOf(manifest)
    put(
      manifest,
      Object.fromEntries(
        Object.entries(held).map(([id, one]) => [
          id,
          { ...one, saved: written[id]?.now ?? one.saved },
        ]),
      ),
    )
  },

  /** What it holds of `from`, its file having moved; a step already pushed follows its place. */
  move(from: string, to: string): void {
    const place = placeOf(from)
    place.manifest = to
    places.delete(from)
    places.set(to, place)
    const world = worlds.get(from)
    if (world) worlds.set(to, world)
    worlds.delete(from)
    useMaterialEdits.setState(({ entries }) => {
      const held = entries[from]
      return held ? { entries: { ...withoutKey(entries, from), [to]: held } } : { entries }
    })
  },

  /** Lets go of all it holds of `manifest`, the world back on what its file holds. */
  forget(manifest: string): void {
    for (const [id, one] of Object.entries(heldOf(manifest)))
      paint(manifest, id, changesOf(one.now, one.saved))
    useMaterialEdits.setState(({ entries }) => ({ entries: withoutKey(entries, manifest) }))
    worlds.delete(manifest)
    places.delete(manifest)
    // Its steps would bring back what was just given up.
    dropCharacterSteps(manifest, MATERIAL_STEP)
  },
}

/**
 * Its own model's recompile refused, though its materials are written into its source: the
 * agent's sentence names the jobs the other models made from it started, to wait on each
 * (`compile.wait`); the person reads it in their language — `why`, the refusal's own lines for
 * them or `notCompiledWhy`, then that the others compile when one does —, ⌘S trying again.
 */
function ownRefused(
  own: Recompiled & { error: string },
  others: readonly Recompiled[],
  why: readonly string[],
): RefusalForPerson {
  const started = others.flatMap(other => {
    const id = jobIdIn(other.job)
    return id ? [`${other.model} (job ${id})`] : []
  })
  const toPerson = [
    i18n.t('character.material.notRecompiled', { model: own.model }),
    ...why,
    ...(started.length ? [i18n.t('character.material.othersRecompiled')] : []),
  ]
  return new RefusalForPerson(
    started.length
      ? `${own.error}. The other models made from that source compile again: ${started.join(', ')} — compile.wait each`
      : own.error,
    toPerson,
  )
}

/** Why no compile started, in the person's words: the page's own block, else that it did not. */
async function notCompiledWhy(): Promise<string> {
  // Fetched with a refusal alone: it reaches the bridge as it loads.
  const { compileBlock, pageBlockNow } = await import('@/features/compile/compileAvailability')
  const block = compileBlock(pageBlockNow())
  return i18n.t(block ? BLOCKED[block] : 'character.material.compileNotStarted')
}

/**
 * Writes the tab's changes into the model's source, and recompiles it — and the other models made
 * from that source, which wear its materials too (`compiles`, this model first). Nothing left:
 * nothing.
 */
export const saveMaterials = (manifest: string) =>
  inModelSourceTurn(manifest, async source => {
    const written = heldOf(manifest)
    const changes = materialEdits.changes(manifest)
    if (changes.size === 0) return { materials: [] }
    const compiles = await rewriteSource(source, manifest, models =>
      editSource(source, models, bytes =>
        withGltfJson(bytes, json => withMaterialChanges(json, changes)),
      ),
    )
    // Not before: its own recompile refused leaves it unsaved, and the next save asks again —
    // the others compiled all the same, their jobs named so an agent can wait on them.
    const [own, ...others] = compiles
    if (own?.error)
      throw ownRefused(
        { ...own, error: own.error },
        others,
        own.toPerson ?? [await notCompiledWhy()],
      )
    materialEdits.markSaved(manifest, written)
    return { source, materials: [...changes.keys()], compiles }
  })
