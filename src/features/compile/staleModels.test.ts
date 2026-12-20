import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { isStaleCache, loadModel } from '@/runtime/build'
import { startStaleModelRecompile } from './staleModels'

const { runAction, writeLog, jobs, projects } = vi.hoisted(() => ({
  runAction: vi.fn(),
  writeLog: vi.fn(),
  jobs: { list: [] as { target: string; state: string }[] },
  projects: { change: () => {} },
}))
vi.mock('@/core/actions/registry', () => ({ runAction }))
vi.mock('@/stores/editor', () => ({ writeLog }))
vi.mock('@/stores/project', () => ({
  onProjectChange: (listener: () => void) => {
    projects.change = listener
    return () => {}
  },
}))
vi.mock('./compileStore', () => ({
  useCompileStore: { getState: () => ({ jobs: jobs.list }) },
  newestCompileOf: (list: typeof jobs.list, take: (job: (typeof jobs.list)[number]) => boolean) =>
    list.filter(take).at(-1) ?? null,
  isFinal: (job: { state: string }) => job.state === 'done' || job.state === 'failed',
}))

const HERO = 'Models/Hero/native/full/manifest.json'

/** The engine's refusal of a cache, as `scene.load` throws it. */
const refusal = (code: string, details: Record<string, unknown> = {}) =>
  Object.assign(new Error('Cache texture levels are version 12, this runtime reads 13'), {
    code,
    details,
  })

/** A model actor's group naming `source`, ready to load. */
const groupOf = (source: string) =>
  ({ userData: { t3dModelSource: source }, add: vi.fn(), name: 'Hero' }) as unknown as Parameters<
    typeof loadModel
  >[1] // the group as loadModel reads it: its user data and its add

const assets = { url: async (path: string) => `blob:${path}` } as unknown as Parameters<
  typeof loadModel
>[2] // the one call loadModel makes of its assets

/** Loads the Hero into a scene whose `load` fails with `error`. */
const loadFailing = (error: Error) =>
  loadModel({ load: () => Promise.reject(error) }, groupOf(HERO), assets)

describe('stale model caches', () => {
  let stop: (() => void) | null
  let warn: ReturnType<typeof vi.spyOn>
  beforeEach(() => {
    runAction.mockReset().mockResolvedValue({ ok: true, data: {} })
    writeLog.mockReset()
    jobs.list = []
    warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
    stop = startStaleModelRecompile()
  })
  afterEach(() => {
    stop?.()
    warn.mockRestore()
  })

  it('knows the refusal a compile again cures, and no other', () => {
    expect(isStaleCache(refusal('STALE_CACHE'))).toBe(true)
    // A format under the oldest the engine reads is an older compiler's; one above, a later
    // editor's, which a compile here would put an older cache in the place of.
    expect(isStaleCache(refusal('UNSUPPORTED_FORMAT', { formatVersion: 10 }))).toBe(true)
    expect(isStaleCache(refusal('UNSUPPORTED_FORMAT', { formatVersion: 15 }))).toBe(false)
    expect(isStaleCache(refusal('UNSUPPORTED_FORMAT'))).toBe(false)
    expect(isStaleCache(refusal('RESOURCE_HTTP_ERROR'))).toBe(false)
    expect(isStaleCache('STALE_CACHE')).toBe(false)
  })

  it('compiles again a model whose cache an older compiler wrote, outside any gesture', async () => {
    await loadFailing(refusal('STALE_CACHE'))
    expect(runAction).toHaveBeenCalledWith('compile.rebuild', { model: 'Models/Hero' }, 'ui', null)
    expect(warn).not.toHaveBeenCalled()
  })

  it('lets the refusals of its other objects wait for the compile, said nowhere', async () => {
    await Promise.all([loadFailing(refusal('STALE_CACHE')), loadFailing(refusal('STALE_CACHE'))])
    jobs.list = [{ target: 'Models/Hero', state: 'compiling' }]
    await loadFailing(refusal('STALE_CACHE'))
    expect(runAction).toHaveBeenCalledTimes(1)
    expect(writeLog).not.toHaveBeenCalled()
  })

  it('says a refusal after the compile once, never compiling again in a loop', async () => {
    await loadFailing(refusal('STALE_CACHE'))
    jobs.list = [{ target: 'Models/Hero', state: 'done' }]
    await loadFailing(refusal('STALE_CACHE'))
    await loadFailing(refusal('STALE_CACHE'))
    expect(runAction).toHaveBeenCalledTimes(1)
    expect(writeLog).toHaveBeenCalledOnce()
    expect(writeLog).toHaveBeenCalledWith(
      'error',
      'compile',
      expect.stringContaining('Models/Hero'),
    )
  })

  it('compiles in the next project a model the last one was still asking for', async () => {
    let answer = (_: unknown) => {}
    runAction.mockReturnValueOnce(new Promise(resolve => (answer = resolve)))
    await loadFailing(refusal('STALE_CACHE'))
    projects.change()
    answer({ ok: true, data: {} })
    await new Promise(resolve => setTimeout(resolve, 0))
    await loadFailing(refusal('STALE_CACHE'))
    expect(runAction).toHaveBeenCalledTimes(2)
    expect(writeLog).not.toHaveBeenCalled()
  })

  it('says it in the console where no editor follows: the exported game', async () => {
    stop?.()
    stop = null
    await loadFailing(refusal('STALE_CACHE'))
    expect(runAction).not.toHaveBeenCalled()
    expect(warn).toHaveBeenCalledOnce()
  })

  it('leaves any other failure to the console', async () => {
    await loadFailing(refusal('RESOURCE_HTTP_ERROR'))
    expect(runAction).not.toHaveBeenCalled()
    expect(warn).toHaveBeenCalledOnce()
  })
})
