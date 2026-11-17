import { describe, expect, it } from 'vitest'
import { createActor } from '@/model/factory'
import type { EditorMode } from '@/stores/editor'
import { modelShows, modeNameOf, modeShows, modesOf } from './documentModes'

const part = createActor('mesh')
const bone = createActor('bone')
const ON_BONES: EditorMode[] = ['skeleton', 'animation']
const ON_PARTS: EditorMode[] = ['select', 'sculpt']

describe('the modes of a tab', () => {
  it('gives a scene its landscape and foliage, a model its skeleton, motions and sculpting', () => {
    expect(modesOf('level', undefined)).toEqual(['select', 'landscape', 'foliage'])
    expect(modesOf('model', undefined)).toEqual(['select', 'skeleton', 'animation', 'sculpt'])
    expect(modesOf('avatar', undefined)).toEqual(['select'])
    expect(modesOf(null, undefined)).toEqual(['select'])
  })

  // The Landscape mode sculpts and paints the terrains: none of it while the terrain is off.
  it('offers a scene no Landscape mode while the project switches the terrain off', () => {
    expect(modesOf('level', { terrain: false })).toEqual(['select', 'foliage'])
    expect(modesOf('level', { physics: false })).toEqual(['select', 'landscape', 'foliage'])
    expect(modesOf('avatar', { terrain: false })).toEqual(['select'])
  })

  // The Animation mode shows a model's motions; its Skeleton mode edits bones, the file's data.
  it('offers a model no Animation mode while the project switches the animation off', () => {
    expect(modesOf('model', { animation: false })).toEqual(['select', 'skeleton', 'sculpt'])
    expect(modesOf('level', { animation: false })).toEqual(['select', 'landscape', 'foliage'])
  })

  it('calls a model’s Select its mesh, and a scene’s Select itself', () => {
    expect(modeNameOf('select', 'model')).toBe('mesh')
    expect(modeNameOf('select', 'level')).toBe('select')
    expect(modeNameOf('skeleton', 'model')).toBe('skeleton')
  })

  it('lists a model’s bones alone with its skeleton and motions, its parts alone otherwise', () => {
    for (const mode of ON_BONES) {
      expect(modelShows(mode)(bone), mode).toBe(true)
      expect(modelShows(mode)(part), mode).toBe(false)
    }
    for (const mode of ON_PARTS) {
      expect(modelShows(mode)(bone), mode).toBe(false)
      expect(modelShows(mode)(part), mode).toBe(true)
    }
    // A scene lists everything.
    expect(modeShows('select', false)).toBeNull()
  })
})
