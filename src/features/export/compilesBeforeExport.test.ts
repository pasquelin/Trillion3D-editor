import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { RefusalForPerson } from '@/core/actions/registry'
import { patchJob, useCompileStore, type CompileJob } from '@/features/compile/compileStore'
import { i18n } from '@/i18n/i18n'
import { clearLog, useLogStore } from '@/stores/editor'
import { compileJob } from '@/testing/compileJob-fixtures'
import { memoryFileSystem } from '@/testing/memoryFs-fixtures'
import { openInStore } from '@/testing/project-fixtures'
import { buildAfterCompiles } from './compilesBeforeExport'

const preparing = vi.hoisted(() => ({ done: Promise.resolve() }))
/**
 * What the export did, in order — the packing held, the game built, the hold let go —, told like
 * each line of the log to the waits under way (`until`), each kept with what it waits for.
 */
const { steps, heard, tell, took } = vi.hoisted(() => {
  const steps: string[] = []
  const heard = new Map<() => void, string>()
  const tell = () => {
    for (const look of heard.keys()) look()
  }
  const took = (step: string) => {
    steps.push(step)
    tell()
  }
  return { steps, heard, tell, took }
})

// The compile jobs' module, which the export reads, reaches the bridge as it loads: none here.
vi.mock('@/mcp/bridgeClient', () => ({
  bridgeLink: () => null,
  onBridgeEvent: () => () => undefined,
  onBridgeLink: () => () => undefined,
}))
// The packing hold, followed.
vi.mock('@/features/compile/jobs', async importOriginal => {
  const jobs = await importOriginal<typeof import('@/features/compile/jobs')>()
  return {
    ...jobs,
    holdPacking: () => {
      took('held')
      const release = jobs.holdPacking()
      return () => {
        took('released')
        release()
      }
    },
  }
})
// The preparations still starting a scene's compiles, as the test holds them.
vi.mock('@/features/compile/prepareModels', async importOriginal => ({
  ...(await importOriginal<typeof import('@/features/compile/prepareModels')>()),
  modelsPrepared: () => preparing.done,
}))

/**
 * The compiles an export waits for before it builds the game: every compile still running of a
 * model a scene names, whoever started it, surveyed again until none runs, and a scene's HLOD only
 * while it writes, held from writing while the game is built — and a model whose latest compile
 * ended short of done, or one waiting behind a scene's HLOD that computes, refuses the export.
 */

const CRATE = compileJob('crate', 'compiling', {
  source: 'Models/Crate.glb',
  target: 'Models/Crate',
})
const LAMP = compileJob('lamp', 'queued', { source: 'Models/Lamp.glb', target: 'Models/Lamp' })
/** A scene's HLOD build. */
const HLOD = compileJob('hlod', 'compiling', { source: 'Scenes/Main.scene.json', world: 'w' })

/** The log's lines, as the export wrote them. */
const logged = () => useLogStore.getState().entries.map(entry => entry.text)

/** The store holding `jobs`, the newest first. */
const holding = (...jobs: CompileJob[]) => useCompileStore.setState({ jobs })

/** An export: the game built once the compiles are over. */
const exported = () =>
  buildAfterCompiles(async () => {
    took('built')
    return 'game'
  })

/**
 * Once `holds` is true, looked at again at each line the log takes and each step the export takes:
 * the export's own pace, whatever the machine's — no deadline of its own to run out under load.
 * Refused, naming `what`, where `exporting` ends first: nothing would wake it any more.
 */
function until(what: string, holds: () => boolean, exporting: Promise<unknown>): Promise<void> {
  return new Promise((resolve, reject) => {
    const look = () => {
      if (!holds()) return
      heard.delete(look)
      resolve()
    }
    const ended = (how: string) => {
      if (heard.delete(look)) reject(new Error(`The export ${how} before it ${what}`))
    }
    heard.set(look, what)
    void exporting.then(
      () => ended('ended'),
      (error: unknown) => ended(`was refused (${String(error)})`),
    )
    look()
  })
}

