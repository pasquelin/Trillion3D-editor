import type { PathChange } from '@shared/domain/fileOp'
import { foldForFileName, isSameFileName, trashStamp } from '@shared/domain/fileName'
import { companionPlans, type CompanionChange } from '@shared/domain/companions'
import { isAtOrUnder, isUnder } from '@shared/domain/folder'
import { PENDING_FILES_FILE } from '@shared/domain/project'
import { inBatches } from '@shared/collections'
import { messageOf } from '@shared/guards'
import { kept } from '@/helpers/format'
import { TRASH } from '@/model/project'
import { keyedQueue } from '@/helpers/keyedQueue'
import {
  basename,
  copyPath,
  dirname,
  joinPath,
  walkEntries,
  walkFiles,
  type FileSystem,
} from '@/vfs/types'
import { appendMoves, applyJournal, clearJournal } from './fileJournal'
import { followStoredPaths } from './storedPaths'

/**
 * AI Desktop Studio's file gestures (`main/project/fileOps.ts`), the one way a file of the editor
 * moves — a rename, a drag in the Content Browser, an agent's `files.move`, the trash and back, the
 * layout migration. `apply` makes each move and `follow` hands what moved to `pathsChanged` —
 * here every document that stores a path (`storedPaths.ts`) — then takes the journal away.
 *
 * The store is the one difference. ADS's `folder.move` is a `rename`; neither OPFS nor a picked
 * folder has one, so a file moves as a copy read back and compared before its original goes, and
 * the journal is written before the first copy, so whatever stops the move, the next opening
 * finishes it (`fileJournal.ts`).
 */

/** What `pathsChanged` is handed, and what it answers: the documents it rewrote. */
type PathsChanged = (fs: FileSystem, changes: readonly PathChange[]) => Promise<readonly string[]>

export type MoveOutcome = {
  /** The moves made whole, as they were asked. */
  done: PathChange[]
  /** What did not move, and why: the files a folder could not take with it among them. */
  failed: { path: string; error: string }[]
  /** What the documents followed: `done`, and the files of a folder that moved only in part. */
  followed: PathChange[]
  /** The documents whose stored paths were rewritten. */
  rewritten: readonly string[]
}

/**
 * How many files are copied and checked at once: enough to keep the store busy, few enough that
 * the copies held in memory to compare stay small.
 */
const BATCH = 8

/**
 * Whether two files hold the same bytes: their lengths first, then four bytes a step where both
 * views fall on a word together. A model's folder runs to gigabytes, and the main thread waits.
 */
export function sameBytes(one: Uint8Array, other: Uint8Array): boolean {
  if (one.length !== other.length) return false
  let at = 0
  if (one.byteOffset % 4 === other.byteOffset % 4) {
    for (; at < one.length && (one.byteOffset + at) % 4 !== 0; at += 1)
      if (one[at] !== other[at]) return false
    const words = Math.floor((one.length - at) / 4)
    const left = new Uint32Array(one.buffer, one.byteOffset + at, words)
    const right = new Uint32Array(other.buffer, other.byteOffset + at, words)
    for (let word = 0; word < words; word += 1) if (left[word] !== right[word]) return false
    at += words * 4
  }
  for (; at < one.length; at += 1) if (one[at] !== other[at]) return false
  return true
}

/**
 * One file moved without trusting the store: copied, read back and compared, and only then
 * removed where it was. A destination already holding the very same bytes is the copy a stopped
 * move made; one holding OTHER bytes is never written over — but for an empty file where a full
 * one is going: the store makes the file when a write opens and fills it only when it closes, so
 * that is this move's own write, cut short. Written again, the browser's staged copy beside it
 * (`<name>.crswap`) is left alone: the new write takes it away, and removing it first makes the
 * store refuse the write (measured in Chrome's OPFS).
 */
async function moveFile(fs: FileSystem, { from, to }: PathChange): Promise<void> {
  const source = await fs.stat(from)
  if (source?.kind !== 'file') throw new Error(`Nothing at ${from}`)
  const bytes = await fs.read(from)
  // Changed while it was read: what was read is not the file, and must not replace it.
  if (bytes.byteLength !== source.size) throw new Error(`${from} changed while it was moved`)
  const there = await fs.stat(to)
  const cut = there?.kind === 'file' && there.size === 0 && bytes.byteLength > 0
  if (there && !cut) {
    if (there.kind !== 'file' || !sameBytes(await fs.read(to), bytes))
      throw new Error(`${to} already exists`)
  } else {
    await fs.write(to, bytes)
    if (!sameBytes(await fs.read(to), bytes)) {
      await fs.remove(to)
      throw new Error(`${to} does not read back as ${from} was written; ${from} is kept`)
    }
  }
  await fs.remove(from)
}

