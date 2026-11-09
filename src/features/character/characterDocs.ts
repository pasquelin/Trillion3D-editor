import { useEffect, useState } from 'react'
import { create } from 'zustand'
import { closeCharacterAnimation } from '@/features/shell/dialogStore'
import { sameValues } from '@/helpers/objects'
import { openDocument } from '@/features/shell/documents'
import { createHostRegistry } from '@/helpers/hostRegistry'
import { modelNameOf } from '@/model/compiledModel'
import type { MotionBone } from '@/runtime/animation/motion'
import type { RetargetProfiles } from '@/runtime/animation/retarget'
import type { HumanoidRole } from '@shared/domain/humanoid'
import { messageOf } from '@shared/guards'
import { projectFs, requireOpenProject } from '@/stores/project'
import { materialEdits } from './materialEdits'
import type {
  CharacterPreview,
  MotionSource,
  RetargetSettings,
  ShownMotion,
} from './characterPreview'
import { motionNameOf } from '@/runtime/animation/motionPath'
import { joinModelInfo, type ModelInfo } from './modelInfo'
import { readModelSource } from './modelSource'
import { writeNewMotion } from './motionLibrary'
import { sourceKey } from './motionSource'
import { profileEdits, readSavedProfiles } from './profileEdits'
import type { MappingSide, RetargetMappingSide } from './retargetMappingSide'

/**
 * The character tabs open, by the manifest of the model each one shows: what is being looked at
 * (ADS's laid block), how it is retargeted, and the preview world that plays it. The tab, its
 * Details and the `character.*` actions all go through here.
 */

type CharacterView = {
  source: MotionSource | null
  /** What the motion is called: the default name it is saved under. */
  label: string
  settings: RetargetSettings
  shown: ShownMotion | null
  status: 'idle' | 'loading' | 'failed'
  error: string | null
  /**
   * Each side's skeleton: the source, the one the motion looked at was made for (null for its
   * own); the target, the character's, once its model has loaded.
   */
  bones: Readonly<Record<MappingSide, MotionBone[] | null>>
  /** The nodes of each side that draw a mesh: no bone to pair, left out of the choices. */
  meshes: Readonly<Record<MappingSide, readonly string[]>>
  /** ADS's locked roles: those « Auto » keeps as set by hand. A reading aid, never undone. */
  locked: readonly HumanoidRole[]
  /** Whether the model has a skeleton; unknown (null) until it has loaded. */
  rigged: boolean | null
  /** Its world could not open, or its model load: `rigged` will stay unknown. */
  worldFailed: boolean
  /** The clips its own file carries: the only thing a model with no skeleton can play. */
  ownClips: readonly { name: string; duration: number }[]
  /** Counts the worlds its tab opened: what was read of the last one is read of the next. */
  world: number
}

const FRESH: CharacterView = {
  source: null,
  label: '',
  // `inPlace`: the character controller walks the body, a clip left free to travel moves it twice.
  settings: { rootMotion: 'inPlace' },
  shown: null,
  status: 'idle',
  error: null,
  bones: { source: null, target: null },
  meshes: { source: [], target: [] },
  locked: [],
  rigged: null,
  worldFailed: false,
  ownClips: [],
  world: 0,
}

export const useCharacterViews = create<{ views: Readonly<Record<string, CharacterView>> }>(() => ({
  views: {},
}))

export const characterViewOf = (manifest: string): CharacterView =>
  useCharacterViews.getState().views[manifest] ?? FRESH

/** The view of one tab, redrawn when it changes. */
export const useCharacterView = (manifest: string): CharacterView =>
  useCharacterViews(state => state.views[manifest]) ?? FRESH

export function patchView(manifest: string, patch: Partial<CharacterView>): void {
  useCharacterViews.setState(state => ({
    views: { ...state.views, [manifest]: { ...(state.views[manifest] ?? FRESH), ...patch } },
  }))
}

const previews = createHostRegistry<CharacterPreview>()

const waiting = new Map<string, ((preview: CharacterPreview) => void)[]>()