/** Once `exporting` has said its first line. */
const said = (exporting: Promise<unknown>) =>
  until('said its first line', () => logged().length > 0, exporting)

/** Once `exporting` has taken the packing hold. */
const heldPacking = (exporting: Promise<unknown>) =>
  until('took the packing hold', () => steps.length > 0, exporting)

/** What an export answers when nothing is said of the wait. */
const QUIET = { built: 'game', waited: {} }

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

/** What the export was refused with. */
const refusalOf = (waiting: Promise<unknown>): Promise<RefusalForPerson | null> =>
  waiting.then(
    () => null,
    (error: unknown) => (error instanceof RefusalForPerson ? error : null),
  )

// The compile jobs' module the export loads at its first call, loaded once before: a cold load on a
// busy machine is no step of whichever test comes first, nor keeps its export running on into the
// next test's log.
beforeAll(async () => {
  await import('@/features/compile/jobs')
})

/** The log, told to the waits under way from each test's start to its end. */
let stopHearing: () => void = () => undefined

beforeEach(() => {
  // The scene places the crate and the lamp, whose sources the project holds.
  openInStore(
    memoryFileSystem({
      'Models/Crate.glb': 'glb',
      'Models/Lamp.glb': 'glb',
      'Scenes/Main.scene.json': JSON.stringify({
        actors: [
          { source: 'Models/Crate/native/full/manifest.json' },
          { source: 'Models/Lamp/native/full/manifest.json' },
        ],
      }),
    }),
  )
  preparing.done = Promise.resolve()
  steps.length = 0
  holding()
  clearLog()
  stopHearing = useLogStore.subscribe(tell)
})

// A wait left under way ends with its test, named: it never wakes on the next test's log.
afterEach(() => {
  stopHearing()
  const waiting = [...heard.values()]
  heard.clear()
  if (waiting.length) throw new Error(`The test ended before the export ${waiting.join(', ')}`)
})

