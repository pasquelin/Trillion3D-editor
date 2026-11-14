import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import { isAtOrUnder } from '@shared/domain/folder'
import { orElse } from '@shared/promises'
import { ownStringField } from '@shared/text'
import { isInTrash, isPrivatePath, projectPathsWhere } from '@/features/content/fileOps'
import { documentIdParts, frontPathOf, useFrontPath } from '@/features/shell/documents'
import { useEditedTab } from '@/features/viewport/frontDocument'
import { useFilesSettled } from '@/hooks/useFilesSettled'
import { actorsById } from '@/model/hierarchy'
import { parseLevel, type Actor, type Level } from '@/model/level'
import { isScenePath } from '@/model/project'
import type { Sequence } from '@/model/sequence'
import { untilFilesChange, type FilesPatch } from '@/project/untilFilesChange'
import { documentIn, SCENE_DOCUMENT, useLevelStore, type LevelState } from '@/stores/level'
import type { FileChange } from '@/stores/project'
import { requireTemplate } from '@/templates/templates'
import { readText, type FileSystem } from '@/vfs/types'
import { sequenceDocuments } from './sequenceDocuments'

/**
 * A sequence's working scene (`Sequence.levelId`): the scene the person linked it to, whose world
 * its tab shows while that scene is open, or none — its tab then shows a stage of its own. ONE
 * rule, the reference editor's, where a sequence acts on the level it is shown in: the world its
 * tab shows is the world it acts on (`actedScene`). Its working scene open, it binds, keys, names
 * and cuts to that scene's actors, Auto Key keys their edits there and the scene shares its ⌘Z;
 * otherwise it acts on what it carries alone, with no scene open too. A binding whose actor is not
 * in the scene it plays in plays nothing, the rest plays.
 */

/** The scene a sequence acts on: its actors, those selected, its file. */
export type ActedScene = {
  level: Level
  path: string | null
  selection: readonly string[]
}

/**
 * The scene a sequence of working scene `levelId` acts on: the scene open — edited, or waiting
 * behind a model's tab — while it is that scene, its tab showing its world; null while its tab
 * shows its own stage (no working scene, or one not open), where it acts on what it carries alone.
 */
export function actedScene(
  levelId: string | null,
  state: LevelState = useLevelStore.getState(),
): ActedScene | null {
  const scene = documentIn(state, SCENE_DOCUMENT)
  if (levelId === null || !scene?.level || scene.level.id !== levelId) return null
  return { level: scene.level, path: scene.path, selection: scene.selection }
}

/**
 * Whether the level document edited is the scene a sequence of `levelId` acts on — never a model's
 * or a pawn's: what Auto Key keys the edits of, and what shares its ⌘Z.
 */
export const editsActedScene = (
  levelId: string | null,
  state: LevelState = useLevelStore.getState(),
): boolean => state.document === SCENE_DOCUMENT && actedScene(levelId, state) !== null

/**
 * What `pick` takes of the scene the sequence `path` acts on (`actedScene`, null on its stage),
 * followed. `pick` answers a value, or one of the store's own: it is compared as it comes.
 */
export function useActedScene<T>(path: string, pick: (scene: ActedScene | null) => T): T {
  const levelId = sequenceDocuments.useEntries(state => state.entries[path]?.value.levelId ?? null)
  return useLevelStore(state => pick(actedScene(levelId, state)))
}

type HeldSequences = ReturnType<typeof sequenceDocuments.useEntries.getState>

/**
 * The working scene the tab of the sequence `path` goes by: its own once read; none for one that
 * cannot be read — its tab shows a stage, the Sequencer saying why —; undefined while it is read,
 * its tab showing nothing yet. ONE answer for what the tab draws (`SequenceView`) and for what the
 * panels and the level's commands follow (`stageInFront`).
 */
function tabLevelId(held: HeldSequences, path: string): string | null | undefined {
  const entry = held.entries[path]
  if (entry) return entry.value.levelId
  return held.unreadable[path] ? null : undefined
}

/** `tabLevelId`, followed. */
export const useTabLevelId = (path: string | null): string | null | undefined =>
  sequenceDocuments.useEntries(state => (path ? tabLevelId(state, path) : undefined))

/** A sequence's tab, by its path, and the working scene it goes by (`tabLevelId`). */
type SequenceTab = readonly [path: string | null, levelId: string | null | undefined]

/**
 * The first of `tabs` showing its own stage — none before it is read: it shows nothing yet —, by
 * its sequence's path; null for none. ONE answer for what the panels follow and the level's
 * commands are held by, read once or followed.
 */
const stageAmong = (tabs: readonly SequenceTab[], state: LevelState): string | null =>
  tabs.find(
    ([path, levelId]) => path !== null && levelId !== undefined && !actedScene(levelId, state),
  )?.[0] ?? null

