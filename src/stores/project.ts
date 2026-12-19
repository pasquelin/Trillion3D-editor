import { z } from 'zod'
import { create } from 'zustand'
import { isUnder } from '@shared/domain/folder'
import { folderForRole, type RoleFolders } from '@shared/domain/folderRole'
import { THUMBNAILS_FOLDER } from '@shared/domain/project'
import { listeners } from '@/helpers/listeners'
import { newId } from '@/model/factory'
import { orElse } from '@shared/promises'
import type { GameMode } from '@/model/gameMode'
import { followSkyboxFolder, type Project } from '@/model/project'
import { normalizePath, projectPathOf, type FileSystem, type StorageKind } from '@/vfs/types'

/** A project the editor knows, as the browser database keeps it (`vfs/database.ts`). */
export type ProjectRecord = {
  id: string
  name: string
  storage: StorageKind
  /** The picked folder, for `folder` projects: IndexedDB keeps the handle itself. */
  handle?: FileSystemDirectoryHandle
  created: number
  opened: number
}

type ProjectState = {
  record: ProjectRecord | null
  project: Project | null
  fs: FileSystem | null
  /**
   * Where each folder role of the open project was found, by the marker the folder carries
   * (`project/folderRoles.ts`). For drawing and for defaults: a write asks `folderFor`, which lays
   * a missing folder back down.
   */
  roles: RoleFolders
  /** Bumped on every file change the editor makes: the Content Browser re-reads on it. */
  filesRevision: number
  /**
   * False until the last project has been reopened or found missing (`restoreLastProject`), or
   * another project opened (`openRecord`, while that reopening is stuck): until
   * then `project: null` means « not asked yet », and a panel taking it for an answer would offer
   * to create a project to someone who already has one.
   */
  known: boolean
  /**
   * True from the moment a project is set here until its start scene is read (`openRecord`): its
   * centre, empty meanwhile, is not yet a project with nothing open.
   */
  opening: boolean
}

export const useProjectStore = create<ProjectState>(() => ({
  record: null,
  project: null,
  fs: null,
  roles: {},
  filesRevision: 0,
  known: false,
  opening: false,
}))

// `assetKindOf` reads a path alone, and a `.gltf` is a sky by the folder it sits in.
useProjectStore.subscribe((state, previous) => {
  if (state.roles !== previous.roles) followSkyboxFolder(folderForRole('skyboxes', state.roles))
})

const NO_PROJECT =
  'No project is open. Create one with project.create or open one with project.open.'

/**
 * The open project's files, or a refusal agents and menus can read. Work that writes after an
 * await takes them first, before that await: they are the project it was asked in, and a picker
 * or `making` given them refuses once another is open.
 */
export function projectFs(): FileSystem {
  const fs = useProjectStore.getState().fs
  if (!fs) throw new Error(NO_PROJECT)
  return fs
}

export const noProject = (): string | null =>
  useProjectStore.getState().fs ? null : 'No project is open'

/**
 * The project long work is for, taken as it starts (`aimAtProject`): its record's id, which each
 * opening of that project keeps, where its files are a new object every time (`watchedFileSystem`).
 */
export type ProjectAim = Pick<ProjectRecord, 'id' | 'storage'>

/** The open project, as long work starting now names it; refused as `projectFs` when none is. */
export function aimAtProject(): ProjectAim {
  const { record, fs } = useProjectStore.getState()
  if (!record || !fs) throw new Error(NO_PROJECT)
  return { id: record.id, storage: record.storage }
}

/** The open project as long work takes it (`aimAtProject`), with its name and its files. */
export type CurrentProject = { aim: ProjectAim; name: string; files: FileSystem }

/** The open project (`CurrentProject`), or `null` when none is. */
export function currentProject(): CurrentProject | null {
  const { record, fs } = useProjectStore.getState()
  return record && fs ? { aim: aimAtProject(), name: record.name, files: fs } : null
}

/** Whether `aim`'s project is the open one: still, or again once closed and opened back. */
export function isOpenProject(aim: ProjectAim): boolean {
  const { record, fs } = useProjectStore.getState()
  return fs !== null && record?.id === aim.id
}

/**
 * The project closed or changed while long work ran for it — a compile, a download, a generation
 * collected —: what that work had left to write is written neither there nor in the one now open.
 */
export class ProjectChanged extends Error {
  constructor(message = 'The project closed or changed meanwhile: nothing more was written') {
    super(message)
    this.name = 'ProjectChanged'
  }
}