describe('an export with compiles under way', () => {
  it('waits for a compile started before it, saying which, then goes on', async () => {
    holding(
      CRATE,
      compileJob('old', 'done'),
      compileJob('elsewhere', 'compiling', { project: { id: 'another', storage: 'memory' } }),
    )

    const waiting = exported()

    await said(waiting)
    expect(logged()).toEqual([i18n.t('export.waitingCompiles', { models: 'Models/Crate.glb' })])
    expect(await settled(waiting)).toBe(false)
    patchJob('crate', { state: 'done' })
    await expect(waiting).resolves.toEqual(QUIET)
  })

  // A scene's models are prepared one after the other: the next starts as the last ends.
  it('surveys again until no model compile runs', async () => {
    holding(CRATE)

    const waiting = exported()
    await said(waiting)
    expect(logged()).toHaveLength(1)
    holding(LAMP, { ...CRATE, state: 'done' })

    expect(await settled(waiting)).toBe(false)
    patchJob('lamp', { state: 'done' })
    await expect(waiting).resolves.toEqual(QUIET)
    // Said once, for what ran when it began.
    expect(logged()).toHaveLength(1)
  })

  // Each compile a scene's opening starts waits on the page's checks before it is listed.
  it('waits for the preparations still starting their compiles, then for those', async () => {
    let started: () => void = () => undefined
    preparing.done = new Promise(resolve => (started = () => resolve()))

    const waiting = exported()
    expect(await settled(waiting)).toBe(false)
    holding(CRATE)
    started()

    await said(waiting)
    expect(logged()).toHaveLength(1)
    expect(await settled(waiting)).toBe(false)
    patchJob('crate', { state: 'done' })
    await expect(waiting).resolves.toEqual(QUIET)
  })

  // Half an hour of a scene's HLOD is not the game's to wait for: its last finished one ships.
  it('takes a scene’s last finished HLOD rather than wait for one being built', async () => {
    holding(HLOD)

    const { waited } = await exported()

    expect(waited).toEqual({ notes: [expect.stringContaining('Scenes/Main.scene.json')] })
    expect(logged()).toEqual([i18n.t('export.hlodBuilding', { scenes: 'Scenes/Main.scene.json' })])
  })

  // Its files written, then its manifest, then the old ones removed: never zipped halfway.
  it('waits for a scene’s HLOD build writing its files', async () => {
    holding({ ...HLOD, state: 'writing' })

    const waiting = exported()
    await said(waiting)
    expect(logged()).toEqual([
      i18n.t('export.waitingCompiles', { models: 'Scenes/Main.scene.json' }),
    ])
    expect(await settled(waiting)).toBe(false)
    patchJob('hlod', { state: 'done' })

    await expect(waiting).resolves.toEqual(QUIET)
  })

  // The page compiles one at a time, and the build may compute half an hour.
  it('is refused by a model compile waiting its turn behind a scene’s HLOD build', async () => {
    holding({ ...HLOD, state: 'compiling' }, { ...LAMP, runner: 'page', state: 'queued' })

    const refusal = await refusalOf(exported())

    expect(refusal?.message).toMatch(
      /Models\/Lamp\.glb waits its turn behind the HLOD build of Scenes\/Main\.scene\.json \(job hlod\).*compile\.wait hlod.*compile\.cancel hlod/,
    )
    expect(refusal?.toPerson).toEqual([
      i18n.t('export.behindHlod', { models: 'Models/Lamp.glb', scene: 'Scenes/Main.scene.json' }),
    ])
    expect(steps).toEqual([])
  })

  // Its files written while the game is packed, the zip would take half of them.
  it('holds a scene’s HLOD build from writing from its last look to the end of the build', async () => {
    holding(CRATE)

    const waiting = exported()
    await said(waiting)
    expect(logged()).toHaveLength(1)
    expect(steps).toEqual([])
    patchJob('crate', { state: 'done' })
    await waiting

    expect(steps).toEqual(['held', 'built', 'released'])
  })

  // Its sources read before: a refusal never holds a compile from writing.
  it('refuses before it takes the hold', async () => {
    holding({ ...CRATE, state: 'failed' })

    await expect(exported()).rejects.toBeInstanceOf(RefusalForPerson)

    expect(steps).toEqual([])
  })

  // No compile writes once the hold is taken; one writing already ends first.
  it('waits, once it holds, for a write under way of a model no scene names', async () => {
    holding(compileJob('spare', 'writing', { source: 'Models/Spare.glb', target: 'Models/Spare' }))

    const waiting = exported()
    await heldPacking(waiting)
    expect(steps).toEqual(['held'])
    expect(await settled(waiting)).toBe(false)
    patchJob('spare', { state: 'done' })

    await expect(waiting).resolves.toEqual(QUIET)
    expect(steps).toEqual(['held', 'built', 'released'])
  })

  // Its compiles start one by one after the page's checks: read again at each turn.
  it('sees a preparation begun while it waits, and waits for its compiles', async () => {
    holding(CRATE)
    const waiting = exported()
    await said(waiting)
    expect(logged()).toHaveLength(1)

    let started: () => void = () => undefined
    preparing.done = new Promise(resolve => (started = () => resolve()))
    patchJob('crate', { state: 'done' })
    expect(await settled(waiting)).toBe(false)
    holding(LAMP, { ...CRATE, state: 'done' })
    started()

    expect(await settled(waiting)).toBe(false)
    patchJob('lamp', { state: 'done' })
    await expect(waiting).resolves.toEqual(QUIET)
    expect(steps).toEqual(['held', 'built', 'released'])
  })

  // Done computing, it waits to write while another export packs: a short wait, nothing to stop.
  it('waits for a scene’s HLOD that waits to write while another export packs, never refused', async () => {
    let first: () => void = () => undefined
    const packing = buildAfterCompiles(
      () => new Promise<void>(resolve => (first = () => resolve())),
    )
    await heldPacking(packing)
    expect(steps).toEqual(['held'])
    holding({ ...HLOD, waitingToWrite: true }, { ...LAMP, runner: 'page', state: 'queued' })

    const second = exported()
    expect(await settled(second)).toBe(false)
    first()
    await packing
    patchJob('hlod', { state: 'done', waitingToWrite: false })
    patchJob('lamp', { state: 'done' })

    await expect(second).resolves.toEqual(QUIET)
  })

  // A model no scene places, or one whose source is gone, holds the game back for nothing.
  it('heeds only the models the game packs and can compile again', async () => {
    const fs = memoryFileSystem({
      'Models/Crate.glb': 'glb',
      'Scenes/Main.scene.json': JSON.stringify({
        actors: [
          { source: 'Models/Crate/native/full/manifest.json' },
          { source: 'Models/Lamp/native/full/manifest.json' },
        ],
      }),
    })
    openInStore(fs)
    holding(
      compileJob('spare', 'compiling', { source: 'Models/Spare.glb', target: 'Models/Spare' }),
      compileJob('old', 'failed', { source: 'Models/Old.glb', target: 'Models/Old' }),
      { ...LAMP, state: 'failed', error: 'its source is gone' },
    )

    await expect(exported()).resolves.toEqual(QUIET)
    expect(logged()).toEqual([])
  })
})

