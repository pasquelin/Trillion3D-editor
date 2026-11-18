import { uiFromPayload } from '@shared/domain/uiDocument'
import { cachedOn } from '@/engines/core/cachedOn'
import { newId } from '@/helpers/ids'
import { gameModeOf, type GameMode } from '@/model/gameMode'
import type { Level } from '@/model/level'
import {
  clickedSequences,
  pathsCitedBy,
  playedSequences,
  stagedSequences,
  wornMaterials,
  type GuiClick,
  type MapCheckFacts,
  type PlayedThen,
} from '@/model/mapCheck'
import { materialEditorState } from '@/model/materialMtlx'
import { readAvatar, spawnedAvatarFile } from '@/model/avatar'
import { avatarCapsuleOf, type CapsuleSize } from '@/model/avatarParts'
import type { EventThen, Sequence } from '@/model/sequence'
import { sequenceOf } from '@/model/sequenceFile'
import { isListedSequence, projectSequenceFinder } from '@/model/sequencePlayer'
import { projectFiles } from '@/project/untilFilesChange'
import { composeSequence } from '@/runtime/sequenceCompose'
import { flattened } from '@/runtime/ui/uiTree'
import { fileRevision } from '@/stores/project'
import { readText, type FileEntry, type FileSystem } from '@/vfs/types'
import { readDocument } from '@/model/documentNames'

type Indexed = { files: ReadonlySet<string>; entries: ReadonlyMap<string, FileEntry> }

/** The listing by path, built once per listing: every edit of the level asks again. */
const byPath = new WeakMap<readonly FileEntry[], Indexed>()

/** What a file was read for, and the stamp of the file it was read from. */
type Held<T> = { stamp: string; value: Promise<T> }

/**
 * What `read` answers of the file `entry`, kept while the file is as it was read: its size and date
 * on the disk (a change from outside), and the editor's own writes of it (`fileRevision`).
 */
function heldOf<T>(
  held: Map<string, Held<T>>,
  entry: FileEntry,
  read: () => Promise<T>,
): Promise<T> {
  const stamp = `${entry.size}|${entry.modified}|${fileRevision(entry.path)}`
  let one = held.get(entry.path)
  if (one?.stamp !== stamp) held.set(entry.path, (one = { stamp, value: read() }))
  return one.value
}

/**
 * What each material cites, each avatar's capsule, each sequence as read and what each interface's
 * buttons do when clicked, per project.
 */
const citedIn = new WeakMap<FileSystem, Map<string, Held<string[]>>>()
const capsulesIn = new WeakMap<FileSystem, Map<string, Held<CapsuleSize | undefined>>>()
const sequencesIn = new WeakMap<FileSystem, Map<string, Held<Sequence | null>>>()
const clicksIn = new WeakMap<FileSystem, Map<string, Held<GuiClick[]>>>()

async function citedBy(fs: FileSystem, path: string): Promise<string[]> {
  try {
    const state = materialEditorState(await readText(fs, path))
    return state === undefined ? [] : pathsCitedBy(state)
  } catch {
    // A material that does not read is the material editor's to say; it cites nothing here.
    return []
  }
}

/**
 * The buttons of the interface at `path` that do something themselves when clicked, read as the
 * game reads the interface (`uiFromPayload`); none of one it cannot show.
 */
async function clicksOf(fs: FileSystem, path: string): Promise<GuiClick[]> {
  try {
    const { document, trouble } = uiFromPayload(await readDocument(fs, path), newId)
    if (trouble) return []
    return flattened(document.root).flatMap(element =>
      element.type === 'button' && element.onClick
        ? [{ gui: path, elementId: element.id, elementName: element.name, click: element.onClick }]
        : [],
    )
  } catch {
    // The GUI editor says what does not read; the game shows none of it.
    return []
  }
}

/**
 * The sequence at `path` as the game reads it (`sequenceOf`); null for one the game cannot play,
 * whose events never fire.
 */
async function sequenceRead(fs: FileSystem, path: string): Promise<Sequence | null> {
  try {
    return sequenceOf(await readDocument(fs, path))
  } catch {
    // The Sequence editor says what does not read; the game leaves it out.
    return null
  }
}

/**
 * Each sequence of the game the scene may play, by path, read as the game reads it: those `named`
 * (`playedSequences`), found as the game finds one by a name among its files — those the Sequence
 * Players play (`staged`, `stagedSequences`) first; a player's own name names a sequence of
 * `named` —, the game mode's start sequence `opening`, found among the project's alone
 * (`projectSequenceFinder`), each they nest and each their events play next, a round at a time. A
 * sequence of the game nothing of the scene or of its start leads to is never read.
 */