/** Throws `error` again when it is a project's change: a catch's other answers are not for it. */
export function throwIfProjectChanged(error: unknown): void {
  if (error instanceof ProjectChanged) throw error
}

/** Refuses (`ProjectChanged`) once `files` are no longer the open project's. */
export function requireOpenProject(files: FileSystem): void {
  if (!holdsOpenProject(files)) throw new ProjectChanged()
}

/**
 * `path`, just written into `files`, taken back and refused (`ProjectChanged`) once they are no
 * longer the open project's: a document made for one project is held in none other.
 */
export async function takeBackUnlessOpen(files: FileSystem, path: string): Promise<void> {
  if (holdsOpenProject(files)) return
  await orElse(files.remove(path), undefined)
  throw new ProjectChanged()
}

/** The open project's id, or none. */
export const openProjectId = (): string | undefined => useProjectStore.getState().record?.id

/** The open project's game mode: what each of its scenes plays where it holds none of its own. */
export const openGameMode = (): GameMode | undefined => useProjectStore.getState().project?.game

export const useOpenGameMode = (): GameMode | undefined =>
  useProjectStore(state => state.project?.game)

/**
 * What a failed read or write of a project's machine files answers instead: `none` — except long
 * work's guard refusing it (`ProjectChanged`), its project no longer the open one, which is passed
 * on: read as nothing, that project would seem to hold nothing, and written back, nothing would
 * replace what it really holds.
 */
export function unlessRefused<T>(none: T): (error: unknown) => T {
  return error => {
    throwIfProjectChanged(error)
    return none
  }
}

/** The project each `writableWhileOpen` guard reads and writes for. */
const guardAims = new WeakMap<FileSystem, ProjectAim>()

/**
 * The files of `aim`'s project as long work reads and writes them: those of its opening in force at
 * each call, so a project closed and opened again takes the rest, through the wrapper its panels
 * listen to; refused (`ProjectChanged`, in `message` when given) while another project, or none,
 * is open. Its users' alone: the editor's other writers are not held to it.
 */
export function writableWhileOpen(aim: ProjectAim, message?: string): FileSystem {
  const files = (): FileSystem => {
    const { fs } = useProjectStore.getState()
    if (!fs || !isOpenProject(aim)) throw new ProjectChanged(message)
    return fs
  }
  const guard: FileSystem = {
    storage: aim.storage,
    list: async dir => files().list(dir),
    stat: async path => files().stat(path),
    read: async path => files().read(path),
    write: async (path, data) => files().write(path, data),
    mkdir: async path => files().mkdir(path),
    remove: async path => files().remove(path),
  }
  guardAims.set(guard, aim)
  return guard
}

/**
 * Whether `fs` holds the open project's files: what a store of the open project's state may keep a
 * read or a write of. Two cases, for the two kinds of files its callers are handed:
 * - a guard (`writableWhileOpen`), long work's: by its project's record id, so the same project
 *   opened again meanwhile still holds, as the guard itself reads and writes there;
 * - any other files, the `projectFs()` its callers default to: by identity with the store's, as
 *   they read and write the one opening they were taken from. The default is no guard: a guard
 *   aims at a record, and files set in the store with none, as the suites set theirs, would refuse.
 */
export function holdsOpenProject(fs: FileSystem): boolean {
  const aim = guardAims.get(fs)
  return aim ? isOpenProject(aim) : fs === useProjectStore.getState().fs
}

/**
 * A read of `path` from `fs` from here on: whether that project is still the open one, and whether
 * no change of the file was told since — what it read is an older copy otherwise.
 */
export function readStart(path: string, fs: FileSystem | null = useProjectStore.getState().fs) {
  const revision = fileRevision(path)
  return {
    revision,
    // None open when it started, none open still: a read of no project ends as it read.
    sameProject: () =>
      fs === null ? useProjectStore.getState().fs === null : holdsOpenProject(fs),
    unchanged: () => fileRevision(path) === revision,
  }
}

/**
 * Told each time the open project's files change hands — another project, none, or the same one
 * opened again: what a cache of one opening's files drops.
 */
export const onProjectChange = (listener: () => void): (() => void) =>
  useProjectStore.subscribe((state, previous) => {
    if (state.fs !== previous.fs) listener()
  })

/**
 * Told each time another project, or none, becomes the open one (`openProjectId`) — not when the
 * same one is opened again: what is shown of a project stays its own.
 */
export const onOpenProjectChange = (listener: () => void): (() => void) =>
  useProjectStore.subscribe((state, previous) => {
    if (state.record?.id !== previous.record?.id) listener()
  })

