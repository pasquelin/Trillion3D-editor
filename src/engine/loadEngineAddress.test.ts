import { describe, expect, it } from 'vitest'
import { loadEngine } from './loadEngine'

const BUNDLE = new URL('../../public/engine/engine.js', import.meta.url).href

// One module per test file: this one starts with no engine loaded.
describe('a load asked for at a given address', () => {
  it('is not turned to the editor’s own by a call that names none meanwhile', async () => {
    const given = loadEngine(BUNDLE)
    const unnamed = loadEngine()
    const [one, two] = await Promise.all([given, unnamed])
    expect(one).toBe(two)
  })
})