/** One move asked, with the files it carries. */
type Unit = {
  change: PathChange
  /** The files to copy, at their place in the destination. */
  files: PathChange[]
  /** The folders holding nothing, laid down at the destination: an empty `Audio` is layout. */
  empty: string[]
  /** Whether the source was a folder, removed once nothing is left in it. */
  folder: boolean
  /** The files that reached the destination, followed alone when the whole could not move. */
  moved: PathChange[]
  /** Why the first file that could not move did not. */
  error: string | null
}

const unitFor = (change: PathChange): Unit => ({
  change,
  files: [],
  empty: [],
  folder: false,
  moved: [],
  error: null,
})

/** The moves of the batch made inside the folder `change` moves: a bulk rename's inner entries. */
const nestedIn = (change: PathChange, changes: readonly PathChange[]): PathChange[] =>
  changes.filter(other => isUnder(other.from, change.from))

async function unitOf(
  fs: FileSystem,
  change: PathChange,
  nested: readonly PathChange[],
): Promise<Unit> {
  const unit = unitFor(change)
  const source = await fs.stat(change.from)
  // Nothing left to carry: made already, by a session that stopped before following it, or by
  // ADS — or gone since, which leaves nothing to follow either (`followerOf` asks the destination).
  if (!source) return unit
  if (source.kind === 'file') return { ...unit, files: [change] }
  // What an inner move names is carried by that move alone, to where it takes it: carried here
  // too, it would leave from a path the other copy had already emptied.
  const inside = (await walkEntries(fs, change.from)).filter(
    entry => !nested.some(inner => isAtOrUnder(entry.path, inner.from)),
  )
  const toOf = (path: string) => `${change.to}${path.slice(change.from.length)}`
  const parents = new Set(inside.map(entry => dirname(entry.path)))
  const folders = [change.from, ...inside.filter(e => e.kind === 'folder').map(e => e.path)]
  return {
    ...unit,
    folder: true,
    files: inside.filter(e => e.kind === 'file').map(e => ({ from: e.path, to: toOf(e.path) })),
    empty: folders.filter(path => !parents.has(path)).map(toOf),
  }
}

/** Makes every move, a batch of files at a time; never throws over one file. */
async function apply(fs: FileSystem, changes: readonly PathChange[]): Promise<Unit[]> {
  const units = await carry(
    fs,
    changes.filter(({ from, to }) => !isSameFileName(from, to)),
  )
  for (const change of changes) {
    // The same path both ways moves nothing: carried, the copy would be the file, then removed.
    if (change.from === change.to) units.push(unitFor(change))
    else if (isSameFileName(change.from, change.to)) units.push(await recase(fs, change))
  }
  return units
}

/**
 * Whether the store lists `path` under this very spelling, which `stat` cannot say: a store that
 * folds case answers it for `A.png` with the `a.png` it holds.
 */
async function listedAs(fs: FileSystem, path: string): Promise<boolean> {
  const parent = dirname(path)
  if ((await fs.stat(parent))?.kind !== 'folder') return false
  const name = basename(path).normalize('NFC')
  return (await fs.list(parent)).some(entry => entry.name.normalize('NFC') === name)
}

/**
 * A change of case — one file changing how it is spelled (ADS's `isSameFileName`). On a store
 * that folds case, a folder picked on APFS or NTFS, `A.png` IS `a.png`: nothing can be written
 * there before the file has left it, so it goes in two moves through a name of its own beside it,
 * each the ordinary copy read back. An opening that finishes the journal's line takes up where
 * this stopped: the first leg runs while the old spelling is still listed, the second while the
 * stop holds something. A store that lists both spellings tells them apart: there it is any move.
 */
