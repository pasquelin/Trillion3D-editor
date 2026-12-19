import { create } from 'zustand'
import type { RoleFolders } from '@shared/domain/folderRole'
import { messageOf } from '@shared/guards'
import { orElse } from '@shared/promises'
import { i18n } from '@/i18n/i18n'
import { withModuleWords } from '@/engine/projectModules'
import { mergedInto } from '@/model/engineFields'
import { newId } from '@/model/factory'
import { patchedGameMode, type GameModePatch } from '@/model/gameMode'
import { manifestPathIn, PROJECT_FILE, Project, safeFileName } from '@/model/project'
import { writeLog } from '@/stores/editor'
import { clearPlaySave } from '@/runtime/gameSave'
import { releaseGeometry } from '@/runtime/geometryBlocks'
import { closeLevelDocuments } from '@/stores/level'
import {
  openProjectId,
  useProjectStore,
  watchedFileSystem,
  type ProjectRecord,
} from '@/stores/project'
import { MAIN, requireTemplate, templateById, TEMPLATES } from '@/templates/templates'
import { STORES, dbAll, dbDelete, dbGet, dbPut } from '@/vfs/database'
import {
  ensureFolderAccess,
  handleFileSystem,
  opfsRoot,
  persistStorage,
  pickFolder,
} from '@/vfs/handleFs'
import { isGone, writeJson, type FileSystem, type StorageKind } from '@/vfs/types'
import { readDocument } from '@/model/documentNames'
import { finishMoves } from './fileOps'
import { editJsonFile } from './jsonFile'
import { settleGameMode } from './gameModeMigration'
import { settleParts } from './partsMigration'
import { settleAvatars } from './avatarMigration'
import { forgetScene, rememberedScene } from './lastScene'
import { migrateProjectLayout } from './layoutMigration'
import { forgetRecentDocuments } from './recentDocuments'
import { settleSequencePlayers } from './sequenceMigration'
import { openLevelFile, type Leave } from './levelFiles'
import { readRoles, settleRoleFolders } from './roleFolders'
import { copyTemplateAssets } from './templateAssets'

/**
 * Projects: where they live, how they open. A project in the browser's private storage lives
 * under `projects/<id>/` of OPFS; a project on disk lives in the folder the user picked, whose
 * handle IndexedDB keeps so it reopens after a reload (the browser asks permission again).
 */

const OPFS_PROJECTS = 'projects'

/**
 * Newest CREATED first, as ADS's `projectsByCreation` reads its shelf: the order of the last
 * opening reshuffles at every opening, and in a list or a menu the row under the pointer must be
 * the row that was aimed at.
 */
export async function listProjects(): Promise<ProjectRecord[]> {
  const records = await dbAll<ProjectRecord>(STORES.projects)
  return records.sort((a, b) => b.created - a.created || a.name.localeCompare(b.name))
}

/** The projects as the lists offer them; `null` until the browser's database has answered. */
export const useKnownRecords = create<{ records: readonly ProjectRecord[] | null }>(() => ({
  records: null,
}))

let lastListing = 0

/** Reads the list again: a write here has changed it, or another tab may have. */
export async function relistProjects(): Promise<void> {
  lastListing += 1
  const mine = lastListing
  const records = await orElse(listProjects(), null)
  // A newer reading is on its way, and a failed one leaves the rows that were there.
  if (records && mine === lastListing) useKnownRecords.setState({ records })
}

/** A project's record written, and the lists told, whoever asked. */
async function fileRecord(record: ProjectRecord): Promise<void> {
  await dbPut(STORES.projects, record)
  void relistProjects()
}

/** A project this browser knows, or the refusal an agent reads. */
export async function knownProject(id: string): Promise<ProjectRecord> {
  const record = await dbGet<ProjectRecord>(STORES.projects, id)
  if (!record) throw new Error(`No project with id ${id}. Call project.list.`)
  return record
}

async function opfsProjectFolder(id: string, create: boolean): Promise<FileSystemDirectoryHandle> {
  const projects = await (await opfsRoot()).getDirectoryHandle(OPFS_PROJECTS, { create: true })
  return projects.getDirectoryHandle(id, { create })
}