describe('an export refused by a model left short of done', () => {
  it('is refused by a compile that fails while it waits: in English for an agent, in theirs for a person', async () => {
    holding(CRATE)

    const waiting = exported()
    await said(waiting)
    expect(logged()).toHaveLength(1)
    // The person's words as the job wrote them, and the cause an agent reads.
    patchJob('crate', {
      state: 'failed',
      error: 'Le pont MCP s’est arrêté pendant la compilation',
      cause: 'the MCP bridge stopped during the compile',
    })

    const refusal = await refusalOf(waiting)
    expect(refusal?.message).toMatch(
      /latest compile of Models\/Crate\.glb \(into Models\/Crate\) failed: the MCP bridge stopped during the compile .*compile\.rebuild/,
    )
    expect(refusal?.message).not.toMatch(/pont/)
    expect(refusal?.toPerson).toEqual([
      i18n.t('export.compileFailed', {
        model: 'Models/Crate.glb',
        reason: 'Le pont MCP s’est arrêté pendant la compilation',
      }),
    ])
  })

  it('gives a person the state in their words when the job gave no reason', async () => {
    holding({ ...CRATE, state: 'failed', error: null })

    const refusal = await refusalOf(exported())

    expect(refusal?.message).toMatch(/Models\/Crate\.glb \(into Models\/Crate\) failed —/)
    expect(refusal?.toPerson).toEqual([
      i18n.t('export.compileFailed', {
        model: 'Models/Crate.glb',
        reason: i18n.t('jobs.status.failed'),
      }),
    ])
  })

  // The game would ship a model that no longer matches its source.
  it('is refused by a model whose latest compile ended short of done before it', async () => {
    holding(
      { ...CRATE, state: 'cancelled', error: i18n.t('compile.cancelled') },
      compileJob('crate-before', 'done', { source: CRATE.source, target: CRATE.target }),
    )

    const refusal = await refusalOf(exported())

    expect(refusal?.message).toMatch(/Models\/Crate\.glb \(into Models\/Crate\) was cancelled —/)
    expect(refusal?.toPerson).toEqual([
      i18n.t('export.compileCancelled', { model: 'Models/Crate.glb' }),
    ])
  })

  it('takes a model compiled again since its compile failed', async () => {
    holding({ ...CRATE, id: 'again', state: 'done' }, { ...CRATE, state: 'failed' })

    await expect(exported()).resolves.toEqual(QUIET)
  })
})
