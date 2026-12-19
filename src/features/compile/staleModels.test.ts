import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { isStaleCache, loadModel } from '@/runtime/build'
import { startStaleModelRecompile } from './staleModels'

const { runAction, writeLog } = vi.hoisted(() => ({
  runAction: vi.fn(),
  writeLog: vi.fn(),
}))
vi.mock('@/core/actions/registry', () => ({ runAction }))
vi.mock('@/stores/editor', () => ({ writeLog }))

const HERO = 'Models/Hero/native/full/manifest.json'

/** The engine's refusal of a cache, as `scene.load` throws it. */
const refusal = (code: string) =>
  Object.assign(new Error('Cache texture levels are version 12, this runtime reads 13'), { code })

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
  let stop: () => void
  beforeEach(() => {
    runAction.mockReset().mockResolvedValue({ ok: true, data: {} })
    writeLog.mockReset()
    stop = startStaleModelRecompile()
  })
  afterEach(() => stop())

  it('knows the engine refusals a compile again cures', () => {
    expect(isStaleCache(refusal('STALE_CACHE'))).toBe(true)
    expect(isStaleCache(refusal('UNSUPPORTED_FORMAT'))).toBe(true)
    expect(isStaleCache(refusal('RESOURCE_HTTP_ERROR'))).toBe(false)
    expect(isStaleCache('STALE_CACHE')).toBe(false)
  })

  it('compiles again a model whose cache an older compiler wrote, once', async () => {
    await loadFailing(refusal('STALE_CACHE'))
    expect(runAction).toHaveBeenCalledWith('compile.rebuild', { model: 'Models/Hero' }, 'ui')
    // Refused again after its compile: said in the log, never compiled again in a loop.
    await loadFailing(refusal('STALE_CACHE'))
    expect(runAction).toHaveBeenCalledTimes(1)
    expect(writeLog).toHaveBeenCalledWith(
      'error',
      'compile',
      expect.stringContaining('Models/Hero'),
    )
  })

  it('leaves any other failure to the console', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
    await loadFailing(refusal('RESOURCE_HTTP_ERROR'))
    expect(runAction).not.toHaveBeenCalled()
    expect(warn).toHaveBeenCalledOnce()
    warn.mockRestore()
  })
})