export async function fileSystemOf(record: ProjectRecord): Promise<FileSystem> {
  if (record.storage === 'opfs')
    return handleFileSystem(await opfsProjectFolder(record.id, false), 'opfs')
  if (record.storage === 'folder' && record.handle) {
    if (!(await ensureFolderAccess(record.handle)))
      throw new Error(`The browser refused access to the folder of ${record.name}`)
    return handleFileSystem(record.handle, 'folder')
  }
  throw new Error(`Project ${record.name} has no storage this browser can open`)
}

/**
 * Writes a template's files into an empty project folder, laid out as ADS lays a new project:
 * one folder per role at the root, each carrying its marker.
 */
export async function writeTemplate(fs: FileSystem, project: Project): Promise<void> {
  const template = templateById(project.template) ?? TEMPLATES[0]
  if (!template) throw new Error('No project template is available')
  // Written as the template lays it: the opening that follows gives the project its game mode
  // from the start scene (`settleGameMode`), as it does a project of before game modes.
  await writeJson(fs, PROJECT_FILE, project)
  for (const [path, level] of Object.entries(template.levels())) await writeJson(fs, path, level)
  for (const [path, source] of Object.entries(template.scripts)) await fs.write(path, source)
  for (const [path, text] of Object.entries(template.files)) await fs.write(path, text)
  // The folders written into (`Scenes`, `Controls`…) are marked where they stand, and the other
  // roles' laid beside them, by the opening that follows (`settleRoleFolders`).
  await copyTemplateAssets(fs, template.assets)
}

export type NewProject = { name: string; template: string; storage: Exclude<StorageKind, 'memory'> }

/** The project made and opened; null when `leave` kept the open one. */
export async function createProject(
  { name, template, storage }: NewProject,
  leave: Leave,
): Promise<Project | null> {
  requireTemplate(template)
  // Only picked here: its new folder is made once nothing can call the creation off.
  const parent = storage === 'folder' ? await pickFolder() : null
  if (!(await leave())) return null
  const id = newId('p')
  const project: Project = {
    format: 't3d-project',
    version: 1,
    id,
    name: name.trim() || 'Untitled',
    description: '',
    startLevel: MAIN,
    created: Date.now(),
    template,
  }
  let record: ProjectRecord
  if (!parent) {
    await persistStorage()
    await opfsProjectFolder(id, true)
    record = { id, name: project.name, storage, created: project.created, opened: Date.now() }
  } else {
    const handle = await newFolder(parent, safeFileName(project.name))
    record = {
      id,
      name: project.name,
      storage,
      handle,
      created: project.created,
      opened: Date.now(),
    }
  }
  await writeTemplate(await fileSystemOf(record), project)
  await fileRecord(record)
  await openRecord(record)
  return project
}

/** A new folder in `parent`: `name`, or `name 2`, `name 3`… when taken — a template is never
 *  written over a folder that holds something already. */
async function newFolder(parent: FileSystemDirectoryHandle, name: string) {
  for (let n = 1; ; n += 1) {
    const candidate = n === 1 ? name : `${name} ${n}`
    try {
      await parent.getDirectoryHandle(candidate)
    } catch (error) {
      if (isGone(error)) return parent.getDirectoryHandle(candidate, { create: true })
      throw error
    }
  }
}

/** The project opened; null when `leave` kept the open one. */
export async function openProject(id: string, leave: Leave): Promise<Project | null> {
  const record = await knownProject(id)
  // A folder the browser no longer grants refuses here, before anything is settled.
  const store = await fileSystemOf(record)
  if (!(await leave())) return null
  return openRecord(record, store)
}

/**
 * Opens a project folder of the disk: one that holds a `.project.json` (`project.json` before).
 * Null when `leave` kept the open project.
 */
export async function openFolder(leave: Leave): Promise<Project | null> {
  const handle = await pickFolder()
  const fs = handleFileSystem(handle, 'folder')
  const manifest = await manifestPathIn(fs)
  if (!manifest)
    throw new Error('This folder holds no .project.json: pick a Trillion3D project folder')
  const project = Project.parse(await readDocument(fs, manifest))
  if (!(await leave())) return null
  const known = await dbGet<ProjectRecord>(STORES.projects, project.id)
  const record: ProjectRecord = {
    id: project.id,
    name: project.name,
    storage: 'folder',
    handle,
    created: known?.created ?? project.created,
    opened: Date.now(),
  }
  await fileRecord(record)
  return openRecord(record)
}

