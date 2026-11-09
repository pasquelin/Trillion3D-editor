import { beforeEach, describe, expect, it, vi } from 'vitest'
import { RefusalForPerson } from '@/core/actions/registry'
import { patchJob, useCompileStore } from '@/features/compile/compileStore'
import { i18n } from '@/i18n/i18n'
import { clearLog, useLogStore } from '@/stores/editor'
import { compileJob } from '@/testing/compileJob-fixtures'
import { memoryFileSystem } from '@/testing/memoryFs-fixtures'
import { openInStore } from '@/testing/project-fixtures'
import { compilesBeforeExport } from './compilesBeforeExport'

/**
 * The compiles an export waits for before it builds the game: every one of the open project still
 * running, whoever started it — and what ends one short of done refuses the export.
 */

const bridge = vi.hoisted(() => ({ links: new Set<(link: object | null) => void>() }))

vi.mock('@/mcp/bridgeClient', () => ({
  bridgeLink: () => null,
  onBridgeEvent: () => () => undefined,
  onBridgeLink: (listen: (link: object | null) => void) => {
    bridge.links.add(listen)
    return () => bridge.links.delete(listen)
  },
}))

const CRATE = compileJob('crate', 'compiling', { source: 'Models/Crate.glb' })

/** The log's lines, as the export wrote them. */
const logged = () => useLogStore.getState().entries.map(entry => entry.text)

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
  useCompileStore.setState({ jobs: [] })
  clearLog()
  bridge.links.clear()
})

describe('an export with compiles under way', () => {
  it('waits for a compile started before it, saying which, then goes on', async () => {
    useCompileStore.setState({
      jobs: [
        CRATE,
        compileJob('old', 'done'),
        compileJob('elsewhere', 'compiling', {
          project: { id: 'another', storage: 'memory' },
        }),
      ],
    })

    const waiting = compilesBeforeExport()

    expect(await settled(waiting)).toBe(false)
    expect(logged()).toContain(i18n.t('export.waitingCompiles', { models: 'Models/Crate.glb' }))
    patchJob('crate', { state: 'done' })
    await expect(waiting).resolves.toBeUndefined()
  })

  it('goes on at once with nothing compiling', async () => {
    useCompileStore.setState({ jobs: [compileJob('old', 'done')] })

    await expect(compilesBeforeExport()).resolves.toBeUndefined()
    expect(logged()).toEqual([])
  })

  it('is refused by a compile that failed, its model and how it ended named', async () => {
    useCompileStore.setState({ jobs: [CRATE] })

    const waiting = compilesBeforeExport()
    patchJob('crate', { state: 'failed' })

    const refusal = await waiting.catch((error: unknown) => error)
    expect(refusal).toBeInstanceOf(RefusalForPerson)
    expect(String(refusal)).toMatch(/Not exported: the compile of Models\/Crate\.glb failed/)
    expect(refusal instanceof RefusalForPerson && refusal.toPerson).toEqual([
      i18n.t('export.compileFailed', { model: 'Models/Crate.glb' }),
    ])
  })

  // A compile on the bridge no longer moves once the bridge is gone, whatever its state says.
  it('is refused when the bridge goes away under a compile it runs', async () => {
    useCompileStore.setState({
      jobs: [compileJob('crate', 'writing', { source: 'Models/Crate.glb', runner: 'bridge' })],
    })

    const waiting = compilesBeforeExport()
    await settled(waiting)
    for (const listen of [...bridge.links]) listen(null)

    await expect(waiting).rejects.toThrow(
      /MCP bridge went away while it compiled Models\/Crate\.glb/,
    )
    expect(bridge.links.size).toBe(0)
  })
})