/**
 * How many times the editor wrote or removed each file, for the asset URLs (`projectUrl`) and the
 * reads that must not hold an old copy (`readHeld`): a file's revision changes when that file does,
 * or a folder holding it goes. Stamped with `filesRevision`, one write anywhere sent every model
 * and texture to be fetched, decoded and uploaded again.
 */
const fileWrites = new Map<string, number>()

/** How many times each path was removed, file or folder: a folder's counts for all under it. */
const removals = new Map<string, number>()

export function fileRevision(path: string): number {
  const clean = normalizePath(path)
  let revision = fileWrites.get(clean) ?? 0
  // Read for every asset URL: the folders above are walked only once something was removed.
  if (removals.size)
    for (let at = clean.length; at > 0; at = clean.lastIndexOf('/', at - 1))
      revision += removals.get(clean.slice(0, at)) ?? 0
  return revision
}

/** One change the editor made to the project's files, by path. */
const FileChangeKind = z.enum(['write', 'mkdir', 'remove'])
export type FileChange = { path: string; kind: z.infer<typeof FileChangeKind> }

const changes = listeners<FileChange>()

/**
 * Told each change by its path, for a reader whose files are few among many: the Problems panel
 * has nothing to learn from the hundreds of files a compile writes.
 */
export const onFileChange = changes.on

const watched = new WeakSet<FileSystem>()

/** Whether every change of `fs` is told (`onFileChange`): what may be kept until one comes. */
export const isWatchedFileSystem = (fs: FileSystem): boolean => watched.has(fs)

/** How many `listedOnce` tasks run, and whether a change came meanwhile. */
let batching = 0
let unlisted = false

const listAgain = () => {
  if (batching > 0) unlisted = true
  else useProjectStore.setState(state => ({ filesRevision: state.filesRevision + 1 }))
}

/**
 * `task`, its writes each told as they land, and the project listed again once, as it ends: a
 * settlement writing its scenes and sequences one by one would have every panel list the project
 * again at each.
 */
export async function listedOnce<T>(task: () => Promise<T>): Promise<T> {
  batching += 1
  try {
    return await task()
  } finally {
    batching -= 1
    if (batching === 0 && unlisted) {
      unlisted = false
      listAgain()
    }
  }
}

/** Another tab's changes, many a second through a drag there: listed again here once a frame. */
let listing: ReturnType<typeof setTimeout> | null = null
const listAgainSoon = () => {
  listing ??= setTimeout(() => {
    listing = null
    listAgain()
  }, 16)
}
// Heard of the project left: the one opened lists its own files as it opens.
onProjectChange(() => {
  if (listing !== null) clearTimeout(listing)
  listing = null
})

/**
 * A thumbnail is each tab's own drawing, in no list: counted, each one the grid draws would have
 * the grid list its folder, and the whole project's tree, again; told, every tab would draw it.
 */
const ownDrawing = (path: string): boolean => isUnder(path, THUMBNAILS_FOLDER)

/** A change of the open project's files, this tab's or another's: counted, told, listed again. */
function noteChange(
  path: string,
  kind: FileChange['kind'],
  { remote = false, open = true }: { remote?: boolean; open?: boolean } = {},
): string {
  const clean = normalizePath(path)
  // Counted whatever project is open: the counts outlive it, and an asset URL must never come back
  // to an older revision of a file once its project opens again.
  const counted = kind === 'write' ? fileWrites : kind === 'remove' ? removals : null
  counted?.set(clean, (counted.get(clean) ?? 0) + 1)
  // Told and listed in the project open only: the last one's listeners are gone.
  if (!open) return clean
  changes.emit({ path: clean, kind })
  if (!ownDrawing(clean)) (remote ? listAgainSoon : listAgain)()
  return clean
}

/** One tab's change of a project's files, as the others hear it. */
const SharedChange = z.object({
  project: z.string(),
  // One a tab of another make may send, climbing above the project, is no file here.
  path: z.string().refine(path => projectPathOf(path) !== null),
  kind: FileChangeKind,
})

/** How a path is held for a document (`documentPaths`): for a pick's while, or while it is made. */
const HoldKind = z.enum(['pick', 'making'])
export type Hold = z.infer<typeof HoldKind>

/** A path another tab (`tab`) holds for a document it makes, or lets go (`hold` none). */
const SharedClaim = z.object({
  project: z.string(),
  tab: z.string(),
  claim: z.string(),
  hold: HoldKind.nullable(),
})

/** A tab that joins a project asking the others what they hold of it: told once, it was missed. */
const SharedAsk = z.object({ project: z.string(), ask: z.literal('holds') })

