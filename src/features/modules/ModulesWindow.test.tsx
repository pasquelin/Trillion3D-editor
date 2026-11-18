// @vitest-environment jsdom
import '@/testing/setup-fixtures'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { act } from '@/core/actions/registry'
import type { EngineModule, EngineSchema } from '@/engine/engineSchema'
import { settle, useDialogStore, type DialogRequest } from '@/features/shell/dialogStore'
import { createActor, emptyLevel, meshActor } from '@/model/factory'
import type { Actor } from '@/model/level'
import type { Project } from '@/model/project'
import { useProjectStore } from '@/stores/project'
import { documentsCentre } from '@/testing/documentsCentre-fixtures'
import { render, screen, tipOf, waitFor } from '@/testing/library-fixtures'
import { memoryFileSystem } from '@/testing/memoryFs-fixtures'
import userEvent from '@/testing/userEvent-fixtures'
import { ModulesWindow } from './ModulesWindow'

const engineModule = (name: string, summary: string, requires: string[] = []): EngineModule => ({
  name,
  summary,
  requires,
  parts: [],
  enabledByDefault: false,
})

/**
 * The engine's table as this window is shown it: the sky, the stats and the physics it has today,
 * tides that needs the physics, and weather, a module the editor has never heard of.
 */
const TABLE = [
  engineModule('sky', 'The air.'),
  engineModule('stats', 'The panel.'),
  engineModule('physics', 'The bodies.'),
  engineModule('tides', 'The waves.', ['physics']),
  engineModule('weather', 'The rain and the wind of a world.'),
]

// `as`: the modules are all this window reads of the schema.
vi.mock('@/hooks/useEngineSchema', () => ({
  useEngineSchema: () => ({ modules: TABLE }) as unknown as EngineSchema,
}))
vi.mock('@/core/actions/registry', async importOriginal => ({
  ...(await importOriginal<typeof import('@/core/actions/registry')>()),
  act: vi.fn(),
}))
// The hero's physics asset holds unsaved work in its tab; any other document none.
vi.mock('@/features/document/documentKinds', async importOriginal => ({
  ...(await importOriginal<typeof import('@/features/document/documentKinds')>()),
  holdsUnsavedWork: ({ path }: { path: string }) => path === 'Models/Hero.physics.json',
}))

const levelOf = (name: string, actors: Actor[]) => JSON.stringify({ ...emptyLevel(name), actors })
const body = (name: string): Actor => ({ ...meshActor('box', name), physics: 'dynamic' })

beforeEach(() => {
  vi.clearAllMocks()
  useDialogStore.setState({ stack: [] })
  // Two scenes, neither open: bodies and a joint in one, a body in the other.
  const fs = memoryFileSystem({
    'Scenes/A.scene.json': levelOf('A', [body('Crate'), body('Door'), createActor('constraint')]),
    'Scenes/B.scene.json': levelOf('B', [body('Ball')]),
  })
  const modules: Record<string, boolean> = { tides: false }
  // `as`: the window reads the project's modules alone.
  useProjectStore.setState({ project: { modules } as Project, fs })
})

/** The question on top of the stack, once it is asked. */
async function asked(): Promise<Extract<DialogRequest, { kind: 'confirm' }>> {
  await waitFor(() => expect(useDialogStore.getState().stack.at(-1)?.kind).toBe('confirm'))
  const question = useDialogStore.getState().stack.at(-1)
  if (question?.kind !== 'confirm') throw new Error('no question was asked')
  return question
}