/** The tab of the sequence `path` as the sequences held now go. */
const tabNow = (path: string | null): SequenceTab => [
  path,
  path ? tabLevelId(sequenceDocuments.useEntries.getState(), path) : undefined,
]

/** `tabNow`, followed. */
const useTab = (path: string | null): SequenceTab => [path, useTabLevelId(path)]

/** The sequence the tab `id` holds, by its path; null for a tab of another kind. */
const sequenceOfTab = (id: string | null): string | null => {
  const parts = documentIdParts(id)
  return parts?.kind === 'levelSequence' ? parts.path : null
}

/**
 * Whether the tab in front is a sequence's showing its own stage: the Outliner and Details then
 * show what it carries alone, never the scene's actors. Not before it is read: it shows nothing yet.
 */
export function useStageInFront(): boolean {
  const front = useTab(useFrontPath('levelSequence'))
  return useLevelStore(state => stageAmong([front], state) !== null)
}

/** The sequence whose tab, in front, shows its own stage (`useStageInFront`); null for any other. */
export const stageInFront = (): string | null =>
  stageAmong([tabNow(frontPathOf('levelSequence'))], useLevelStore.getState())

/**
 * The sequence whose stage the view the actions reach shows: its tab in front, or edited — the last
 * tab brought forward that edits a level, which a script's, a material's or any other tab brought
 * forward since leaves as it is (`useEditedTab`) —; null for any other.
 */
export const stageReached = (): string | null =>
  stageAmong(
    [tabNow(frontPathOf('levelSequence')), tabNow(sequenceOfTab(useEditedTab.getState().id))],
    useLevelStore.getState(),
  )

/** `stageReached`, followed: the tab in front, the tab edited, the sequences read, the scene. */
function useStageReached(): boolean {
  const front = useTab(useFrontPath('levelSequence'))
  const edited = useTab(useEditedTab(state => sequenceOfTab(state.id)))
  return useLevelStore(state => stageAmong([front, edited], state) !== null)
}

/**
 * Why the scene cannot be worked on now, in the person's words, or null: no scene open (`noScene`,
 * the host's words), or the view the level's commands reach a Level Sequence's own stage — its tab
 * in front, or edited while a tab of another kind is —, where they are refused (`noLevel`): they
 * would reach a scene it does not show. What greys the level's scope of a setting, a new folder of
 * the Outliner, « Add to level ».
 */
export function useSceneRefusal(noScene: string): string | null {
  const { t } = useTranslation()
  const open = useLevelStore(state => state.level !== null)
  const stage = useStageReached()
  return stage ? t('sequencer.needs.sceneTab') : open ? null : noScene
}

/**
 * Why the level's own commands are refused while the view they reach is a sequence's own stage:
 * the scene they would reach is one it does not show. The words an agent reads, said to a person in
 * theirs (`REFUSALS_IN_WORDS`).
 */
export const STAGE_IN_FRONT =
  'The view the scene’s commands reach is a Level Sequence’s tab showing a stage of its own — its tab in front, or the last tab edited while a tab of another kind (a script’s, a material’s…) is in front —, which holds only what the sequence carries: the scene’s own commands do not reach a scene it does not show. Bring the scene’s tab forward (editor.showDocument), or open one (level.open), first; on the stage, levelSequence.spawn places the sequence’s own actors and levelSequence.updateSpawn edits them'

/**
 * What keeps the level's commands from the scene while the view they reach is a sequence's stage —
 * the scene edited behind it, which it does not show (`holdLevelCommands`, held at start-up).
 */
export const stageRefusal = (): string | null => (stageReached() ? STAGE_IN_FRONT : null)

/**
 * The first camera selected in `scene`, null when none is or on a stage: what
 * `levelSequence.addCut` puts on air unless told, and what its « + » says it will.
 */
export function selectedCamera(scene: ActedScene | null): Actor | null {
  if (!scene) return null
  const byId = actorsById(scene.level)
  return scene.selection.map(id => byId.get(id)).find(actor => actor?.kind === 'camera') ?? null
}

/** What a sequence's tab shows: its working scene's world, open, or a stage of its own. */
type TabShows = 'scene' | 'stage'

/**
 * A sequence's working scene as an agent reads it (`levelSequence.get`, `editor.state`): its id,
 * whether it is the scene open — its file and name then —, and what the sequence's tab shows.
 */
export function workingSceneSaid(sequence: Sequence) {
  const scene = actedScene(sequence.levelId)
  const tabShows: TabShows = scene ? 'scene' : 'stage'
  return {
    workingScene:
      sequence.levelId === null
        ? null
        : {
            id: sequence.levelId,
            open: scene !== null,
            ...(scene ? { path: scene.path, name: scene.level.name } : {}),
          },
    tabShows,
  }
}

/**
 * The id a scene file holds, read off its head alone — up to its own `id` field, the actors after
 * it never built —; null when it holds none. Enough to find a scene by its id: what links one reads
 * its file whole (`levelSequence.link`).
 */