async function recase(fs: FileSystem, change: PathChange): Promise<Unit> {
  const stop = joinPath(dirname(change.to), `.${basename(change.to)}.recase`)
  const [old, wanted, stopped] = await Promise.all([
    listedAs(fs, change.from),
    listedAs(fs, change.to),
    fs.stat(stop),
  ])
  if (old && wanted && !stopped) return carryOne(fs, change)
  const away = old ? await carryOne(fs, { from: change.from, to: stop }) : null
  const back = await carryOne(fs, { from: stop, to: change.to })
  // What cannot reach the new spelling goes back to the old: the journal is cleared after this
  // batch, and nothing would take it out of the stop again.
  const home = back.error ? await carryOne(fs, { from: stop, to: change.from }) : null
  const stuck = home?.error ? `; what could not go back waits in ${stop}` : ''
  const error = away?.error ?? (back.error ? `${back.error}${stuck}` : null)
  // Followed from the old spelling: the documents name it, never the stop.
  const moved = back.moved.map(file => ({
    from: `${change.from}${file.from.slice(stop.length)}`,
    to: file.to,
  }))
  return { ...unitFor(change), folder: back.folder, moved, error }
}

const carryOne = async (fs: FileSystem, change: PathChange): Promise<Unit> =>
  (await carry(fs, [change]))[0] ?? unitFor(change)

/** The moves of `changes`, none of which only changes case. */
async function carry(fs: FileSystem, changes: readonly PathChange[]): Promise<Unit[]> {
  const units = await Promise.all(
    changes.map(change => unitOf(fs, change, nestedIn(change, changes))),
  )
  for (const unit of units) for (const folder of unit.empty) await fs.mkdir(folder)

  const work = units.flatMap(unit => unit.files.map(file => ({ unit, file })))
  await inBatches(work, BATCH, async ({ unit, file }) => {
    try {
      await moveFile(fs, file)
      unit.moved.push(file)
    } catch (failure) {
      unit.error ??= `${file.from}: ${messageOf(failure)}`
    }
  })

  // The deepest first: an inner folder is emptied and gone before the one holding it is looked at.
  const deepestFirst = [...units].sort(
    (one, other) => other.change.from.length - one.change.from.length,
  )
  for (const unit of deepestFirst) {
    if (!unit.folder) continue
    if (!unit.error) {
      if (!(await walkFiles(fs, unit.change.from)).length) await fs.remove(unit.change.from)
      continue
    }
    // Half moved: followed by what really sits at the destination now, which an earlier session
    // that stopped may have taken there too — but for what an inner move took there.
    const nested = nestedIn(unit.change, changes)
    const landed = (await walkFiles(fs, unit.change.to)).filter(
      entry => !nested.some(inner => isAtOrUnder(entry.path, inner.to)),
    )
    const files = landed.map(entry => ({
      from: `${unit.change.from}${entry.path.slice(unit.change.to.length)}`,
      to: entry.path,
    }))
    const gone = await Promise.all(files.map(async file => !(await fs.stat(file.from))))
    unit.moved = files.filter((_, at) => gone[at])
  }
  return units
}

/**
 * The files an inner move could not take out of a folder that went whole: still where they were,
 * and followed there — the folder's own change would otherwise carry what names them away.
 */
function stayedIn(units: readonly Unit[], unit: Unit): PathChange[] {
  const { from } = unit.change
  if (!units.some(other => other.folder && !other.error && isUnder(from, other.change.from)))
    return []
  const moved = new Set(unit.moved.map(file => file.from))
  return unit.files.flatMap(file =>
    moved.has(file.from) ? [] : [{ from: file.from, to: file.from }],
  )
}

/** Hands what moved to `pathsChanged`, then takes the journal away: the documents agree. */
async function follow(
  fs: FileSystem,
  units: readonly Unit[],
  pathsChanged: PathsChanged,
): Promise<MoveOutcome> {
  const done = units.filter(unit => !unit.error).map(unit => unit.change)
  const followed = units.flatMap(unit =>
    unit.error ? [...unit.moved, ...stayedIn(units, unit)] : [unit.change],
  )
  // Asked even when nothing moved: the migration's follows the old layout's paths as well.
  const rewritten = await pathsChanged(fs, followed)
  await clearJournal(fs)
  const failed = units.flatMap(unit =>
    unit.error ? [{ path: unit.change.from, error: unit.error }] : [],
  )
  return { done, failed, followed, rewritten }
}

/** Whether something stands at a path: on the disk, or named already by a gesture under way. */
export type Standing = (path: string) => Promise<boolean>

/** What stands on the disk now. */
export const onDisk =
  (fs: FileSystem): Standing =>
  async path =>
    (await fs.stat(path)) !== null

