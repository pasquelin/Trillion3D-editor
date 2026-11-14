import { beforeEach, describe, expect, it, vi } from 'vitest'
import { registerActions, runAction } from '@/core/actions/registry'
import { newGui } from '@/engines/gui/guiState'
import type { CloseChoice } from '@/features/shell/dialogStore'
import { unsavedDocuments } from '@/features/shell/Document/unsavedDocuments'
import { PROJECT_FILE, Project } from '@/model/project'
import { relistProjects, useKnownRecords } from '@/project/projects'
import { holdGui, runGuiCommand, useGuis } from '@/stores/gui'
import { useProjectStore, type ProjectRecord } from '@/stores/project'
import { memoryFileSystem } from '@/testing/memoryFs-fixtures'
import { readJson, type FileSystem } from '@/vfs/types'
import { PROJECT_ACTIONS } from './actions'

/**
 * Opening, renaming, forgetting and deleting a project, as an agent or a person asks. The
 * browser's database is a map here, and each project's files a memory store: what is asserted is
 * which of them an action touches, and which it refuses to.
 */

const { rows, files, folder, closeProject, deleteProject } = vi.hoisted(() => {
  const rows = new Map<string, ProjectRecord>()
  /** A folder handle as `projects.ts` walks one: down by name, to the memory store of that name. */
  const folder = (name: string): FileSystemDirectoryHandle =>
    // `as`: only the name and the walk down are read here; the rest is the browser's.
    ({
      kind: 'directory',
      name,
      getDirectoryHandle: (child: string) => Promise.resolve(folder(child)),
    }) as unknown as FileSystemDirectoryHandle
  return {
    rows,
    folder,
    files: new Map<string, FileSystem>(),
    closeProject: vi.fn(),
    deleteProject: vi.fn(({ id }: ProjectRecord) => {
      rows.delete(id)
      return Promise.resolve()
    }),
  }
})

vi.mock('@/vfs/database', () => ({
  STORES: { projects: 'projects', settings: 'settings' },
  dbAll: () => Promise.resolve([...rows.values()]),
  dbGet: (_store: string, id: string) => Promise.resolve(rows.get(id)),
  dbPut: (_store: string, record: ProjectRecord) => {
    rows.set(record.id, record)
    return Promise.resolve()
  },
  dbDelete: (_store: string, id: string) => {
    rows.delete(id)
    return Promise.resolve()
  },
}))

vi.mock('@/project/projects', async importOriginal => ({
  ...(await importOriginal<typeof import('@/project/projects')>()),
  closeProject,
  deleteProject,
}))

/** A project's files, found by the name of its folder: its id. */
function storeOf(name: string): FileSystem {
  const fs = files.get(name)
  if (!fs) throw new Error(`${name} is out of reach`)
  return fs
}

// OPFS and the disk do not exist here: a project's folder is its memory store, a folder of the
// disk the browser no longer reaches is one without, and the person closes the folder picker.
vi.mock('@/vfs/handleFs', async importOriginal => ({
  ...(await importOriginal<typeof import('@/vfs/handleFs')>()),
  opfsRoot: () => Promise.resolve(folder('')),
  handleFileSystem: (handle: FileSystemDirectoryHandle) => storeOf(handle.name),
  ensureFolderAccess: (handle: FileSystemDirectoryHandle) =>
    Promise.resolve(files.has(handle.name)),
  canPickFolder: () => true,
  pickFolder: () => Promise.reject(new DOMException('The user aborted a request.', 'AbortError')),
}))

// The person answers « Ne pas enregistrer » to every question about unsaved work.
const ask = vi.fn((_title: string, _message: string) => Promise.resolve<CloseChoice>('discard'))
vi.mock('@/features/shell/dialogStore', async importOriginal => ({
  ...(await importOriginal<typeof import('@/features/shell/dialogStore')>()),
  askCloseChoice: (title: string, message: string) => ask(title, message),
}))

registerActions(PROJECT_ACTIONS)

const manifest = (id: string, name: string): Project =>
  Project.parse({
    format: 't3d-project',
    version: 1,
    id,
    name,
    description: '',
    startLevel: 'Scenes/Main.scene.json',
    created: 0,
    template: 'blank',
  })

/** A project the browser knows, with its files; the manifest names it as the list does. */
function known(id: string, name: string, storage: ProjectRecord['storage']): ProjectRecord {
  const record: ProjectRecord = {
    id,
    name,
    storage,
    created: 0,
    opened: 0,
    ...(storage === 'folder' && { handle: folder(id) }),
  }
  rows.set(id, record)
  files.set(id, memoryFileSystem({ [PROJECT_FILE]: JSON.stringify(manifest(id, name)) }))
  return record
}

