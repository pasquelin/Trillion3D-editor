import { describe, expect, it, vi } from 'vitest'
import { z } from 'zod'
import { allActions, defineAction, registerActions } from '@/core/actions/registry'
import { startAsNewWorker } from './sharedWorker-fixtures'

describe('a file that shares its worker', () => {
  it('finds none of the global members the file before left', () => {
    const language = navigator.language
    const fetchBefore = globalThis.fetch
    Reflect.set(globalThis, 'leftBehind', true)
    Object.defineProperty(navigator, 'gpu', { value: {}, configurable: true })
    Object.defineProperty(navigator, 'language', { value: 'xx', configurable: true })
    globalThis.fetch = vi.fn()

    startAsNewWorker()

    expect('leftBehind' in globalThis).toBe(false)
    expect(Object.hasOwn(navigator, 'gpu')).toBe(false)
    expect(navigator.language).toBe(language)
    expect(globalThis.fetch).toBe(fetchBefore)
  })

  it('finds no stub and the real clock', () => {
    vi.stubGlobal('stubbed', 1)
    vi.stubEnv('T3D_STUBBED', 'yes')
    vi.useFakeTimers()

    startAsNewWorker()

    expect('stubbed' in globalThis).toBe(false)
    expect(import.meta.env.T3D_STUBBED).toBeUndefined()
    expect(vi.isFakeTimers()).toBe(false)
  })

  it('hears no timer the file before left running', async () => {
    const heard = vi.fn()
    setTimeout(heard, 5)
    setInterval(heard, 5)

    startAsNewWorker()

    await new Promise(resolve => setTimeout(resolve, 30))
    expect(heard).not.toHaveBeenCalled()
  })

  it('evaluates its modules again, so a registry starts empty', async () => {
    const probe = defineAction({
      name: 'test.probe',
      title: 'actions.level.save',
      description: 'Stands for any action.',
      risk: 'read',
      input: z.object({}),
      run: () => null,
    })
    registerActions([probe])

    startAsNewWorker()

    const fresh = await import('@/core/actions/registry')
    expect(allActions()).toHaveLength(1)
    expect(fresh.allActions()).toEqual([])
  })
})