describe('the modules window', () => {
  it('lists every module of the engine in its order, an unknown one by the engine’s words', () => {
    render(<ModulesWindow onClose={() => {}} />)

    const switches = screen.getAllByRole('checkbox')
    // The stats' name the Window › Show row gives them: never the material graph's Stats panel.
    expect(switches.map(one => one.getAttribute('aria-label'))).toEqual([
      'Ciel',
      'Statistiques du moteur',
      'Physique',
      'tides',
      'weather',
    ])
    expect(screen.getByText('The rain and the wind of a world.')).toBeInTheDocument()
    expect(screen.getByText('Nécessite : Physique')).toBeInTheDocument()
    expect(screen.getByText('Nécessaire à : tides')).toBeInTheDocument()
    expect(switches.map(one => one instanceof HTMLInputElement && one.checked)).toEqual([
      true,
      true,
      true,
      false,
      true,
    ])
    expect(tipOf(switches[0] ?? null)).not.toBe('')
  })

  // The exported game's folder leaves out the files only modules switched off ask
  // (`engineFilesOf`, `features/export/engineFiles.ts`), where the engine keeps them apart: four
  // modules of nine have no file of their own, the sky only its cloud tables, so no weight is
  // promised.
  it('says a module switched off is never fetched, its files left out of an exported game', () => {
    render(<ModulesWindow onClose={() => {}} />)

    expect(screen.getByText(/jamais téléchargé/)).toBeInTheDocument()
    const words = /laisse de côté les fichiers que seuls les modules désactivés demandent, là où/
    expect(screen.getByText(words)).toBeInTheDocument()
    expect(screen.queryByText(/plus léger/)).toBeNull()
  })

  it('shows the modules whose name or sentence holds the words searched', async () => {
    render(<ModulesWindow onClose={() => {}} />)

    await userEvent.type(screen.getByRole('searchbox', { name: 'Rechercher un module' }), 'wind')
    expect(screen.getAllByRole('checkbox').map(one => one.getAttribute('aria-label'))).toEqual([
      'weather',
    ])
  })

  it('switches a module nothing uses through modules.set, asking nothing', async () => {
    render(<ModulesWindow onClose={() => {}} />)

    // The stats: a project holds nothing of theirs.
    await userEvent.click(screen.getByRole('checkbox', { name: 'Statistiques du moteur' }))
    await waitFor(() =>
      expect(act).toHaveBeenCalledWith('modules.set', {
        name: 'stats',
        enabled: false,
        withDependents: true,
        acknowledgeUse: true,
        saveFirst: true,
      }),
    )
    await userEvent.click(screen.getByRole('checkbox', { name: 'tides' }))
    expect(act).toHaveBeenLastCalledWith('modules.set', { name: 'tides', enabled: true })
    expect(useDialogStore.getState().stack).toEqual([])
  })

  // Counted over both scenes: switched off, nothing of it is deleted, and the window says so.
  it('asks before switching off what the project uses, with its counts over every scene', async () => {
    // `as`: the window reads the project's modules alone; tides on, it needs the physics.
    useProjectStore.setState({ project: { modules: {} } as Project })
    render(<ModulesWindow onClose={() => {}} />)

    await userEvent.click(screen.getByRole('checkbox', { name: 'Physique' }))
    const along = await asked()
    expect(along.message).toContain('tides')
    settle(along, true)

    const used = await asked()
    expect(used.message).toContain('3 corps physiques')
    expect(used.message).toContain('1 contrainte')
    expect(used.message).not.toContain('véhicule')
    expect(act).not.toHaveBeenCalled()
    settle(used, true)

    await waitFor(() =>
      expect(act).toHaveBeenCalledWith('modules.set', {
        name: 'physics',
        enabled: false,
        withDependents: true,
        acknowledgeUse: true,
        saveFirst: true,
      }),
    )
  })

  // Its tabs close as it goes off: the question names those whose work is not saved yet.
  it('names the module’s tabs that hold unsaved work, which are saved as it goes off', async () => {
    documentsCentre([
      ['physicsAsset', 'Models/Hero.physics.json'],
      ['physicsAsset', 'Models/Crate.physics.json'],
    ])
    render(<ModulesWindow onClose={() => {}} />)

    await userEvent.click(screen.getByRole('checkbox', { name: 'Physique' }))
    const used = await asked()

    expect(used.message).toContain('Hero')
    expect(used.message).not.toContain('Crate')
    settle(used, true)
    await waitFor(() =>
      expect(act).toHaveBeenCalledWith('modules.set', expect.objectContaining({ saveFirst: true })),
    )
  })

  // Both scenes stand under the engine's sky, as every new scene does: switching it off asks.
  it('asks before switching off the sky the scenes stand under, with their count', async () => {
    render(<ModulesWindow onClose={() => {}} />)

    await userEvent.click(screen.getByRole('checkbox', { name: 'Ciel' }))
    const used = await asked()

    expect(used.message).toContain('2 scènes sous un ciel')
    settle(used, false)
    await waitFor(() => expect(useDialogStore.getState().stack).toEqual([]))
    expect(act).not.toHaveBeenCalled()
  })

  it('switches nothing off when the question is answered no', async () => {
    render(<ModulesWindow onClose={() => {}} />)

    await userEvent.click(screen.getByRole('checkbox', { name: 'Physique' }))
    settle(await asked(), false)

    await waitFor(() => expect(useDialogStore.getState().stack).toEqual([]))
    expect(act).not.toHaveBeenCalled()
  })
})