/** `id` open, as `openRecord` leaves the store. */
function opened(record: ProjectRecord): void {
  const fs = files.get(record.id) ?? null
  useProjectStore.setState({ record, project: manifest(record.id, record.name), fs })
}

const nameOnDisk = async (id: string): Promise<string | undefined> => {
  const fs = files.get(id)
  return fs ? Project.parse(await readJson(fs, PROJECT_FILE)).name : undefined
}

const HUD = 'GUI/HUD.ui.json'

/** An interface held with one edit its file does not have: work a close would have to settle. */
function unsavedHud(): void {
  holdGui(HUD, newGui(), null, {})
  runGuiCommand(HUD, {
    id: 'rename',
    apply: state => ({ ...state, document: { ...state.document, name: 'Edited' } }),
    revert: state => state,
  })
}

beforeEach(() => {
  vi.clearAllMocks()
  rows.clear()
  files.clear()
  useGuis.setState({ entries: {} })
  useProjectStore.setState({ record: null, project: null, fs: null })
})

describe('renaming a project', () => {
  /**
   * The header reads `record.name`, so the store is what has to follow — and nothing may be
   * settled on the way: a rename that closed the project would ask about unsaved work for a
   * gesture that leaves it.
   */
  it('renames the open project in place, leaving its unsaved work as it was', async () => {
    const record = known('p1', 'Game', 'opfs')
    opened(record)
    const fs = useProjectStore.getState().fs
    unsavedHud()

    const result = await runAction('project.rename', { id: 'p1', name: 'Racer' }, 'mcp')

    expect(result).toEqual({ ok: true, data: { id: 'p1', name: 'Racer', storage: 'opfs' } })
    expect(useProjectStore.getState().record?.name).toBe('Racer')
    expect(useProjectStore.getState().project?.name).toBe('Racer')
    expect(useProjectStore.getState().fs).toBe(fs)
    expect(await nameOnDisk('p1')).toBe('Racer')
    expect(rows.get('p1')?.name).toBe('Racer')
    expect(closeProject).not.toHaveBeenCalled()
    expect(unsavedDocuments()).toEqual([{ kind: 'gui', path: HUD }])
  })

  // The name only, in the list and the manifest: no folder carries it to be moved.
  it.each(['opfs', 'folder'] satisfies ProjectRecord['storage'][])(
    'renames a closed %s project in its manifest and in the list, opening nothing',
    async storage => {
      known('p2', 'Old', storage)

      const result = await runAction('project.rename', { id: 'p2', name: 'New' }, 'mcp')

      expect(result.ok).toBe(true)
      expect(await nameOnDisk('p2')).toBe('New')
      expect(rows.get('p2')).toMatchObject({ name: 'New', storage })
      expect(useProjectStore.getState().record).toBeNull()
    },
  )

  it('refuses a name of spaces, writing nothing', async () => {
    known('p3', 'Kept', 'opfs')

    const result = await runAction('project.rename', { id: 'p3', name: '   ' }, 'mcp')

    expect(result.ok).toBe(false)
    expect(await nameOnDisk('p3')).toBe('Kept')
    expect(rows.get('p3')?.name).toBe('Kept')
  })

  it('refuses an id this browser does not know, pointing at project.list', async () => {
    const result = await runAction('project.rename', { id: 'nope', name: 'X' }, 'mcp')

    expect(result.ok).toBe(false)
    expect(!result.ok && result.error).toContain('project.list')
  })

  it('refuses a folder the browser no longer reaches, keeping the name it had', async () => {
    known('p4', 'Far', 'folder')
    files.delete('p4')

    const result = await runAction('project.rename', { id: 'p4', name: 'Near' }, 'mcp')

    expect(result.ok).toBe(false)
    expect(rows.get('p4')?.name).toBe('Far')
  })
})

