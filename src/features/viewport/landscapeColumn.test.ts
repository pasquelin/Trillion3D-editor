import { describe, expect, it } from 'vitest'
import type { ArmedWorld } from '@/features/landscape/landscapeStore'
import type { ReliefLayer, TerrainEditLayer, WorldLayer } from '@/model/world'
import type { LandscapeTool } from '@/features/landscape/landscapeStore'
import { landscapeColumnFacts, landscapeToolNeed, type LandscapeFacts } from './landscapeTools'

const facts = (patch: Partial<LandscapeFacts> = {}): LandscapeFacts => ({
  terrains: 1,
  scatters: 1,
  freeEdit: true,
  otherMask: false,
  ...patch,
})

describe('what a landscape tool waits on', () => {
  // `terrainOps.ts`, `strokeEdit`: `no enabled, unlocked edit layer`.
  it.each<LandscapeTool>([
    'raise',
    'erase',
    'smooth',
    'flatten',
    'erosion',
    'hydro',
    'noise',
    'region',
    'paint',
  ])('%s waits on an edit it can write into', tool => {
    expect(landscapeToolNeed(tool, facts({ freeEdit: false }))).toBe('edit')
    expect(landscapeToolNeed(tool, facts())).toBeNull()
  })

  // Their panel says so on its own button: the tool only arms its settings.
  it.each<LandscapeTool>(['ramp', 'mirror', 'copy', 'paintGround', 'generate', 'resize'])(
    '%s does not',
    tool => {
      expect(landscapeToolNeed(tool, facts({ freeEdit: false }))).toBeNull()
    },
  )

  // `terrainOps.ts`: `has a ${kind} mask; set a painted one first`.
  it('Paint mask waits on a mask that can be painted', () => {
    expect(landscapeToolNeed('paint', facts({ otherMask: true }))).toBe('paintedMask')
    expect(landscapeToolNeed('raise', facts({ otherMask: true }))).toBeNull()
  })

  it('a terrain comes first, then what it holds', () => {
    expect(landscapeToolNeed('raise', facts({ terrains: 0, freeEdit: false }))).toBe('terrain')
    expect(landscapeToolNeed('create', facts({ terrains: 0 }))).toBeNull()
  })
})

const edit = (patch: Partial<TerrainEditLayer> = {}) =>
  ({ id: 'e1', enabled: true, locked: false, mask: null, ...patch }) as TerrainEditLayer // the fields read

const terrain = (edits: TerrainEditLayer[], patch: Partial<ReliefLayer> = {}): WorldLayer =>
  ({
    kind: 'relief',
    id: 't1',
    enabled: true,
    locked: { sculpt: false },
    edits,
    ...patch,
  }) as WorldLayer // as above

describe('the facts read from the layers', () => {
  it('a brush with none armed takes the first terrain, as `armedFor` does', () => {
    expect(landscapeColumnFacts([terrain([edit()])], null).freeEdit).toBe(true)
    expect(landscapeColumnFacts([terrain([edit({ locked: true })])], null).freeEdit).toBe(false)
    expect(landscapeColumnFacts([terrain([])], null).freeEdit).toBe(false)
  })

  it('a locked terrain writes nowhere', () => {
    const locked = terrain([edit()], { locked: { sculpt: true } } as Partial<ReliefLayer>) // the field read
    expect(landscapeColumnFacts([locked], null).freeEdit).toBe(false)
  })

  it('reads the mask of the edit the brush would write into', () => {
    const slope = edit({ mask: { kind: 'slope' } as TerrainEditLayer['mask'] }) // the field read
    const armed: ArmedWorld = { kind: 'relief', id: 't1', editId: 'e1' }
    expect(landscapeColumnFacts([terrain([slope])], armed).otherMask).toBe(true)
    const painted = edit({ mask: { kind: 'painted' } as TerrainEditLayer['mask'] }) // as above
    expect(landscapeColumnFacts([terrain([painted])], armed).otherMask).toBe(false)
    expect(landscapeColumnFacts([terrain([edit()])], armed).otherMask).toBe(false)
  })
})
