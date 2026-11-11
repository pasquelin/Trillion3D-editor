import { describe, expect, it } from 'vitest'
import { fieldsByName, loadEngine } from './loadEngine'

const BUNDLE = new URL('../../public/engine/engine.js', import.meta.url).href

// One module per test file: this one starts with no engine loaded.
describe('the engine of a page', () => {
  it('is tried again at the address the next call asks, once a load failed', async () => {
    await expect(loadEngine(new URL('./no-engine-here.js', BUNDLE).href)).rejects.toThrow()
    expect(() => fieldsByName()).toThrow(/not loaded/)

    const engine = await loadEngine(BUNDLE)
    expect(typeof engine.fields).toBe('function')
    expect(fieldsByName()).toBe(await engine.fields())
    expect(await loadEngine(new URL('./no-engine-here.js', BUNDLE).href)).toBe(engine)
  })
})
