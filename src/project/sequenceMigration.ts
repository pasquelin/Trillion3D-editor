import { cachedOn } from '@/engines/core/cachedOn'
import { inBatches } from '@shared/collections'
import { isRecord, messageOf } from '@shared/guards'
import { orElse } from '@shared/promises'
import { i18n } from '@/i18n/i18n'
import { addActors } from '@/model/edits'
import { actorsById } from '@/model/hierarchy'
import { Actor, type Level } from '@/model/level'
import { isScenePath } from '@/model/project'
import { sequencePathOf, sequencePlayerFor } from '@/model/sequencePlayer'
import { SEQUENCE_EXTENSION } from '@/model/sequence'
import { legacyPlaybackOf, upgradedSequence, type LegacyPlayback } from '@/model/sequenceFile'
import { writeLog } from '@/stores/editor'
import { projectPathsWhere } from '@/features/content/fileOps'
import { levelDocumentState, rebaseLevel, SCENE_DOCUMENT } from '@/stores/level'
import {
  fileRevision,
  holdsOpenProject,
  listedOnce,
  onTabsSceneActors,
  tellTabsSceneActors,
} from '@/stores/project'
import { normalizePath, projectPathOf, readJson, writeJson, type FileSystem } from '@/vfs/types'
import { inFileTurn, readJsonFile } from './jsonFile'
import { writingScene } from './levelFiles'
import { READ_AT_ONCE } from './storedPaths'

/** A sequence file of version 1, with what it said of how it plays and the scene it animates. */
type Legacy = { path: string; raw: unknown; playback: LegacyPlayback; levelId: string | null }

/** A scene file, with the actors it holds as raw JSON. */
type SceneFile = { path: string; actors: readonly unknown[] }

/** The scene files of a project by id, and those that could not be read, with why. */
type Scenes = { byId: ReadonlyMap<string, SceneFile[]>; unread: readonly SceneUnread[] }
type SceneUnread = { path: string; error: unknown }

/** The project settled: its id names it to the other tabs, its name is what the log says. */
export type SettledProject = { id: string; name: string }

/** A Sequence Player placed in a scene, with the path of the sequence it plays. */
type Placed = { path: string; player: Actor }

const t = (key: string, options: Record<string, string | number>) => i18n.t(key, options)

const isSequencePath = (path: string): boolean => path.toLowerCase().endsWith(SEQUENCE_EXTENSION)

/** The file at `path` if it is a sequence of version 1; null for any other, or none. */
async function legacyAt(fs: FileSystem, path: string): Promise<Legacy | null> {
  const raw = await orElse(readJson(fs, path), null)
  const playback = legacyPlaybackOf(raw)
  if (!playback || !isRecord(raw)) return null
  return { path, raw, playback, levelId: typeof raw.levelId === 'string' ? raw.levelId : null }
}

/**
 * Whether a sequence of version 1 needs a player to play as it did: played on start, or played
 * otherwise than once at the clock's pace — by scripts, which `game.sequence` finds it through.
 */
const wantsPlayer = ({ playback }: Legacy): boolean =>
  playback.playOnStart || playback.loop || playback.playRate !== 1 || playback.pauseAtEnd

/** The Sequence Player that plays `path` as its file of version 1 said. */
function playerOf({ path, playback }: Legacy): Actor {
  const { loop, playRate, pauseAtEnd, playOnStart } = playback
  return sequencePlayerFor(path, {
    // Not played on start, it was a script's: the player keeps its settings for `game.sequence`.
    ...(!playOnStart && { when: 'script' }),
    ...(loop && { loop }),
    ...(playRate !== 1 && { playRate }),
    ...(pauseAtEnd && { pauseAtEnd }),
  })
}

/**
 * Whether actors (raw JSON, or a scene's) hold a Sequence Player of `path`, named as the game finds
 * it (`sequencePathOf`): one is enough.
 */
const holdsPlayerOf = (actors: readonly unknown[], path: string): boolean =>
  actors.some(
    actor =>
      isRecord(actor) &&
      actor.kind === 'sequencePlayer' &&
      typeof actor.sequence === 'string' &&
      sequencePathOf(actor.sequence) === projectPathOf(path),
  )