/**
 * Actors a tab added to a scene file of the project outside any edit — the Sequence Players a
 * settlement places —: a tab holding that scene open takes them in, or its next save drops them.
 */
const SharedActors = z.object({
  project: z.string(),
  scene: z.string().refine(path => projectPathOf(path) !== null),
  actors: z.array(z.unknown()),
})
type SceneActors = Omit<z.infer<typeof SharedActors>, 'project'>

/** This tab, as the others tell it apart: each tab's hold is its own. */
// Not `crypto.randomUUID`, which a page served without TLS lacks: an id told apart is enough.
const TAB = newId('tab')
type Claim = z.infer<typeof SharedClaim>
const claims = listeners<Claim>()
const asks = listeners()
const added = listeners<SceneActors>()

/** What the tabs tell each other, read once. */
const Shared = z.union([SharedChange, SharedClaim, SharedAsk, SharedActors])

/**
 * The channel the editor's tabs tell each other their changes on: one project's files are every
 * tab's (OPFS, or one folder picked), and a tab holding a file another rewrote would show it, and
 * save it back, as it was. None where the browser has no such channel.
 */
const FILES_CHANNEL = 'trillion3d.files'
let tabs: BroadcastChannel | null = null

/** Listens to the other tabs, once: their changes and holds of the open project are heard here. */
function hearOtherTabs(): void {
  if (tabs || typeof BroadcastChannel === 'undefined') return
  tabs = new BroadcastChannel(FILES_CHANNEL)
  tabs.addEventListener('message', ({ data }: MessageEvent<unknown>) => {
    const read = Shared.safeParse(data)
    // Another project's, or one this tab no longer has open: nothing here to refresh.
    if (!read.success || read.data.project !== openProjectId()) return
    if ('ask' in read.data) asks.emit()
    else if ('claim' in read.data) claims.emit(read.data)
    else if ('actors' in read.data) added.emit(read.data)
    else noteChange(read.data.path, read.data.kind, { remote: true })
  })
}

/** Told each path another tab of the open project holds or lets go. */
export const onTabClaim = claims.on

/** Told when a tab joining the open project asks what this one holds of it. */
export const onTabsAsk = asks.on

/** Told the actors another tab added to a scene file of the open project outside any edit. */
export const onTabsSceneActors = added.on

type Told =
  Omit<Claim, 'project'> | Omit<z.infer<typeof SharedAsk>, 'project'> | FileChange | SceneActors

/** Posts `told` to the other tabs of `project`; to none when no project is named. */
function tellTabs(project: string | undefined, told: Told): void {
  if (project !== undefined) tabs?.postMessage({ project, ...told })
}

/** Tells the other tabs of `project` (the open one) how `path` is held, or that it is let go. */
export function tellTabsClaim(path: string, hold: Hold | null, project = openProjectId()): void {
  tellTabs(project, { tab: TAB, claim: path, hold })
}

/** Asks the other tabs of the open project what they hold of it: they answer as `onTabClaim`. */
export function askTabsHolds(): void {
  tellTabs(openProjectId(), { ask: 'holds' })
}

/** Tells the other tabs of `project` the actors added to its scene file `scene` by no edit. */
export function tellTabsSceneActors(
  project: string,
  scene: string,
  actors: readonly unknown[],
): void {
  tellTabs(project, { scene, actors: [...actors] })
}

/**
 * The file system the editor hands out: the store's own, with every change counted so the
 * panels that show files refresh, and told to the other tabs open on the project `aim` names.
 * Wrapped once, when the project opens.
 */
export function watchedFileSystem(fs: FileSystem, aim?: ProjectAim): FileSystem {
  // Heard from the opening on: a tab that only reads must still learn what the others write.
  if (aim !== undefined) hearOtherTabs()
  const changed = (path: string, kind: FileChange['kind']) => {
    // The files of a project no longer open are still told to its other tabs, which hold it.
    const open = aim === undefined || isOpenProject(aim)
    const clean = noteChange(path, kind, { open })
    if (!ownDrawing(clean)) tellTabs(aim?.id, { path: clean, kind })
  }
  const wrapped: FileSystem = {
    ...fs,
    async write(path, data) {
      await fs.write(path, data)
      changed(path, 'write')
    },
    async mkdir(path) {
      await fs.mkdir(path)
      changed(path, 'mkdir')
    },
    async remove(path) {
      await fs.remove(path)
      changed(path, 'remove')
    },
  }
  watched.add(wrapped)
  return wrapped
}
