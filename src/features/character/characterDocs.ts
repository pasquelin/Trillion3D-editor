import { useEffect, useState } from 'react'
import { create } from 'zustand'
import { runPart } from '@/core/actions/registry'
import { settledWithin } from '@/helpers/settledWithin'
import { sameValues } from '@/helpers/objects'
import { createHostRegistry } from '@/helpers/hostRegistry'
import type { MotionBone } from '@/runtime/animation/motion'
import type { RetargetProfiles } from '@/runtime/animation/retarget'
import type { HumanoidRole } from '@shared/domain/humanoid'
import { projectFs, requireOpenProject } from '@/stores/project'
import { documentIn, modelDocumentKey, useLevelStore, type LevelState } from '@/stores/level'
import type { ModelMotion, MotionSource, RetargetSettings, ShownMotion } from './modelMotion'
import { motionNameOf } from '@/runtime/animation/motionPath'
import { gltfName } from '@/runtime/gltfContainer'
import { writeNewMotion } from './motionLibrary'
import { sourceKey } from './motionSource'
import { profileEdits, readSavedProfiles } from './profileEdits'
import type { MappingSide, RetargetMappingSide } from './retargetMappingSide'

/**
 * The models looked at in their tab's Animation mode, by their file: what is being looked at
 * (ADS's laid block), how it is retargeted, and the motion player of the tab's view that plays it.
 * The mode's panels, its Details and the `character.*` actions all go through here.
 */

type CharacterView = {
  source: MotionSource | null
  /** What the motion is called: the default name it is saved under. */
  label: string
  settings: RetargetSettings
  shown: ShownMotion | null
  status: 'idle' | 'loading' | 'failed'
  /**
   * Each side's skeleton: the source, the one the motion looked at was made for (null for its
   * own); the target, the character's, once its model has loaded.
   */
  bones: Readonly<Record<MappingSide, MotionBone[] | null>>
  /** The nodes of each side that draw a mesh: no bone to pair, left out of the choices. */
  meshes: Readonly<Record<MappingSide, readonly string[]>>
  /** ADS's locked roles: those « Auto » keeps as set by hand. A reading aid, never undone. */
  locked: readonly HumanoidRole[]
  /** The clips its own file carries: the only thing a model with no skeleton can play. */
  ownClips: readonly { name: string; duration: number }[]
}

const FRESH: CharacterView = {
  source: null,
  label: '',
  // `inPlace`: the character controller walks the body, a clip left free to travel moves it twice.
  settings: { rootMotion: 'inPlace' },
  shown: null,
  status: 'idle',
  bones: { source: null, target: null },
  meshes: { source: [], target: [] },
  locked: [],
  ownClips: [],
}

export const useCharacterViews = create<{ views: Readonly<Record<string, CharacterView>> }>(() => ({
  views: {},
}))

export const characterViewOf = (model: string): CharacterView =>
  useCharacterViews.getState().views[model] ?? FRESH

/** The view of one tab, redrawn when it changes. */
export const useCharacterView = (model: string): CharacterView =>
  useCharacterViews(state => state.views[model]) ?? FRESH

export function patchView(model: string, patch: Partial<CharacterView>): void {
  useCharacterViews.setState(state => ({
    views: { ...state.views, [model]: { ...(state.views[model] ?? FRESH), ...patch } },
  }))
}

const players = createHostRegistry<ModelMotion>()

/** Set by a model's tab while its Animation mode stands; the returned function takes it back. */
export function registerModelMotion(motion: ModelMotion): () => void {
  const release = players.hold(motion.path, () => motion)
  // Also what `modelMotionFor` waits on: the store is told once the player is held.
  patchView(motion.path, { ownClips: motion.ownClips() })
  return release
}

/** How long an agent's call waits for a model's tab to open in its Animation mode. */
const OPEN_TIMEOUT = 30_000

/** Whether the model open as `model` has bones: a model with none plays its own clips alone. */
const riggedIn = (state: LevelState, model: string): boolean =>
  documentIn(state, modelDocumentKey(model))?.level?.actors.some(actor => actor.kind === 'bone') ??
  false

/** Whether the model open as `model` has bones, followed. */
export const useRigged = (model: string): boolean => useLevelStore(state => riggedIn(state, model))

/** A motion made for a skeleton has nothing to move on a model with none. */
function refuseWithoutSkeleton(model: string): void {
  if (!riggedIn(useLevelStore.getState(), model))
    throw new Error(`${model} has no skeleton: it can only play its own clips`)
}

/** The model's motion player: its tab opened in front, in its Animation mode, if it is not. */
export async function modelMotionFor(model: string): Promise<ModelMotion> {
  const held = players.get(model)
  if (held) return held
  await runPart('model.open', { model, mode: 'animation' }, 'ui')
  return settledWithin(
    OPEN_TIMEOUT,
    useCharacterViews.subscribe,
    () => players.get(model) ?? undefined,
    () => {
      throw new Error(`The tab of ${model} did not open its Animation mode in time`)
    },
  )
}

/** Where a model's motion stands — playing, seconds in, its length — read a few times a second. */
export function useMotionState(model: string) {
  const [state, setState] = useState({ playing: false, at: 0, duration: 0 })
  useEffect(() => {
    const read = () => {
      // Never `modelMotionFor`: a tab closed would be opened again by whoever still reads.
      const next = players.get(model)?.state()
      if (next)
        setState(held => (sameValues(Object.values(held), Object.values(next)) ? held : next))
    }
    read()
    const timer = setInterval(read, 100)
    return () => clearInterval(timer)
  }, [model])
  return state
}

