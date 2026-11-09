import { describe, expect, it } from 'vitest'
import { foldForFileName } from './fileName'

describe('a file name folded', () => {
  it('reads one name typed composed or decomposed, in either case, as one', () => {
    expect(foldForFileName('Été.mtlx')).toBe(foldForFileName('Été.MTLX'))
  })

  // Another tab hears a held name already folded, and folds it again: it must name the same file.
  it('folds to itself once folded', () => {
    for (const name of ['T̈itre.mtlx', 'W̊ind', 'İ̧le', 'Ϊ́on', 'Été']) {
      const folded = foldForFileName(name)
      expect(foldForFileName(folded)).toBe(folded)
    }
  })
})