/**
 * THE rule of a free place for a file and the files that go with it (`companionPlans`), read
 * by every gesture that lands one — a move, a copy, a restore, a picture saved: the first of
 * `places` something stands on. A file there is never written over, and a picture never lands
 * without its companions — a PNG beside someone else's `.ora`, or without its own, reopens with
 * the wrong layers, or flat.
 */
async function firstTaken(
  places: readonly string[],
  standing: Standing,
): Promise<string | undefined> {
  const taken = await Promise.all(places.map(standing))
  return places[taken.indexOf(true)]
}

/**
 * Whether a place is taken for a file and what lands beside it with it (`firstTaken`): what
 * `freePath` asks before it names a copy, a restore or a picture.
 */
export const takenWith =
  (standing: Standing, beside: (place: string) => Promise<readonly string[]>): Standing =>
  async place =>
    (await firstTaken([place, ...(await beside(place))], standing)) !== undefined

/** A companion of a file: where it lands, whether it stands beside the file, and whether a build of
 *  an old scene stands where it lands (only a companion that replaces one can). */
type Plan = CompanionChange & { present: boolean; standing: boolean }

/**
 * What goes with `from` wherever it lands: each companion, named after the destination
 * (`companionPlans`), with whether it stands beside the file (`present`) and what stands where it
 * lands (`standing`, decided here, once). A folder carries its own. Each is looked for once,
 * however many destinations are tried — a copy asks `Wall 2.png`, then `Wall 3.png`…
 */
type Going = (to: string) => Promise<Plan[]>

export function goingWith(fs: FileSystem, from: string, gesture: 'move' | 'copy' = 'move'): Going {
  const files = new Map<string, Promise<boolean>>()
  const isFile = (path: string) =>
    kept(files, path, async () => (await fs.stat(path))?.kind === 'file')
  // A companion may be a folder (a scene's HLOD build): its own cache, for what is there at all.
  const present = new Map<string, Promise<boolean>>()
  const exists = (path: string) => kept(present, path, async () => (await fs.stat(path)) !== null)
  return async to => {
    const plans = companionPlans(from, to, gesture)
    if (!plans.length || !(await isFile(from))) return []
    return Promise.all(
      plans.map(async plan => {
        const [present, standing] = await Promise.all([
          exists(plan.from),
          // Not the file's own build on a store that folds case, nor one the file has none for: a
          // never-built scene renamed onto an old scene's name finds that build all the same.
          plan.replaces && !isSameFileName(plan.from, plan.to) && exists(plan.to),
        ])
        return { ...plan, present, standing }
      }),
    )
  }
}

/** The companions that go with the file: those standing beside it. */
const carried = (plans: readonly Plan[]): Plan[] => plans.filter(plan => plan.present)

/**
 * The companions that must find their place free: one that replaces what stands there (a build
 * left by an old scene) never clashes — it is trashed first (`withCompanions`).
 */
const clashing = (plans: readonly Plan[]): Plan[] => carried(plans).filter(plan => !plan.replaces)

/** A place taken for a file and what goes with it (`goingWith`), on the disk as it stands. */
export const takenFor = (fs: FileSystem, going: Going): Standing =>
  takenWith(onDisk(fs), async place => clashing(await going(place)).map(change => change.to))

/** Why nothing was done: a file stands at `place`, where the file or one going with it lands. */
function clashError(place: string, companions: readonly PathChange[], gesture: string): Error {
  const going = companions.find(companion => companion.to === place)
  return new Error(
    going
      ? `${place} already exists: ${going.from} goes with its picture and cannot land there, so nothing was ${gesture}`
      : `${place} already exists`,
  )
}

/**
 * `changes` with the files that go wherever one of them goes: each companion standing beside a
 * file of the batch is moved with it to the same name beside its destination. One the batch names
 * goes there too, whatever the batch said: a restore giving the picture a free name while its
 * layers file kept its own left the picture flat. One a folder of the batch holds is moved by
 * name all the same — the folder would carry it under its old name beside a renamed picture. The
 * whole batch is refused when one cannot land (`firstTaken`): on a file, or where another move of
 * the batch lands too. No move of a batch lands where another leaves — each gesture refuses a
 * place taken — so the disk is read as it is.
 */