/**
 * Finishes the moves a session left half done, then moves a project of the old layout to
 * today's, and says so in the Output Log. A failure never keeps the project closed: what did not
 * move is still where its documents say, and the next opening tries again.
 */
async function settleFiles(fs: FileSystem, name: string): Promise<void> {
  const t = (key: string, options: Record<string, string | number>) => i18n.t(key, options)
  try {
    const { finished, failed } = await finishMoves(fs)
    if (finished)
      writeLog('info', 'project', t('project.log.movesFinished', { name, count: finished }))
    if (failed.length)
      writeLog(
        'warning',
        'project',
        t('project.log.movesStuck', { count: failed.length, error: failed[0]?.error ?? '' }),
        { detail: failed.map(({ path, error }) => `${path}: ${error}`).join('\n') },
      )
    const migration = await migrateProjectLayout(fs)
    if (!migration) return
    const detail = migration.moves.map(({ from, to }) => `${from} → ${to}`).join('\n')
    writeLog(
      'info',
      'project',
      t('project.log.migrated', {
        name,
        moved: migration.moves.length,
        rewritten: migration.rewritten.length,
      }),
      { detail: [detail, ...migration.rewritten.map(path => `✎ ${path}`)].join('\n') },
    )
    if (migration.stuck.length)
      writeLog(
        'warning',
        'project',
        t('project.log.migrationStuck', {
          count: migration.stuck.length,
          error: migration.error ?? '',
        }),
        { detail: migration.stuck.join('\n') },
      )
  } catch (error) {
    writeLog(
      'error',
      'project',
      t('project.log.migrationStuck', { count: '?', error: messageOf(error) }),
    )
  }
}

/**
 * Lays the role folders a project made before them lacks, and says so in the Output Log; answers
 * where the roles now stand, null when it failed. A failure never keeps the project closed: a
 * folder not laid is laid by the first file of its kind.
 */
async function settleRoles(fs: FileSystem, name: string): Promise<RoleFolders | null> {
  const t = (key: string, options: Record<string, string | number>) => i18n.t(key, options)
  try {
    const { laid, settled } = await settleRoleFolders(fs)
    if (laid.length)
      writeLog('info', 'project', t('project.log.foldersLaid', { name, folders: laid.join(', ') }))
    return settled
  } catch (error) {
    writeLog('error', 'project', t('project.log.foldersStuck', { error: messageOf(error) }))
    return null
  }
}

/** An opening another one came after: the project opened later stays, the earlier one stops. */
class OpenSuperseded extends Error {
  constructor() {
    super('Another project was opened or closed meanwhile: that one stays')
  }
}

/** Counts the openings and closings: each opening holds its number, outdated once this moves on. */
let openings = 0

/** `reached`: its files, when the caller already reached them before settling the open project.
 *  `wanted`: asked before the project is shown; false gives way (`OpenSuperseded`). An opening
 *  begun later, or a closing, stops this one at its next step, before it changes anything more. */