async function sequencesRead(
  fs: FileSystem,
  entries: ReadonlyMap<string, FileEntry>,
  named: readonly string[],
  staged: readonly string[],
  opening: string | undefined,
): Promise<Map<string, Sequence>> {
  const held = cachedOn(sequencesIn, fs, () => new Map<string, Held<Sequence | null>>())
  const find = projectSequenceFinder([
    ...staged.filter(path => entries.has(path)),
    ...entries.keys(),
  ])
  const tried = new Set<string>()
  const read = new Map<string, Sequence>()
  const start = opening ? projectSequenceFinder(entries.keys())(opening) : null
  const first = named.flatMap(name => find(name) ?? [])
  for (let next = start ? [...first, start] : first; next.length > 0;) {
    const round = await Promise.all(
      [...new Set(next)].flatMap(path => {
        const entry = entries.get(path)
        if (!entry || tried.has(path) || !isListedSequence(path)) return []
        tried.add(path)
        const sequence = heldOf(held, entry, () => sequenceRead(fs, path))
        return [sequence.then((one): [string, Sequence | null] => [path, one])]
      }),
    )
    next = []
    for (const [path, sequence] of round) {
      if (!sequence) continue
      read.set(path, sequence)
      // What it nests is looked up by path, what its events play next by name, as the game does.
      next.push(...sequence.subs.map(sub => sub.path))
      for (const { then } of sequence.events) {
        const found = then?.kind === 'playSequence' && then.sequence ? find(then.sequence) : null
        if (found) next.push(found)
      }
    }
  }
  return read
}

/**
 * What the events do then as the game plays each sequence of `read`, by its path: its own, and
 * those of the sequences it nests that fire within their sections, as deep as the game nests them
 * (`composeSequence`), each once.
 */
function playedThens(read: ReadonlyMap<string, Sequence>): Map<string, PlayedThen[]> {
  // A nested event is a copy keeping its own event's `then`: what tells where it comes from.
  const origins = new Map<EventThen, PlayedThen>()
  for (const [sequence, { events }] of read)
    for (const { id: eventId, name: event, then } of events)
      if (then) origins.set(then, { sequence, eventId, event, then })
  const lookup = (path: string) => read.get(path) ?? null
  return new Map(
    [...read].map(([path, sequence]): [string, PlayedThen[]] => {
      const { events } = composeSequence(sequence, lookup, [path])
      const thens = events.flatMap(({ then }) => (then && origins.get(then)) || [])
      return [path, [...new Set(thens)]]
    }),
  )
}

/** The capsule of the avatar file `path` (`spawnedAvatarFile`); none for one unread. */
async function avatarCapsule(fs: FileSystem, path: string): Promise<CapsuleSize | undefined> {
  const avatar = await readAvatar(at => readDocument(fs, at), path)
  return avatar ? avatarCapsuleOf(avatar) : undefined
}

/**
 * What Map Check reads off the disk: every file of the project, what each material of `worn`
 * (`wornMaterials`) cites, read from the state a move rewrites (`materialEditorState`): the paths
 * checked are the paths a move would follow; the capsule of the avatar the scene spawns; what the
 * buttons of the interfaces `gui` the scene shows (`gameModeOf(…).gui`) do when clicked; and what
 * the events do then as the game plays each sequence of `played` (`playedSequences`), those the
 * clicks play and the game mode's start sequence `opening` (its `sequence`), what they nest and
 * what they play next, a name found first among those the players play (`staged`).
 */
export async function mapCheckFacts(
  fs: FileSystem,
  worn: readonly string[],
  avatar: string | undefined,
  played: readonly string[],
  staged: readonly string[],
  opening?: string,
  gui: readonly string[] = [],
): Promise<MapCheckFacts> {
  const listing = await projectFiles(fs)
  const { files, entries } = cachedOn(byPath, listing, () => ({
    files: new Set(listing.map(one => one.path)),
    entries: new Map(listing.map(one => [one.path, one])),
  }))
  const cited = cachedOn(citedIn, fs, () => new Map<string, Held<string[]>>())
  const capsules = cachedOn(capsulesIn, fs, () => new Map<string, Held<CapsuleSize | undefined>>())
  const body = avatar ? entries.get(avatar) : undefined
  const shown = cachedOn(clicksIn, fs, () => new Map<string, Held<GuiClick[]>>())
  const clicked = Promise.all(
    // A scene naming one interface twice shows it once.
    [...new Set(gui)].flatMap(path => {
      const entry = entries.get(path)
      return entry ? [heldOf(shown, entry, () => clicksOf(fs, path))] : []
    }),
  ).then(each => each.flat())
  const [read, capsule, clicks, sequences] = await Promise.all([
    Promise.all(
      worn.flatMap(path => {
        const entry = entries.get(path)
        if (!entry) return []
        const paths = heldOf(cited, entry, () => citedBy(fs, path))
        return [paths.then((held): [string, string[]] => [path, held])]
      }),
    ),
    body ? heldOf(capsules, body, () => avatarCapsule(fs, body.path)) : undefined,
    clicked,
    clicked.then(clicks =>
      sequencesRead(fs, entries, [...played, ...clickedSequences(clicks)], staged, opening).then(
        playedThens,
      ),
    ),
  ])
  return { files, materials: new Map(read), capsule, clicks, sequences }
}

/**
 * What of the scene `level` Map Check reads the disk for, its project's game mode `game` with it:
 * the arguments `mapCheckFacts` takes after the files, as `level.check` and the Problems panel
 * give them alike.
 */
export function mapCheckReads(level: Level, game: GameMode | undefined) {
  const mode = gameModeOf(game, level.settings)
  return {
    worn: wornMaterials(level),
    avatar: spawnedAvatarFile(mode.player),
    played: playedSequences(level, game?.startSequence),
    staged: stagedSequences(level),
    opening: game?.startSequence?.sequence,
    gui: mode.gui,
  }
}