/**
 * `placed`, added to the scene file `scene`, taken in by the scene open in the editor if it is that
 * one, as if read with them: no undo step, saved or not as it was, its undo and « Don't save »
 * keeping them. One holding an actor of the same id, or a player of the same sequence, is left so.
 */
function takeIn(scene: string, placed: readonly Placed[]): void {
  const open = levelDocumentState(SCENE_DOCUMENT)?.path
  if (!open || projectPathOf(open) !== projectPathOf(scene)) return
  for (const { path, player } of placed)
    rebaseLevel(
      path,
      (level: Level) =>
        holdsPlayerOf(level.actors, path) || actorsById(level).has(player.id)
          ? level
          : addActors(level, [player]),
      SCENE_DOCUMENT,
    )
}

// What another tab's settlement placed in a scene file of the open project: a scene held open here
// at that path takes them in, or its next save would write them away.
onTabsSceneActors(({ scene, actors }) =>
  takeIn(
    scene,
    actors.flatMap(raw => {
      const read = Actor.safeParse(raw)
      return read.success && read.data.kind === 'sequencePlayer' && read.data.sequence
        ? [{ path: read.data.sequence, player: read.data }]
        : []
    }),
  ),
)

/**
 * The scene files of `paths` animated by one of `wanted`, by scene id: several, when a scene was
 * copied as a file, which keeps its id — the game played the sequence in each. A file that cannot
 * be read is named apart: its id is unknown, any sequence may be its own.
 */
async function scenesById(
  fs: FileSystem,
  paths: readonly string[],
  wanted: ReadonlySet<string>,
): Promise<Scenes> {
  const unread: SceneUnread[] = []
  const read = await inBatches([...paths], READ_AT_ONCE, async path => {
    try {
      return { path, scene: await readJson(fs, path) }
    } catch (error) {
      unread.push({ path, error })
      return null
    }
  })
  const byId = new Map<string, SceneFile[]>()
  for (const { path, scene } of read.filter(one => one !== null)) {
    if (!isRecord(scene) || typeof scene.id !== 'string' || !wanted.has(scene.id)) continue
    const file = { path, actors: Array.isArray(scene.actors) ? scene.actors : [] }
    byId.set(scene.id, [...(byId.get(scene.id) ?? []), file])
  }
  return { byId, unread }
}

/**
 * The players of `sequences` the scene file holds none of yet, added to it; how many. A scene that
 * needs none is not written. The other tabs of `project` are told them, and so is this one when
 * `held` (`takeIn`): a scene held open that lacks them would write them away when saved.
 */
async function placePlayers(
  fs: FileSystem,
  project: SettledProject,
  scene: SceneFile,
  sequences: readonly Legacy[],
  held: boolean,
): Promise<number> {
  if (sequences.every(one => holdsPlayerOf(scene.actors, one.path))) return 0
  // Read again in the file's turn: another edit, a save of the scene, may have landed since the
  // walk read it — the players with it, and then nothing is written. The editor's own write: the
  // open scene, which takes them, is not read back.
  return writingScene(scene.path, () =>
    inFileTurn(scene.path, async () => {
      const current = await readJsonFile(scene.path, { fs })
      if (!isRecord(current) || !Array.isArray(current.actors)) throw new Error('no actors')
      const actors = current.actors
      const placed: Placed[] = sequences
        .filter(one => !holdsPlayerOf(actors, one.path))
        .map(one => ({ path: one.path, player: playerOf(one) }))
      if (placed.length === 0) return 0
      const players = placed.map(one => one.player)
      await writeJson(fs, scene.path, { ...current, actors: [...actors, ...players] })
      // The open scenes take them in the file's turn: a save waiting for the turn writes them.
      tellTabsSceneActors(project.id, scene.path, players)
      // Another project opened meanwhile may hold a scene at the same path: it is not this one.
      if (held && holdsOpenProject(fs)) takeIn(scene.path, placed)
      return placed.length
    }),
  )
}

/**
 * The sequence files a settlement is writing at this version, while it writes them, each with the
 * revision its write is told at (`fileRevision`) when nothing else writes the file meanwhile.
 */
const upgrading = new Map<string, number>()

/**
 * Whether the change of the sequence `path` just told is a settlement's write of it at this
 * version, with nothing left to settle. Of two writes told while it writes — an agent's landing
 * meanwhile —, the second is settled: the file is read as it stands after both.
 */