async function openRecord(
  record: ProjectRecord,
  reached?: FileSystem,
  wanted: () => boolean = () => true,
): Promise<Project> {
  const mine = ++openings
  const stillMine = (): void => {
    if (mine !== openings) throw new OpenSuperseded()
  }
  const store = reached ?? (await fileSystemOf(record))
  // On the store itself, wrapped after: an opening's moves are no edit of the project shown, and
  // counted, each file moved would have that project's panels read their listings again.
  await settleFiles(store, record.name)
  const settled = await settleRoles(store, record.name)
  const fs = watchedFileSystem(store, record)
  // The old name too: a manifest the migration could not move is still the project's.
  const manifest = (await manifestPathIn(fs)) ?? PROJECT_FILE
  const { project: moded, lifted } = await settleGameMode(
    store,
    manifest,
    Project.parse(await readDocument(fs, manifest)),
  )
  // Then each Player Start holding its avatar is made a mark, the avatar a file of the project: the
  // scenes the game mode has just lifted to this version are still laid as before avatars.
  const pawned = await settleAvatars(store, manifest, moded, lifted)
  // Then the arm's and the body's settings a game mode held go onto the avatar's parts.
  const project = await settleParts(store, manifest, pawned)
  // Read again, from the cache the settlements kept, when the avatars had no folder before them:
  // one `settleAvatars` laid is not in `settled`. Their own answer when even that fails.
  const roles =
    settled?.avatars !== undefined ? settled : await orElse(readRoles(store), settled ?? {})
  stillMine()
  if (!wanted()) throw new OpenSuperseded()
  const opened = { ...record, name: project.name, opened: Date.now() }
  await fileRecord(opened)
  stillMine()
  if (!wanted()) throw new OpenSuperseded()
  closeLevelDocuments()
  releaseGeometry()
  // A project shown answers the reopening's question too: the start screen and the panels
  // waiting on it (`known`) go on even when that reopening is stuck.
  useProjectStore.setState({
    record: opened,
    project,
    fs,
    roles,
    filesRevision: 0,
    known: true,
    opening: true,
  })
  try {
    // Then the sequences that held how they play are played by Sequence Players of their scenes,
    // before a scene opens: on the project open, found in the listing its panels share.
    await settleSequencePlayers(fs, { id: opened.id, name: project.name })
    stillMine()
    const scene = await editorStartOf(fs, project)
    stillMine()
    // Asked once the scene is read: an opening begun meanwhile keeps its own project's scene.
    if (scene) await openLevelFile(scene, () => Promise.resolve(mine === openings))
    stillMine()
  } finally {
    // Another project opened meanwhile is still opening: its own ending says so.
    if (useProjectStore.getState().fs === fs) useProjectStore.setState({ opening: false })
  }
  return project
}

/**
 * The scene the editor opens a project on: the one its settings name, else the last one open in
 * this browser, else the game's start — the first of them still there.
 */
async function editorStartOf(fs: FileSystem, project: Project): Promise<string | null> {
  for (const path of [project.editor?.startLevel, rememberedScene(project.id), project.startLevel])
    if (path && (await fs.stat(path))) return path
  return null
}

export function closeProject(): void {
  // An opening still on its way stops: the project closed stays closed.
  openings += 1
  closeLevelDocuments()
  releaseGeometry()
  useProjectStore.setState({ record: null, project: null, fs: null, roles: {}, opening: false })
}

/** Forgets a project; one in the browser's storage loses its files too. */
export async function deleteProject(record: ProjectRecord): Promise<void> {
  const { id } = record
  if (openProjectId() === id) closeProject()
  if (record.storage === 'opfs') {
    const projects = await (await opfsRoot()).getDirectoryHandle(OPFS_PROJECTS, { create: true })
    await projects.removeEntry(id, { recursive: true })
  }
  await dbDelete(STORES.projects, id)
  // What this browser kept for it beside its files: the scene it opens on, the documents opened
  // last, its Play's saved data.
  forgetScene(id)
  forgetRecentDocuments(id)
  clearPlaySave(id)
  void relistProjects()
}

/**
 * Drops a folder of the disk from the list, and only that: its files stay, and opening the folder
 * again puts it back — which is why ADS asks nothing first. The open project stays open, as ADS
 * leaves it. A project of the browser is refused: no folder could ever find it again.
 */
export async function forgetProject(id: string): Promise<ProjectRecord> {
  const record = await knownProject(id)
  if (record.storage === 'opfs')
    throw new Error(
      `${record.name} is stored in the browser: forgotten, nothing could find it again while its files kept their room. Delete it with project.delete.`,
    )
  await dbDelete(STORES.projects, id)
  void relistProjects()
  return record
}

/**
 * Gives a project a new name, open or not: its NAME, in the list and in its `.project.json`. ADS
 * moves the folder too, because it names a project by its folder; the editor files a project of
 * the browser under its id, and a folder of the disk could only be moved by a copy nothing
 * journals — so no folder changes.
 *
 * The open one goes through `updateProject`, which sets the store as the file lands: the header
 * follows at once, and nothing open is closed.
 */