describe("changing the project's game mode and editor start", () => {
  const onDisk = async (id: string) => {
    const fs = files.get(id)
    if (!fs) throw new Error(`No files for ${id}`)
    return Project.parse(await readJson(fs, PROJECT_FILE))
  }

  it('merges the game mode, null giving a field back to its default', async () => {
    opened(known('g1', 'Town', 'opfs'))
    await runAction(
      'project.update',
      { game: { player: { mode: 'thirdPerson', walkSpeed: 8 }, gui: [HUD] } },
      'mcp',
    )
    await runAction('project.update', { game: { player: { walkSpeed: null }, gui: null } }, 'mcp')
    const project = await onDisk('g1')
    expect(project.game).toEqual({ player: { mode: 'thirdPerson' } })
    expect(useProjectStore.getState().project?.game).toEqual(project.game)
  })

  it('names the scene the editor opens on beside the autosave, null for the last one opened', async () => {
    opened(known('g2', 'Town', 'opfs'))
    await runAction('project.update', { editor: { autosaveSeconds: 30 } }, 'mcp')
    await runAction('project.update', { editor: { startLevel: 'Scenes/House.scene.json' } }, 'mcp')
    expect((await onDisk('g2')).editor).toEqual({
      autosaveSeconds: 30,
      startLevel: 'Scenes/House.scene.json',
    })
    await runAction('project.update', { editor: { startLevel: null } }, 'mcp')
    expect((await onDisk('g2')).editor).toEqual({ autosaveSeconds: 30 })
  })

  it('sets the start sequence, a setting merged on its own, and refuses a setting it lacks', async () => {
    opened(known('g4', 'Town', 'opfs'))
    const intro = 'Sequences/Intro.seq.json'
    await runAction('project.update', { game: { startSequence: { sequence: intro } } }, 'mcp')
    await runAction(
      'project.update',
      { game: { startSequence: { hideHud: true, carryOver: true } } },
      'mcp',
    )
    expect((await onDisk('g4')).game).toEqual({
      startSequence: { sequence: intro, hideHud: true, carryOver: true },
    })
    await runAction('project.update', { game: { startSequence: { hideHud: null } } }, 'mcp')
    expect((await onDisk('g4')).game).toEqual({
      startSequence: { sequence: intro, carryOver: true },
    })
    // A misspelt setting is refused rather than lost; a sequence taken away takes it all.
    const misspelt = await runAction(
      'project.update',
      { game: { startSequence: { sequence: intro, hideHUD: true } } },
      'mcp',
    )
    expect(misspelt.ok).toBe(false)
    await runAction('project.update', { game: { startSequence: null } }, 'mcp')
    expect((await onDisk('g4')).game).toEqual({})
  })

  it('refuses a start sequence naming no sequence, saying so, the one held kept', async () => {
    opened(known('g5', 'Town', 'opfs'))
    const intro = 'Sequences/Intro.seq.json'
    await runAction('project.update', { game: { startSequence: { sequence: intro } } }, 'mcp')
    const blank = await runAction(
      'project.update',
      { game: { startSequence: { sequence: ' ' } } },
      'mcp',
    )
    expect(blank.ok).toBe(false)
    expect(!blank.ok && blank.error).toContain('names its sequence')
    expect((await onDisk('g5')).game).toEqual({ startSequence: { sequence: intro } })
  })

  it('refuses a vehicle as the mode of every scene', async () => {
    opened(known('g3', 'Town', 'opfs'))
    const result = await runAction(
      'project.update',
      { game: { player: { mode: 'vehicle' } } },
      'mcp',
    )
    expect(result.ok).toBe(false)
    expect((await onDisk('g3')).game).toBeUndefined()
  })
})

describe('forgetting a project', () => {
  it('drops a folder of the disk from the list, its files untouched', async () => {
    known('f1', 'Disk game', 'folder')

    const result = await runAction('project.forget', { id: 'f1' }, 'mcp')

    expect(result).toEqual({ ok: true, data: { forgotten: 'f1' } })
    expect(rows.has('f1')).toBe(false)
    expect(await nameOnDisk('f1')).toBe('Disk game')
  })

  // As ADS's shelf: forgetting drops a row, closing is the other gesture.
  it('leaves the open project open', async () => {
    const record = known('f2', 'Open game', 'folder')
    opened(record)

    await runAction('project.forget', { id: 'f2' }, 'mcp')

    expect(closeProject).not.toHaveBeenCalled()
    expect(useProjectStore.getState().record?.id).toBe('f2')
  })

  it('refuses a project stored in the browser, which nothing could find again', async () => {
    known('o1', 'Browser game', 'opfs')

    const result = await runAction('project.forget', { id: 'o1' }, 'mcp')

    expect(result.ok).toBe(false)
    expect(!result.ok && result.error).toContain('project.delete')
    expect(rows.has('o1')).toBe(true)
  })
})