export function upgradingSequence(path: string): boolean {
  const clean = normalizePath(path)
  return upgrading.get(clean) === fileRevision(clean)
}

/**
 * Per project: the sequences left of version 1 by the last settlement, by path, with the scenes
 * that held them back — one that could not be written, or read.
 */
const heldBack = new WeakMap<FileSystem, Map<string, readonly string[]>>()

/**
 * The scenes that kept the sequence `path` of `fs` of version 1 when last settled: none when
 * nothing did, or no scene was to blame.
 */
export const scenesHoldingBack = (fs: FileSystem, path: string): readonly string[] =>
  heldBack.get(fs)?.get(normalizePath(path)) ?? []

/**
 * `legacy`, of version 1, played by Sequence Players of their scenes (`scenes`), then each written
 * at this version without its playback. A scene that cannot be read or written leaves its
 * sequences as they are, said so — one unread, every sequence whose scene was not found, which may
 * be that one —; a sequence with no scene to be played in keeps nothing of how it played, said,
 * then written. `held`: the scene the editor holds takes its players too — never at the opening,
 * when it holds the last project's.
 */
async function settle(
  fs: FileSystem,
  project: SettledProject,
  legacy: readonly Legacy[],
  { byId, unread }: Scenes,
  held: boolean,
): Promise<void> {
  const played = legacy.filter(wantsPlayer)
  const byScene = new Map<SceneFile, Legacy[]>()
  for (const one of played)
    for (const scene of (one.levelId !== null && byId.get(one.levelId)) || [])
      byScene.set(scene, [...(byScene.get(scene) ?? []), one])
  /** The sequences a scene could not take the player of, with those scenes: left as they are. */
  const stuck = new Map<string, string[]>()
  const blame = (sequence: string, scene: string) =>
    stuck.set(sequence, [...(stuck.get(sequence) ?? []), scene])
  let added = 0
  for (const [scene, sequences] of byScene) {
    try {
      added += await placePlayers(fs, project, scene, sequences, held)
    } catch (error) {
      for (const one of sequences) blame(one.path, scene.path)
      writeLog(
        'warning',
        'project',
        t('project.log.sequencePlayersStuck', { scene: scene.path, error: messageOf(error) }),
      )
    }
  }
  // A scene unread may be the one a sequence's scene was not found among: it waits for the next
  // opening, as one unwritten does.
  const unfound = played.filter(one => one.levelId !== null && !byId.has(one.levelId))
  if (unfound.length > 0)
    for (const { path, error } of unread) {
      for (const one of unfound) blame(one.path, path)
      writeLog(
        'warning',
        'project',
        t('project.log.sequenceSceneUnread', {
          scene: path,
          error: messageOf(error),
          sequences: unfound.map(one => one.path).join(', '),
        }),
      )
    }
  const kept = cachedOn(heldBack, fs, () => new Map<string, readonly string[]>())
  for (const one of legacy) kept.delete(normalizePath(one.path))
  for (const [path, scenes] of stuck) kept.set(normalizePath(path), scenes)
  for (const one of played)
    if (one.levelId === null || (!byId.has(one.levelId) && !stuck.has(one.path)))
      writeLog(
        'warning',
        'project',
        t('project.log.sequencePlaybackDropped', { sequence: one.path }),
      )
  const settled = legacy.filter(one => !stuck.has(one.path))
  await inBatches([...settled], READ_AT_ONCE, one =>
    // Read again in the file's turn: what a save wrote since the walk read it is what stands.
    inFileTurn(one.path, async () => {
      const current = await readJsonFile(one.path, { fs })
      if (!legacyPlaybackOf(current)) return
      const clean = normalizePath(one.path)
      upgrading.set(clean, fileRevision(clean) + 1)
      try {
        await writeJson(fs, one.path, upgradedSequence(current))
      } finally {
        upgrading.delete(clean)
      }
    }),
  )
  if (added > 0)
    writeLog(
      'info',
      'project',
      t('project.log.sequencePlayersAdded', { name: project.name, count: added }),
    )
}

/** No scene read: none was wanted. */
const NO_SCENES: Scenes = { byId: new Map(), unread: [] }

