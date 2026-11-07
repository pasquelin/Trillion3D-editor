import { describe, expect, it } from 'vitest'
import { checkDocumentName, freeDocumentName, untitledDocumentName } from './documentNames'

describe('checkDocumentName', () => {
  it('refuses a name the folder already holds, whatever its case', () => {
    expect(checkDocumentName('hud', '.ui.json', ['HUD.ui.json'])).toBe('duplicate')
  })

  it('refuses a name the editor would rewrite rather than cleaning it', () => {
    expect(checkDocumentName('a/b', '.ts', [])).toBe('invalid')
  })

  it('refuses a blank name', () => {
    expect(checkDocumentName('   ', '.ts', [])).toBe('empty')
  })

  it('takes a name another kind holds: the extension tells the two files apart', () => {
    expect(checkDocumentName('Main', '.ts', ['Main.scene.json'])).toBeNull()
  })
})

describe('untitledDocumentName', () => {
  it('steps over the numbers the folder already holds', () => {
    const taken = ['Scène 1.scene.json', 'scène 2.scene.json']

    expect(untitledDocumentName(taken, 'Scène', '.scene.json')).toBe('Scène 3')
  })
})

describe('freeDocumentName', () => {
  it('takes the words of the starting point while they are free', () => {
    expect(freeDocumentName([], 'Fumée', '.particles.json')).toBe('Fumée')
  })

  it('steps over the names the folder holds, whatever their case', () => {
    const taken = ['fumée.particles.json', 'Fumée-2.particles.json']

    expect(freeDocumentName(taken, 'Fumée', '.particles.json')).toBe('Fumée-3')
  })

  it('cleans what a file name cannot hold', () => {
    expect(checkDocumentName(freeDocumentName([], 'Feu / braises', '.ts'), '.ts', [])).toBeNull()
  })
})
