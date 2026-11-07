import { describe, expect, it } from 'vitest'
import { i18n } from '@/i18n/i18n'
import { entryFacts } from './entryFacts'

// The suites run in French (`setup-fixtures.ts`), the reference language.
const t = i18n.t.bind(i18n)
const IMAGE: Parameters<typeof entryFacts>[0] = {
  path: 'Images/Walls/brick.png',
  kind: 'file',
  asset: 'texture',
  size: 2048,
  modified: Date.UTC(2026, 10, 6, 9, 30),
}

describe("a file's tooltip", () => {
  it('says its type, its size and when it changed', () => {
    const facts = entryFacts(IMAGE, t, 'fr', false)

    expect(facts).toMatch(/^Image · 2,0\u00a0Kio · modifié le /)
    expect(facts).not.toContain('Dans ')
  })

  it('adds the folder it lives in when a search found it', () => {
    expect(entryFacts(IMAGE, t, 'fr', true)).toMatch(/ · Dans Images\/Walls$/)
  })

  /** What the store does not keep is left out rather than shown as nothing. */
  it('names a model by its kind and leaves out a size and a date the store does not keep', () => {
    const model = { ...IMAGE, path: 'Models/Hero', manifest: 'm', size: 0, modified: 0 }

    expect(entryFacts(model, t, 'fr', false)).toBe('Modèle 3D')
  })
})