async function withCompanions(
  fs: FileSystem,
  changes: readonly PathChange[],
): Promise<{ batch: PathChange[]; orphans: PathChange[] }> {
  // Each looked for at once: a batch of a hundred PNGs is a hundred stats, not a hundred turns.
  const plans = (
    await Promise.all(changes.map(({ from, to }) => (to ? goingWith(fs, from)(to) : [])))
  ).flat()
  const going = carried(plans)
  const led = changes.map(change => going.find(one => one.from === change.from) ?? change)
  const companions = going.filter(one => !changes.some(change => change.from === one.from))
  const plain = (change: PathChange): PathChange => ({ from: change.from, to: change.to })
  const batch = [...led, ...companions].map(plain)
  // A build of an old scene standing where this scene's lands goes to the trash first, never in
  // the way (and never a « goes with its picture » refusal).
  const stamp = trashStamp(new Date())
  const orphans = plans
    .filter(plan => plan.standing && !changes.some(change => change.from === plan.from))
    .map(plan => ({ from: plan.to, to: joinPath(TRASH, stamp, plan.to) }))
  // A change of case lands on the file itself.
  const landing = [
    ...clashing(companions),
    ...led.filter((change, at) => change.to !== changes[at]?.to),
  ].filter(({ from, to }) => !isSameFileName(from, to))
  const landsTwice = (path: string) =>
    batch.filter(({ to }) => foldForFileName(to) === foldForFileName(path)).length > 1
  const clash = await firstTaken(
    landing.map(({ to }) => to),
    async path => landsTwice(path) || (await onDisk(fs)(path)),
  )
  if (clash !== undefined) throw clashError(clash, landing, 'moved')
  return { batch, orphans }
}

/**
 * A file copied with what goes with it (`going`, the one a free name was looked for with), each
 * laid beside the copy under its name; refused, nothing copied, when one would land on a file
 * already there (`firstTaken`). A folder carries its own.
 */
export async function copyWithCompanions(
  fs: FileSystem,
  from: string,
  to: string,
  going: Going,
): Promise<void> {
  const companions = carried(await going(to))
  const clash = await firstTaken(
    [to, ...clashing(companions).map(companion => companion.to)],
    onDisk(fs),
  )
  if (clash !== undefined) throw clashError(clash, companions, 'copied')
  await copyPath(fs, from, to)
  await Promise.all(companions.map(companion => copyPath(fs, companion.from, companion.to)))
}

const beforeMoves = new Set<(changes: readonly PathChange[]) => void | Promise<void>>()

/**
 * Hears every batch of moves, the companions in it, before it is made; the move waits for what a
 * listener returns: what runs on a file stops first.
 */
export function onBeforeMove(
  listener: (changes: readonly PathChange[]) => void | Promise<void>,
): () => void {
  beforeMoves.add(listener)
  return () => void beforeMoves.delete(listener)
}

const batches = keyedQueue()

/**
 * One batch at a time: the journal is one file, and a batch clearing it under another's lines
 * would leave that one with nothing to finish it.
 */
const inTurn = <T>(work: () => Promise<T>): Promise<T> => batches(PENDING_FILES_FILE, work)

/**
 * THE move: `changes` written down, made, and followed by every document — ADS's `run`. A partial
 * result is the ordinary one: a file that cannot move stays where it was, and says why. The files
 * that travel with one of them go too (`withCompanions`).
 */
export function moveFiles(
  fs: FileSystem,
  changes: readonly PathChange[],
  pathsChanged: PathsChanged = followStoredPaths,
): Promise<MoveOutcome> {
  return inTurn(async () => {
    const { batch, orphans } = await withCompanions(fs, changes)
    // Told first: a build of a scene on its way out must stop, or it would write its old folder.
    await Promise.all([...beforeMoves].map(listener => listener(batch)))
    // One journal and one follow for all; the orphans first, so the builds land where they left.
    await appendMoves(fs, [...orphans, ...batch])
    const trashed = await apply(fs, orphans)
    return follow(fs, [...trashed, ...(await apply(fs, batch))], pathsChanged)
  })
}

/**
 * Finishes the moves a session did not, as the project opens — ADS's `applyJournal` — and answers
 * how many it caught up on, and what it could not finish. The documents follow as they would have.
 */
export function finishMoves(
  fs: FileSystem,
): Promise<{ finished: number; failed: MoveOutcome['failed'] }> {
  return inTurn(async () => {
    let failed: MoveOutcome['failed'] = []
    const finished = await applyJournal(fs, async moves => {
      failed = (await follow(fs, await apply(fs, moves), followStoredPaths)).failed
    })
    return { finished, failed }
  })
}