/**
 * `task` alone across the browser's tabs on the lock `name`: two tabs opening one project at once
 * would each add its players. Run as it is where no lock can be taken (a page with no Web Locks,
 * a sandboxed frame).
 */
async function aloneAcrossTabs(name: string, task: () => Promise<void>): Promise<void> {
  if (typeof navigator === 'undefined' || !('locks' in navigator)) return task()
  let ran = false
  try {
    await navigator.locks.request(name, () => {
      ran = true
      return task()
    })
  } catch (error) {
    if (ran) throw error
    await task()
  }
}

/**
 * The sequences `sequencePaths` lists still of version 1, settled against the scenes `scenePaths`
 * lists, asked for only when one wants a scene. One settlement at a time per project across the
 * tabs, each reading the files again in its turn: what another tab settled meanwhile is of this
 * version. The files are read at once, and of one of this version its version alone counts; the
 * writes have the project listed again once, as they end. What stops it is said, naming the
 * project.
 */
async function settleFiles(
  fs: FileSystem,
  project: SettledProject,
  sequencePaths: () => Promise<readonly string[]>,
  scenePaths: () => Promise<readonly string[]>,
  held: boolean,
): Promise<void> {
  try {
    await aloneAcrossTabs(`t3d-editor:sequence-players:${project.id}`, async () => {
      const read = await inBatches(await sequencePaths(), READ_AT_ONCE, path => legacyAt(fs, path))
      const legacy = read.filter(one => one !== null)
      if (legacy.length === 0) return
      const wanted = new Set(legacy.filter(wantsPlayer).flatMap(one => one.levelId ?? []))
      const scenes = wanted.size ? await scenesById(fs, await scenePaths(), wanted) : NO_SCENES
      await listedOnce(() => settle(fs, project, legacy, scenes, held))
    })
  } catch (error) {
    writeLog(
      'warning',
      'project',
      t('project.log.sequencePlayersFailed', { name: project.name, error: messageOf(error) }),
    )
  }
}

/** The project's scenes, from the listing every panel shares (`projectPathsWhere`). */
const scenePaths = (fs: FileSystem) => projectPathsWhere(fs, isScenePath)

/**
 * A project whose sequences are of version 1, which held how they play: a sequence marked « play on
 * start » for its scene is played by a Sequence Player added to that scene, with its loop, rate and
 * « hold the last frame »; one that only looped, ran at another rate or held its end gets a player
 * waiting for a script there, which `game.sequence` finds with those settings. Then each such file
 * is written at this version, without them. What has no scene to go to — a sequence of no scene,
 * or of one gone — is dropped, the log saying so. A scene that cannot be read or written leaves
 * its sequences as they are, said so: the next opening tries again. The sequences and the scenes
 * are found in the project's listing, which the panels share — no walk of its own once it is
 * listed —; a scene is read only when a sequence of version 1 wants one.
 */
export function settleSequencePlayers(fs: FileSystem, project: SettledProject): Promise<void> {
  return settleFiles(
    fs,
    project,
    () => projectPathsWhere(fs, isSequencePath),
    () => scenePaths(fs),
    false,
  )
}

/** Per project: the sequence files waiting to be settled, and the settlement under way. */
type Queue = { waiting: Set<string>; running: Promise<void> | null }
const queues = new WeakMap<FileSystem, Queue>()

/**
 * A sequence file read or written in the open project — an import, an agent's write, a folder
 * changed outside the editor —, settled as the opening settles them if it is of version 1, its
 * scene open in the editor taking its player too. The files that come while one settlement runs
 * are settled together after it: an import's scenes are walked once or twice, not once a file.
 */
export function settleSequenceFile(
  fs: FileSystem,
  path: string,
  project: SettledProject,
): Promise<void> {
  const queue = cachedOn(queues, fs, (): Queue => ({ waiting: new Set(), running: null }))
  queue.waiting.add(normalizePath(path))
  queue.running ??= drain(fs, project, queue)
  return queue.running
}

async function drain(fs: FileSystem, project: SettledProject, queue: Queue): Promise<void> {
  try {
    while (queue.waiting.size) {
      const paths = [...queue.waiting]
      queue.waiting.clear()
      await settleFiles(
        fs,
        project,
        async () => paths,
        () => scenePaths(fs),
        true,
      )
    }
  } finally {
    queue.running = null
  }
}