export async function renameProject(id: string, typed: string): Promise<ProjectRecord> {
  const name = typed.trim()
  if (!name) throw new Error('A project needs a name: an empty one cannot be found in the list')
  const open = useProjectStore.getState().record
  if (open?.id === id) return { ...open, name: (await updateProject({ name })).name }

  const record = await knownProject(id)
  // For a folder of the disk, the browser may ask the person first: only a click can answer it.
  const fs = await fileSystemOf(record)
  const manifest = await manifestPathIn(fs)
  if (!manifest)
    throw new Error(`${record.name} holds no .project.json any more: nothing to rename`)
  await editJsonFile(manifest, current => ({ ...Project.parse(current), name }), { fs })
  const renamed = { ...record, name }
  await fileRecord(renamed)
  return renamed
}

/** A change of the open project: its game mode and editor block merged into the file's. */
type ProjectPatch = Partial<
  Pick<Project, 'name' | 'description' | 'startLevel' | 'engine' | 'compiler' | 'audio'>
> & {
  /** A field given null is its default again. */
  game?: GameModePatch
  /** `startLevel` null: the last scene opened in this browser again. */
  editor?: { autosaveSeconds?: number; startLevel?: string | null }
  /** Modules switched on or off by name, merged over the project's (`withModuleWords`). */
  modules?: Readonly<Record<string, boolean>>
}

/** Renames the open project (its record and its `.project.json`). */
export async function updateProject(patch: ProjectPatch): Promise<Project> {
  const { project, fs, record } = useProjectStore.getState()
  if (!project || !fs || !record) throw new Error('No project is open')
  let nextRecord = record
  // Over the file as the change before it left it: two changes made together both land.
  const next = await editJsonFile(
    PROJECT_FILE,
    current => {
      const filed = Project.safeParse(current)
      const base = filed.success ? filed.data : project
      const { game, editor, modules, ...fields } = patch
      return Project.parse({
        ...base,
        ...fields,
        ...(game && { game: patchedGameMode(base.game, game) }),
        ...(editor && { editor: mergedInto(base.editor, editor) }),
        ...(modules && { modules: withModuleWords(base.modules, modules) }),
      })
    },
    {
      fs,
      written: value => {
        const state = useProjectStore.getState()
        if (state.fs !== fs || !state.record) return
        nextRecord = { ...state.record, name: value.name }
        useProjectStore.setState({ project: value, record: nextRecord })
      },
    },
  )
  await fileRecord(nextRecord)
  return next
}

/** Registers and opens a project whose files are already written into a fresh OPFS folder. */
export async function adoptOpfsProject(id: string, project: Project): Promise<Project> {
  const record: ProjectRecord = {
    id,
    name: project.name,
    storage: 'opfs',
    created: project.created,
    opened: Date.now(),
  }
  await fileRecord(record)
  return openRecord(record)
}

/** A fresh, empty folder in the browser's storage, for an imported project. */
export async function freshOpfsProject(): Promise<{ id: string; fs: FileSystem }> {
  await persistStorage()
  const id = newId('p')
  return { id, fs: handleFileSystem(await opfsProjectFolder(id, true), 'opfs') }
}

/** Reopens the project used last: one in the browser's storage always; one on disk only if the
 *  browser still grants its folder without asking. */
export async function restoreLastProject(): Promise<void> {
  const [last] = (await listProjects()).sort((a, b) => b.opened - a.opened)
  if (!last || useProjectStore.getState().record) return
  if (last.storage === 'folder') {
    const granted = await (
      last.handle as
        | (FileSystemDirectoryHandle & {
            queryPermission?: (o: { mode: 'readwrite' }) => Promise<PermissionState>
          })
        | undefined
    )?.queryPermission?.({ mode: 'readwrite' }) // not in the DOM typings yet
    if (granted !== 'granted') return
  }
  // Slow to read, it may be passed by: the editor's way out, then a project opened or created.
  try {
    await openRecord(last, undefined, () => useProjectStore.getState().record === null)
  } catch (error) {
    if (!(error instanceof OpenSuperseded)) throw error
  }
}
