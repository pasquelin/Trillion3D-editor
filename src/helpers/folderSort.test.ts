import { describe, expect, it } from 'vitest'
import type { FolderEntry } from '@shared/domain/folder'
import { entriesSorted, headerSort, sortedColumn } from './folderSort'

type Entry = FolderEntry & { size: number; modified: number }

const entry = (name: string, kind: FolderEntry['kind'], size = 0, modified = 0): Entry => ({
  path: name,
  name,
  kind,
  size,
  modified,
})

/** As the disk answers it: folders first, then by name, in the reader's own language. */
const listing: readonly Entry[] = [
  entry('Assets', 'folder'),
  entry('Repérages', 'folder'),
  entry('a3f1.gltf', 'file', 900, 3),
  entry('notes.txt', 'file', 20, 1),
  entry('zoo.png', 'file', 4000, 2),
]

const names = (rows: readonly Entry[]) => rows.map(one => one.name)

describe('the order the explorer draws', () => {
  /**
   * Sorted here even by default, because the whole-folder readers walk several folders at once:
   * what they hand back is ordered within each level and interleaved between them, in whatever
   * order the reads came home. Trusting the disk drew a project differently on every launch.
   */
  it('orders the rows itself rather than trusting the order it was handed', () => {
    const scrambled = [entry('notes.txt', 'file'), entry('Repérages', 'folder')]

    expect(names(entriesSorted(scrambled, null, 'fr'))).toEqual(['Repérages', 'notes.txt'])
  })

  // Folders stay first the other way round too: reversing that is a different browser.
  it('turns the names around without mixing files into the folders', () => {
    expect(names(entriesSorted(listing, 'nameDesc', 'fr'))).toEqual([
      'Repérages',
      'Assets',
      'zoo.png',
      'notes.txt',
      'a3f1.gltf',
    ])
  })

  it('orders by weight, the heaviest first, folders still on top', () => {
    expect(names(entriesSorted(listing, 'sizeDesc', 'fr'))).toEqual([
      'Assets',
      'Repérages',
      'zoo.png',
      'a3f1.gltf',
      'notes.txt',
    ])
  })

  it('orders by the last change, the latest first', () => {
    expect(names(entriesSorted(listing, 'modifiedDesc', 'fr')).slice(2)).toEqual([
      'a3f1.gltf',
      'zoo.png',
      'notes.txt',
    ])
  })

  /** The words the Type column shows, not the kinds' keys: the order a reader checks by eye. */
  it('orders by the word for each kind, names breaking a tie', () => {
    const kinds: Record<string, string> = {
      'a3f1.gltf': 'Modèle 3D',
      'notes.txt': 'Texte',
      'zoo.png': 'Image',
    }
    const word = (one: Entry) => kinds[one.name] ?? 'Dossier'

    expect(names(entriesSorted(listing, 'type', 'fr', word)).slice(2)).toEqual([
      'zoo.png',
      'a3f1.gltf',
      'notes.txt',
    ])
  })

  it('reads an order no longer offered as the names, A to Z', () => {
    expect(sortedColumn('scene')).toEqual({ column: 'name', descending: false })
  })
})

describe('a column title pressed', () => {
  it('starts the way a reader looks the column up', () => {
    expect(headerSort('name', 'type')).toBe('type')
    expect(headerSort('name', 'size')).toBe('sizeDesc')
    expect(headerSort('name', 'modified')).toBe('modifiedDesc')
  })

  it('turns the order round when it is pressed again', () => {
    expect(headerSort('name', 'name')).toBe('nameDesc')
    expect(headerSort('nameDesc', 'name')).toBe('name')
    expect(headerSort('sizeDesc', 'size')).toBe('size')
  })
})
