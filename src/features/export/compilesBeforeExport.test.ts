import { beforeEach, describe, expect, it, vi } from 'vitest'
import { RefusalForPerson } from '@/core/actions/registry'
import { patchJob, useCompileStore, type CompileJob } from '@/features/compile/compileStore'
import { i18n } from '@/i18n/i18n'
import { clearLog, useLogStore } from '@/stores/editor'
import { compileJob } from '@/testing/compileJob-fixtures'
import { memoryFileSystem } from '@/testing/memoryFs-fixtures'
import { openInStore } from '@/testing/project-fixtures'
import { compilesBeforeExport } from './compilesBeforeExport'

// The compile jobs' module, which the export reads, reaches the bridge as it loads: none here.
vi.mock('@/mcp/bridgeClient', () => ({
  bridgeLink: () => null,
  onBridgeEvent: () => () => undefined,
  onBridgeLink: () => () => undefined,
}))

/**
 * The compiles an export waits for before it builds the game: every model compile of the open
 * project still running, whoever started it, surveyed again until none runs — and a model whose
 * latest compile ended short of done refuses the export.
 */

const CRATE = compileJob('crate', 'compiling', {
  source: 'Models/Crate.glb',
  target: 'Models/Crate',
})
const LAMP = compileJob('lamp', 'queued', { source: 'Models/Lamp.glb', target: 'Models/Lamp' })

/** The log's lines, as the export wrote them. */
const logged = () => useLogStore.getState().entries.map(entry => entry.text)

/** The store holding `jobs`, the newest first. */
const holding = (...jobs: CompileJob[]) => useCompileStore.setState({ jobs })

/** Whether `promise` has settled, a turn of the queue later. */
async function settled(promise: Promise<unknown>): Promise<boolean> {
  let done = false
  void promise.then(
    () => (done = true),
    () => (done = true),
  )
  await new Promise(resolve => setTimeout(resolve, 0))
  return done
}

beforeEach(() => {
  openInStore(memoryFileSystem())
  holding()
  clearLog()
})

describe('an export with compiles under way', () => {
  it('waits for a compile started before it, saying which, then goes on', async () => {
    holding(
      CRATE,
      compileJob('old', 'done'),
      compileJob('elsewhere', 'compiling', { project: { id: 'another', storage: 'memory' } }),
    )

    const waiting = compilesBeforeExport()

    await vi.waitFor(() =>
      expect(logged()).toEqual([i18n.t('export.waitingCompiles', { models: 'Models/Crate.glb' })]),
    )
    expect(await settled(waiting)).toBe(false)
    patchJob('crate', { state: 'done' })
    await expect(waiting).resolves.toEqual([])
  })

  // A scene's models are prepared one after the other: the next starts as the last ends.
  it('surveys again until no model compile runs', async () => {
    holding(CRATE)

    const waiting = compilesBeforeExport()
    await vi.waitFor(() => expect(logged()).toHaveLength(1))
    holding(LAMP, { ...CRATE, state: 'done' })

    expect(await settled(waiting)).toBe(false)
    patchJob('lamp', { state: 'done' })
    await expect(waiting).resolves.toEqual([])
    // Said once, for what ran when it began.
    expect(logged()).toHaveLength(1)
  })

  // Half an hour of a scene's HLOD is not the game's to wait for: its last finished one ships.
  it('takes a scene’s last finished HLOD rather than wait for one being built', async () => {
    holding(compileJob('hlod', 'compiling', { source: 'Scenes/Main.scene.json', world: 'w' }))

    const notes = await compilesBeforeExport()

    expect(notes).toEqual([expect.stringContaining('Scenes/Main.scene.json')])
    expect(logged()).toEqual([i18n.t('export.hlodBuilding', { scenes: 'Scenes/Main.scene.json' })])
  })

  it('is refused by a compile that fails while it waits, its model and why named', async () => {
    holding(CRATE)

    const waiting = compilesBeforeExport()
    await vi.waitFor(() => expect(logged()).toHaveLength(1))
    patchJob('crate', { state: 'failed', error: i18n.t('compile.bridgeLost') })

    const refusal = await waiting.catch((error: unknown) => error)
    expect(refusal).toBeInstanceOf(RefusalForPerson)
    expect(String(refusal)).toMatch(
      /latest compile of Models\/Crate\.glb \(into Models\/Crate\) failed: .*compile\.rebuild/,
    )
    expect(refusal instanceof RefusalForPerson && refusal.toPerson).toEqual([
      i18n.t('export.compileFailed', {
        model: 'Models/Crate.glb',
        reason: i18n.t('compile.bridgeLost'),
      }),
    ])
  })

  // The game would ship a model that no longer matches its source.
  it('is refused by a model whose latest compile ended short of done before it', async () => {
    holding(
      { ...CRATE, state: 'cancelled' },
      compileJob('crate-before', 'done', { source: CRATE.source, target: CRATE.target }),
    )

    await expect(compilesBeforeExport()).rejects.toThrow(/Models\/Crate\.glb .* was cancelled/)
  })

  it('takes a model compiled again since its compile failed', async () => {
    holding({ ...CRATE, id: 'again', state: 'done' }, { ...CRATE, state: 'failed' })

    await expect(compilesBeforeExport()).resolves.toEqual([])
  })

  it('counts a compile that leaves the list as finished', async () => {
    holding(CRATE)

    const waiting = compilesBeforeExport()
    await vi.waitFor(() => expect(logged()).toHaveLength(1))
    holding()

    await expect(waiting).resolves.toEqual([])
  })
})