/** Set by a character tab while its world stands; the returned function takes it back. */
export function registerCharacterPreview(preview: CharacterPreview): () => void {
  const release = previews.hold(preview.manifest, () => preview)
  patchView(preview.manifest, { world: characterViewOf(preview.manifest).world + 1 })
  for (const resolve of waiting.get(preview.manifest) ?? []) resolve(preview)
  waiting.delete(preview.manifest)
  return () => {
    release()
    materialEdits.letGoOfWorld(preview.manifest)
    // Its canvas goes with the tab: the window would draw on nothing.
    closeCharacterAnimation(preview.manifest)
  }
}

/** How long an agent's call waits for a tab to open its world and load its model. */
const OPEN_TIMEOUT = 30_000

/** A motion made for a skeleton has nothing to move on a model with none. */
async function refuseWithoutSkeleton(preview: CharacterPreview): Promise<void> {
  if ((await preview.bones()) === 0) {
    throw new Error(`${preview.manifest} has no skeleton: it can only play its own clips`)
  }
}

/** What a model is made of: the compile's numbers, with what its source file names. */
export async function modelInfoOf(manifest: string): Promise<ModelInfo> {
  const preview = await characterPreviewFor(manifest)
  const [facts, source] = await Promise.all([preview.facts(), readModelSource(manifest)])
  const info = joinModelInfo(facts, source)
  // Read of a world since replaced, it would be painted on nothing.
  if (previews.get(manifest) === preview)
    materialEdits.seed(manifest, info.materials, preview.paintMaterial)
  return info
}

/** The model's character tab, opened if it is not, once its model has loaded. */
export async function characterPreviewFor(manifest: string): Promise<CharacterPreview> {
  let preview = previews.get(manifest)
  if (!preview) {
    openDocument('character', manifest)
    preview = await new Promise<CharacterPreview>((resolve, reject) => {
      const list = waiting.get(manifest) ?? []
      list.push(resolve)
      waiting.set(manifest, list)
      setTimeout(
        () => reject(new Error(`The character tab of ${manifest} did not open its view in time`)),
        OPEN_TIMEOUT,
      )
    })
  }
  await preview.ready
  return preview
}

