import { describe, expect, it } from 'vitest'
import { loadEngine } from './loadEngine'

const BUNDLE = new URL('../../public/engine/engine.js', import.meta.url).href

// One module per test file: this one starts with no engine loaded.
describe('two loads of the engine at once', () => {
  it('try the second address when the first fails, and both get the engine', async () => {
    const first = loadEngine(new URL('./no-engine-here.js', BUNDLE).href)
    const second = loadEngine(BUNDLE)
    const [one, two] = await Promise.all([first, second])
    expect(one).toBe(two)
    expect(typeof one.fields).toBe('function')
  })
})
