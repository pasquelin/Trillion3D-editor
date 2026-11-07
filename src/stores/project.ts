import { create } from 'zustand'
import { isUnder } from '@shared/domain/folder'
import { folderForRole, type RoleFolders } from '@shared/domain/folderRole'
import { THUMBNAILS_FOLDER } from '@shared/domain/project'
import { listeners } from '@/helpers/listeners'
import { followSkyboxFolder, type Project } from '@/model/project'
import { normalizePath, type FileSystem, type StorageKind } from '@/vfs/types'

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
   * False until the last project has been reopened or found missing (`restoreLastProject`): until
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

/** The open project's files, or a refusal agents and menus can read. */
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

/**
 * What a failed read or write of a project's machine files answers instead: `none` — except long
 * work's guard refusing it (`ProjectChanged`), its project no longer the open one, which is passed
 * on: read as nothing, that project would seem to hold nothing, and written back, nothing would
 * replace what it really holds.
 */
export function unlessRefused<T>(none: T): (error: unknown) => T {
  return error => {
    if (error instanceof ProjectChanged) throw error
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
 * Told each time the open project's files change hands — another project, none, or the same one
 * opened again: what a cache of one opening's files drops.
 */
export const onProjectChange = (listener: () => void): (() => void) =>
  useProjectStore.subscribe((state, previous) => {
    if (state.fs !== previous.fs) listener()
  })

/**
 * How many times the editor wrote each file, for the asset URLs (`projectUrl`): a file's URL
 * changes when that file does. Stamped with `filesRevision`, one write anywhere sent every model
 * and texture to be fetched, decoded and uploaded again.
 */
const fileWrites = new Map<string, number>()

export const fileRevision = (path: string): number => fileWrites.get(normalizePath(path)) ?? 0

/** One change the editor made to the project's files, by path. */
export type FileChange = { path: string; kind: 'write' | 'mkdir' | 'remove' }

const changes = listeners<FileChange>()

/**
 * Told each change by its path, for a reader whose files are few among many: the Problems panel
 * has nothing to learn from the hundreds of files a compile writes.
 */
export const onFileChange = changes.on

const watched = new WeakSet<FileSystem>()

/** Whether every change of `fs` is told (`onFileChange`): what may be kept until one comes. */
export const isWatchedFileSystem = (fs: FileSystem): boolean => watched.has(fs)

/**
 * The file system the editor hands out: the store's own, with every change counted so the
 * panels that show files refresh. Wrapped once, when the project opens.
 */
export function watchedFileSystem(fs: FileSystem): FileSystem {
  const changed = (path: string, kind: FileChange['kind']) => {
    changes.emit({ path: normalizePath(path), kind })
    // A thumbnail is the browser's own drawing, in no list: counted, each one the grid draws
    // would have the grid list its folder, and the whole project's tree, again.
    if (isUnder(normalizePath(path), THUMBNAILS_FOLDER)) return
    useProjectStore.setState(state => ({ filesRevision: state.filesRevision + 1 }))
  }
  const wrapped: FileSystem = {
    ...fs,
    async write(path, data) {
      await fs.write(path, data)
      fileWrites.set(normalizePath(path), fileRevision(path) + 1)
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