async function sceneIdAt(fs: FileSystem, path: string): Promise<string | null> {
  const text = await orElse(readText(fs, path), null)
  return (text === null ? undefined : ownStringField(text, 'id')) ?? null
}

/** Whether a change may move a scene: a scene written, or anything removed — a folder holding one. */
const movesScenes = (change: FileChange): boolean =>
  change.kind === 'remove' || isScenePath(change.path)

/** The project's scene files, in the listing's order, each with the id it holds (null for none). */
type SceneIds = ReadonlyMap<string, string | null>

/**
 * The scenes after `changes`: those written read again alone, those removed — or in a folder
 * removed — dropped, the others' ids kept.
 */
const scenesPatched: FilesPatch<SceneIds> = async (kept, changes, fs) => {
  const held = new Map(kept)
  /** The scene files written and still there: read again. */
  const written = new Set<string>()
  // In the order told: a scene written then removed is gone, one removed then written is read.
  for (const { path, kind } of changes) {
    if (kind === 'remove') {
      for (const one of [...held.keys()]) if (isAtOrUnder(one, path)) held.delete(one)
      for (const one of [...written]) if (isAtOrUnder(one, path)) written.delete(one)
    } else if (kind === 'write' && isScenePath(path) && !isInTrash(path) && !isPrivatePath(path))
      written.add(path)
  }
  if (written.size === 0) return held
  const paths = [...written]
  const ids = await Promise.all(paths.map(path => sceneIdAt(fs, path)))
  paths.forEach((path, at) => held.set(path, ids[at] ?? null))
  // A new file takes its place in the listing's order: the first file of an id names it.
  return new Map([...held].sort(([a], [b]) => a.localeCompare(b)))
}

/**
 * The project's scene files with the id each holds (the trash and the editor's dotted folders left
 * out): searched once, then each scene file written read again alone, whoever asks — a sequence's
 * tab, its Details, `levelSequence.get`.
 */
const sceneIds = untilFilesChange<SceneIds>(async fs => {
  const paths = await projectPathsWhere(fs, isScenePath)
  const ids = await Promise.all(paths.map(path => sceneIdAt(fs, path)))
  return new Map(paths.map((path, at) => [path, ids[at] ?? null]))
}, scenesPatched)

/**
 * The scene file of the scene `id`: the open one's when it is that scene, else the first of the
 * project holding it; null when none does.
 */
export async function scenePathOfId(fs: FileSystem, id: string): Promise<string | null> {
  const open = actedScene(id)
  if (open) return open.path
  for (const [path, held] of await sceneIds(fs)) if (held === id) return path
  return null
}

/**
 * A sequence's working scene as its tab and its settings read it: none, the scene open (its file,
 * null before it has one, and its name), or one that is not open — its file found by its id
 * (`looking` while it is looked for), null when no scene of the project is it any more.
 */
type WorkingScene =
  | { link: 'none' }
  | { link: 'open'; path: string | null; name: string }
  | { link: 'closed'; path: string | null; looking: boolean }

const NO_LINK: WorkingScene = { link: 'none' }

/**
 * `useWorkingScene`'s answer for the scene `levelId`, looked for again whenever a scene file
 * changes while it is not the open one.
 */
export function useWorkingScene(levelId: string | null): WorkingScene {
  // The open scene's file while it is that scene, undefined otherwise: a value, so a gizmo step
  // reads the same answer and redraws nothing.
  const open = useLevelStore(state => actedScene(levelId, state)?.path)
  const name = useLevelStore(state => actedScene(levelId, state)?.level.name ?? '')
  const [found, setFound] = useState<{ id: string; path: string | null } | null>(null)
  const wanted = levelId !== null && open === undefined ? levelId : null
  useFilesSettled(
    async (fs, alive) => {
      if (!wanted) return
      const path = await scenePathOfId(fs, wanted)
      // The same answer kept: a scene written elsewhere redraws neither the tab nor its Details.
      if (alive())
        setFound(held => (held?.id === wanted && held.path === path ? held : { id: wanted, path }))
    },
    [wanted],
    change => wanted !== null && movesScenes(change),
  )
  if (levelId === null) return NO_LINK
  if (open !== undefined) return { link: 'open', path: open, name }
  const known = found?.id === levelId ? found : null
  return { link: 'closed', path: known?.path ?? null, looking: known === null }
}

let stage: Level | null = null

/**
 * What a sequence's stage draws (`useStageViewport`): the scene a new empty one opens on — its
 * sky, its lights, where its eye stands —, never a list of its own. Read once: a level is never
 * changed in place.
 */
export function stageLevel(): Level {
  if (stage) return stage
  const [level] = Object.values(requireTemplate('empty').levels())
  const parsed = parseLevel(level)
  if (!parsed.ok) throw new Error(`The empty scene a stage draws is invalid:\n${parsed.error}`)
  stage = parsed.level
  return stage
}