describe('the list of known projects', () => {
  // A row here or an agent over MCP alike: what offers the list reads one that follows the writes.
  it('follows a rename and a forget, whoever asked', async () => {
    known('f4', 'Disk game', 'folder')
    await relistProjects()
    expect(useKnownRecords.getState().records?.map(one => one.id)).toContain('f4')

    await runAction('project.forget', { id: 'f4' }, 'mcp')

    await vi.waitFor(() =>
      expect(useKnownRecords.getState().records?.map(one => one.id)).not.toContain('f4'),
    )
  })
})

describe('deleting a project', () => {
  it('erases a project stored in the browser', async () => {
    known('o2', 'Browser game', 'opfs')

    const result = await runAction('project.delete', { id: 'o2' }, 'mcp')

    expect(result).toEqual({ ok: true, data: { deleted: 'o2' } })
    expect(deleteProject).toHaveBeenCalledWith(expect.objectContaining({ id: 'o2' }))
    expect(rows.has('o2')).toBe(false)
  })

  it('refuses a folder of the disk: its record and its files stay', async () => {
    known('f3', 'Disk game', 'folder')

    const result = await runAction('project.delete', { id: 'f3' }, 'mcp')

    expect(result.ok).toBe(false)
    expect(!result.ok && result.error).toContain('project.forget')
    expect(deleteProject).not.toHaveBeenCalled()
    expect(rows.has('f3')).toBe(true)
    expect(await nameOnDisk('f3')).toBe('Disk game')
  })

  // Settled as every way out of the open project is: an agent that said nothing is refused.
  it('refuses to erase the open project over unsaved work an agent did not settle', async () => {
    const record = known('o3', 'Open game', 'opfs')
    opened(record)
    unsavedHud()

    const result = await runAction('project.delete', { id: 'o3' }, 'mcp')

    expect(result.ok).toBe(false)
    expect(!result.ok && result.error).toContain(HUD)
    expect(deleteProject).not.toHaveBeenCalled()
  })
})

/**
 * The project to open is resolved before the open one's unsaved work is settled, as
 * `project.delete` and the zip import do: a refusal then leaves that work, and the open project,
 * as they were — whatever the agent or the person said they would do with it.
 */
describe('replacing the open project with one that does not open', () => {
  /** `Game` open, holding unsaved work. */
  function openWithWork(): void {
    opened(known('p1', 'Game', 'opfs'))
    unsavedHud()
  }

  const keptAsItWas = () => {
    expect(unsavedDocuments()).toEqual([{ kind: 'gui', path: HUD }])
    expect(useProjectStore.getState().record?.id).toBe('p1')
  }

  it('refuses an id this browser does not know, the work kept', async () => {
    openWithWork()

    const result = await runAction('project.open', { id: 'p_nope', discardUnsaved: true }, 'mcp')

    expect(!result.ok && result.error).toContain('No project with id p_nope')
    keptAsItWas()
  })

  it('refuses a folder the browser no longer reaches, the work kept', async () => {
    openWithWork()
    known('f1', 'Far', 'folder')
    files.delete('f1')

    const result = await runAction('project.open', { id: 'f1', discardUnsaved: true }, 'mcp')

    expect(!result.ok && result.error).toContain('refused access to the folder of Far')
    keptAsItWas()
  })

  it('refuses a template that does not exist, the work kept', async () => {
    openWithWork()

    const input = { name: 'New', template: 'nope', discardUnsaved: true }
    const result = await runAction('project.create', input, 'mcp')

    expect(!result.ok && result.error).toContain('No template named nope')
    keptAsItWas()
  })

  // As ADS's `pickProject`: a person who closed the picker changed their mind, and is asked nothing.
  it.each([
    ['project.openFolder', {}],
    ['project.create', { name: 'New', storage: 'folder' }],
  ])('%s asks nothing when the person closes the folder picker', async (action, input) => {
    openWithWork()

    const result = await runAction(action, input, 'menu')

    expect(result.ok).toBe(false)
    expect(ask).not.toHaveBeenCalled()
    keptAsItWas()
  })

  it('still settles the work of a project it does open', async () => {
    openWithWork()
    known('p2', 'Other', 'opfs')

    const result = await runAction('project.open', { id: 'p2', discardUnsaved: true }, 'mcp')

    expect(result).toMatchObject({ ok: true, data: { id: 'p2', name: 'Other' } })
    expect(unsavedDocuments()).toEqual([])
    expect(useProjectStore.getState().record?.id).toBe('p2')
  })
})