/** Where a tab's look stands — playing, seconds in, its length — read a few times a second. */
export function usePreviewState(manifest: string) {
  const [state, setState] = useState({ playing: false, at: 0, duration: 0 })
  useEffect(() => {
    const read = () => {
      // Never `characterPreviewFor`: a tab closed would be opened again by whoever still reads.
      const next = previews.get(manifest)?.state()
      if (next)
        setState(held => (sameValues(Object.values(held), Object.values(next)) ? held : next))
    }
    read()
    const timer = setInterval(read, 100)
    return () => clearInterval(timer)
  }, [manifest])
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
export function mappingSide(manifest: string, id: MappingSide): RetargetMappingSide | null {
  const view = characterViewOf(manifest)
  const bones = view.bones[id]
  if (!bones) return null
  const meshes = new Set(view.meshes[id])
  return {
    id,
    bones,
    choices: bones.flatMap(bone => (bone.name && !meshes.has(bone.name) ? [bone.name] : [])),
    profile: profileEdits.profileOf(manifest, bones),
  }
}

/** What each skeleton of the tab is retargeted by. */
function profilesOf(manifest: string): RetargetProfiles {
  const { bones } = characterViewOf(manifest)
  return {
    ...(bones.source ? { source: profileEdits.profileOf(manifest, bones.source) } : {}),
    ...(bones.target ? { target: profileEdits.profileOf(manifest, bones.target) } : {}),
  }
}

/** Shows a motion on the character, retargeted by its settings; answers what it found. */
export async function lookAt(manifest: string, source: MotionSource): Promise<ShownMotion | null> {
  const preview = await characterPreviewFor(manifest)
  if (source.kind !== 'own') await refuseWithoutSkeleton(preview)
  const view = characterViewOf(manifest)
  const same = view.source !== null && sourceKey(view.source) === sourceKey(source)
  patchView(manifest, {
    source,
    label: same ? view.label : sourceLabel(source),
    status: 'loading',
    error: null,
    // ADS's mapping forgets its locks with the source it was set for.
    ...(same ? {} : { locked: [] }),
  })
  try {
    await readSavedProfiles()
    patchView(manifest, {
      bones: { target: preview.skeleton(), source: await preview.sourceSkeleton(source) },
      meshes: { source: await preview.meshNames(source), target: await preview.meshNames() },
    })
    const shown = await preview.show(source, {
      ...characterViewOf(manifest).settings,
      profiles: profilesOf(manifest),
    })
    if (shown) patchView(manifest, { shown, status: 'idle' })
    return shown
  } catch (error) {
    patchView(manifest, { status: 'failed', error: messageOf(error), shown: null })
    throw error
  }
}

/** New retarget settings, a null scale back to automatic: the motion looked at is shown again. */
export async function retune(
  manifest: string,
  change: { rootMotion?: RetargetSettings['rootMotion']; scale?: number | null },
) {
  const view = characterViewOf(manifest)
  const next: RetargetSettings = {
    ...view.settings,
    rootMotion: change.rootMotion ?? view.settings.rootMotion,
  }
  if (change.scale === null) delete next.scale
  else if (change.scale !== undefined) next.scale = change.scale
  patchView(manifest, { settings: next })
  if (view.source) await lookAt(manifest, view.source)
}

export const nameMotion = (manifest: string, label: string) => patchView(manifest, { label })

/** Nothing looked at: the character stands at rest. */
export function letGo(manifest: string): void {
  previews.get(manifest)?.clear()
  patchView(manifest, { source: null, shown: null, status: 'idle', error: null })
}

/**
 * The motion looked at, written as a motion file of the project (`Animations/<name>.glb`): the
 * character's skeleton at rest and the clip as it plays it — so it plays as it is on this model
 * and is retargeted onto any other.
 */
export async function saveShown(manifest: string, name?: string, folder?: string) {
  const files = projectFs()
  const preview = await characterPreviewFor(manifest)
  const view = characterViewOf(manifest)
  const clip = view.shown?.clip
  const bones = preview.skeleton()
  if (!clip || !bones)
    throw new Error('No retargeted motion is shown: a clip of its own needs no file')
  const label =
    (name ?? view.label).trim() || sourceLabel(view.source ?? { kind: 'own', name: 'Motion' })
  const motion = { bones, clips: [{ ...clip, name: label }] }
  return { path: await writeNewMotion(label, folder, motion, files) }
}

/** Several motions retargeted and written at once: a batch export of the retarget. */
export async function retargetMany(
  manifest: string,
  sources: readonly { source: MotionSource; name?: string }[],
  settings: RetargetSettings,
  folder?: string,
) {
  // One project for the whole batch, refused once it is left.
  const files = projectFs()
  const preview = await characterPreviewFor(manifest)
  const bones = preview.skeleton()
  if (!bones) throw new Error(`${manifest} has no skeleton loaded`)
  await refuseWithoutSkeleton(preview)
  await readSavedProfiles()
  const written: { path: string; fit: ShownMotion['fit']; duration: number }[] = []
  for (const { source, name } of sources) {
    requireOpenProject(files)
    if (source.kind === 'own') throw new Error(`${source.name} is a clip of the model's own`)
    const from = await preview.sourceSkeleton(source)
    // Each motion through its own skeleton's correction, and the character's.
    const profiles: RetargetProfiles = {
      target: profileEdits.profileOf(manifest, bones),
      ...(from ? { source: profileEdits.profileOf(manifest, from) } : {}),
    }
    const { clip, fit, duration } = await preview.adapt(source, { ...settings, profiles })
    if (!clip) continue
    const label = name?.trim() || `${modelNameOf(manifest)}_${sourceLabel(source)}`
    const motion = { bones, clips: [{ ...clip, name: label }] }
    const path = await writeNewMotion(label, folder, motion, files)
    written.push({ path, fit, duration })
  }
  return written
}
