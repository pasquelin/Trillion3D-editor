import { describe, expect, it } from 'vitest'
import { DEFAULT_COLLECTION_STATE } from '@/helpers/collectionState'
import {
  entriesOfKinds,
  inCollection,
  kindFilters,
  toggledKind,
  withKindFilters,
} from './contentFilters'
import type { ListedEntry } from './fileOps'

const entry = (
  path: string,
  asset: ListedEntry['asset'],
  extra: Partial<ListedEntry> = {},
): ListedEntry => ({
  path,
  name: path.split('/').at(-1) ?? path,
  kind: asset === 'folder' ? 'folder' : 'file',
  size: 1,
  modified: 0,
  asset,
  ...extra,
})

const brick = entry('Images/brick.png', 'texture')
const hit = entry('Audio/hit.ogg', 'audio')
const images = entry('Images', 'folder')
const hero = entry('Models/Hero', 'model', { manifest: 'Models/Hero/native/full/manifest.json' })

describe('type filters', () => {
  it('turns kinds on and off, and drops the facet once none is left', () => {
    const on = toggledKind(toggledKind(DEFAULT_COLLECTION_STATE, 'audio'), 'texture')
    expect(kindFilters(on)).toEqual(['texture', 'audio'])
    expect(toggledKind(toggledKind(on, 'audio'), 'texture').selections).toEqual({})
  })

  /** A restored view may hold a kind that no longer exists: it narrows to nothing, unseen. */
  it('reads only kinds the editor knows', () => {
    const stale = { ...DEFAULT_COLLECTION_STATE, selections: { kind: ['texture', 'gone'] } }
    expect(kindFilters(stale)).toEqual(['texture'])
    expect(withKindFilters(stale, []).selections).toEqual({})
  })

  /** A view saved before the ragdoll asset took its name keeps filtering on it, once. */
  it('reads a kind saved under its earlier name as the one it took', () => {
    const saved = ['texture', 'physicsAsset', 'ragdollAsset']
    const stale = { ...DEFAULT_COLLECTION_STATE, selections: { kind: saved } }
    expect(kindFilters(stale)).toEqual(['texture', 'ragdollAsset'])
  })

  /** Filtered recursively: files only, folders are no kind. */
  it('keeps the files of the kinds kept, never a folder', () => {
    expect(entriesOfKinds([images, brick, hit], ['texture'])).toEqual([brick])
  })
})

describe('what a collection holds', () => {
  it('holds a file by its path, never a folder of that path', () => {
    const members = new Set(['Images/brick.png', 'Images'])
    expect(inCollection(brick, members)).toBe(true)
    expect(inCollection(images, members)).toBe(false)
  })

  /** A model compiled again may name another cache: its folder is what it is known by. */
  it('holds a compiled model by any path under its folder', () => {
    expect(inCollection(hero, new Set(['Models/Hero/native/lite/manifest.json']))).toBe(true)
    expect(inCollection(hero, new Set(['Models/Heroine/a.glb']))).toBe(false)
  })
})