const sourceLabel = (source: MotionSource): string =>
  source.kind === 'file'
    ? motionNameOf(source.path)
    : source.kind === 'model'
      ? source.clip
      : source.name

/**
 * One side of the tab's mapping: its skeleton, the bones a person may pick (the nodes that draw a
 * mesh left out), and its profile — its draft, else the project's, else its names. Null while
 * that side is not there.
 */
export function mappingSide(model: string, id: MappingSide): RetargetMappingSide | null {
  const view = characterViewOf(model)
  const bones = view.bones[id]
  if (!bones) return null
  const meshes = new Set(view.meshes[id])
  return {
    id,
    bones,
    choices: bones.flatMap(bone => (bone.name && !meshes.has(bone.name) ? [bone.name] : [])),
    profile: profileEdits.profileOf(model, bones),
  }
}

/** What each skeleton of the tab is retargeted by. */
function profilesOf(model: string): RetargetProfiles {
  const { bones } = characterViewOf(model)
  return {
    ...(bones.source ? { source: profileEdits.profileOf(model, bones.source) } : {}),
    ...(bones.target ? { target: profileEdits.profileOf(model, bones.target) } : {}),
  }
}

/** Shows a motion on the character, retargeted by its settings; answers what it found. */
export async function lookAt(model: string, source: MotionSource): Promise<ShownMotion | null> {
  const motion = await modelMotionFor(model)
  if (source.kind !== 'own') refuseWithoutSkeleton(model)
  const view = characterViewOf(model)
  const same = view.source !== null && sourceKey(view.source) === sourceKey(source)
  patchView(model, {
    source,
    label: same ? view.label : sourceLabel(source),
    status: 'loading',
    // ADS's mapping forgets its locks with the source it was set for.
    ...(same ? {} : { locked: [] }),
  })
  try {
    await readSavedProfiles()
    patchView(model, {
      bones: { target: motion.skeleton(), source: await motion.sourceSkeleton(source) },
      meshes: { source: await motion.meshNames(source), target: await motion.meshNames() },
    })
    const shown = await motion.show(source, {
      ...characterViewOf(model).settings,
      profiles: profilesOf(model),
    })
    if (shown) patchView(model, { shown, status: 'idle' })
    return shown
  } catch (error) {
    patchView(model, { status: 'failed', shown: null })
    throw error
  }
}

/** New retarget settings, a null scale back to automatic: the motion looked at is shown again. */
export async function retune(
  model: string,
  change: { rootMotion?: RetargetSettings['rootMotion']; scale?: number | null },
) {
  const view = characterViewOf(model)
  const next: RetargetSettings = {
    ...view.settings,
    rootMotion: change.rootMotion ?? view.settings.rootMotion,
  }
  if (change.scale === null) delete next.scale
  else if (change.scale !== undefined) next.scale = change.scale
  patchView(model, { settings: next })
  if (view.source) await lookAt(model, view.source)
}

export const nameMotion = (model: string, label: string) => patchView(model, { label })

/** Nothing looked at: the character stands at rest. */
export function letGo(model: string): void {
  players.get(model)?.clear()
  patchView(model, { source: null, shown: null, status: 'idle' })
}

/**
 * The motion looked at, written as a motion file of the project (`Animations/<name>.glb`): the
 * character's skeleton at rest and the clip as it plays it — so it plays as it is on this model
 * and is retargeted onto any other.
 */
export async function saveShown(model: string, name?: string, folder?: string) {
  const files = projectFs()
  const player = await modelMotionFor(model)
  const view = characterViewOf(model)
  const clip = view.shown?.clip
  const bones = player.skeleton()
  if (!clip) throw new Error('No retargeted motion is shown: a clip of its own needs no file')
  const label =
    (name ?? view.label).trim() || sourceLabel(view.source ?? { kind: 'own', name: 'Motion' })
  const motion = { bones, clips: [{ ...clip, name: label }] }
  return { path: await writeNewMotion(label, folder, motion, files) }
}

/** Several motions retargeted and written at once: a batch export of the retarget. */
export async function retargetMany(
  model: string,
  sources: readonly { source: MotionSource; name?: string }[],
  settings: RetargetSettings,
  folder?: string,
) {
  // One project for the whole batch, refused once it is left.
  const files = projectFs()
  const player = await modelMotionFor(model)
  const bones = player.skeleton()
  refuseWithoutSkeleton(model)
  await readSavedProfiles()
  const written: { path: string; fit: ShownMotion['fit']; duration: number }[] = []
  for (const { source, name } of sources) {
    requireOpenProject(files)
    if (source.kind === 'own') throw new Error(`${source.name} is a clip of the model's own`)
    const from = await player.sourceSkeleton(source)
    // Each motion through its own skeleton's correction, and the character's.
    const profiles: RetargetProfiles = {
      target: profileEdits.profileOf(model, bones),
      ...(from ? { source: profileEdits.profileOf(model, from) } : {}),
    }
    const { clip, fit, duration } = await player.adapt(source, { ...settings, profiles })
    if (!clip) continue
    const label = name?.trim() || `${gltfName(model)}_${sourceLabel(source)}`
    const motion = { bones, clips: [{ ...clip, name: label }] }
    const path = await writeNewMotion(label, folder, motion, files)
    written.push({ path, fit, duration })
  }
  return written
}
