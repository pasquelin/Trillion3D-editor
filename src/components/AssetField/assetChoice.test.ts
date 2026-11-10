import { describe, expect, it } from 'vitest'
import {
  assetNameOf,
  defaultLook,
  fileChoiceOf,
  foundChoices,
  listRows,
  searchable,
  type AssetChoice,
} from './assetChoice'

const WORDS = { used: 'Dans la scène', recent: 'Récents', all: 'Tous les fichiers' }

const files = (...paths: string[]): AssetChoice[] => paths.map(path => fileChoiceOf(path))

/** What the list reads, a group by its word between brackets. */
const read = (rows: ReturnType<typeof listRows>) =>
  rows.map(row => (row.kind === 'group' ? `[${row.label}]` : row.choice.name))

describe('the name of an asset', () => {
  // A compiled model is ONE asset, named by its folder as the Content Browser names it.
  it('names a compiled model by its folder, never its manifest', () => {
    expect(assetNameOf('Models/Hero/native/full/manifest.json')).toBe('Hero')
  })

  it('names a document by its title', () => {
    expect(assetNameOf('Scenes/Main.scene.json')).toBe('Main')
    expect(assetNameOf('GUI/HUD.ui.json')).toBe('HUD')
    expect(assetNameOf('Controls/character.input.json')).toBe('character')
    expect(assetNameOf('Scripts/Player.ts')).toBe('Player')
  })

  it('names any other file by its file name', () => {
    expect(assetNameOf('Images/brick.png')).toBe('brick.png')
    expect(assetNameOf('Sounds/rain.ogg')).toBe('rain.ogg')
  })

  // A field an agent filled with a path above the project: drawn missing, never thrown.
  it('names a string that is no path of the project as it is written', () => {
    expect(assetNameOf('../Images/rock.png')).toBe('../Images/rock.png')
  })
})

describe('how a field shows what it holds', () => {
  it('by picture where a kind it takes has one, by glyph where none does', () => {
    expect(defaultLook(['texture'])).toBe('preview')
    expect(defaultLook(['skybox', 'texture', 'video'])).toBe('preview')
    expect(defaultLook(['level'])).toBe('icon')
    expect(defaultLook(['script'])).toBe('icon')
  })
})

describe('the search of a field', () => {
  const choices = searchable(
    files('Images/Brique rouge.png', 'Images/Mousse.png', 'Sols/Dalle.png'),
  )

  it('keeps the files holding every word, in their name or their path, accents aside', () => {
    expect(foundChoices(choices, 'brique ROUGE').map(one => one.id)).toEqual([
      'Images/Brique rouge.png',
    ])
    expect(foundChoices(choices, 'sols').map(one => one.id)).toEqual(['Sols/Dalle.png'])
    expect(foundChoices(choices, 'mousse').map(one => one.name)).toEqual(['Mousse.png'])
  })

  // Words alone are searched: a full stop dictated at the end no longer finds nothing.
  it('reads the words typed, their punctuation aside', () => {
    expect(foundChoices(choices, 'mousse.').map(one => one.id)).toEqual(['Images/Mousse.png'])
  })

  it('keeps every file while nothing is typed', () => {
    expect(foundChoices(choices, '  ')).toHaveLength(3)
  })
})

describe('the order of a field’s list', () => {
  const all = files('Images/a.png', 'Images/b.png', 'Images/c.png', 'Images/d.png')

  it('lists the files the scene uses, then those picked lately, then the rest', () => {
    const rows = listRows(
      all,
      { used: new Set(['Images/c.png']), recent: ['Images/d.png', 'Images/c.png', 'Gone.png'] },
      WORDS,
    )

    expect(read(rows)).toEqual([
      '[Dans la scène]',
      'c.png',
      '[Récents]',
      'd.png',
      '[Tous les fichiers]',
      'a.png',
      'b.png',
    ])
  })

  it('lists the files alone, under no word, while nothing comes first', () => {
    expect(read(listRows(all, { used: new Set(), recent: [] }, WORDS))).toEqual([
      'a.png',
      'b.png',
      'c.png',
      'd.png',
    ])
  })

  // A model's own clips, the project's, the library's: each under its own word.
  it('keeps the groups a host gives its choices', () => {
    const clips: AssetChoice[] = [
      { id: 'Run', name: 'Run', file: false, group: 'Modèle' },
      { id: 'Anims/Jump.glb', name: 'Jump', file: true, group: 'Projet' },
    ]

    expect(read(listRows(clips, { used: new Set(), recent: [] }, WORDS))).toEqual([
      '[Modèle]',
      'Run',
      '[Projet]',
      'Jump',
    ])
  })
})
