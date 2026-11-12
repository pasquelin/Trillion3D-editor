import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { EngineSchema } from '@/engine/engineSchema'
import { createComponent } from '@/model/factory'
import { askedPatch, changedProps, checkComponents } from './componentObjects'

let loaded: EngineSchema | null = null

// The schema as the check reads it: in, or refused while on its way (`requireEngineSchema`).
vi.mock('@/engine/engineSchema', async importOriginal => ({
  ...(await importOriginal<typeof import('@/engine/engineSchema')>()),
  requireEngineSchema: () => {
    if (!loaded) throw new Error('The engine schema is still loading')
    return loaded
  },
}))

// `as`: the one class a streaming source's check reads of the schema.
const schema = {
  objects: { streamingSource: { priority: { type: 'integer', minimum: 0, maximum: 255 } } },
} as unknown as EngineSchema

beforeEach(() => {
  loaded = null
})

describe("an engine object component's settings", () => {
  it('ask nothing of the schema with no value to check, nor for a component of the editor', () => {
    expect(() =>
      checkComponents([
        { type: 'streamingSource', props: {} },
        { type: 'rotator', props: { speed: [0, 1, 0] } },
      ]),
    ).not.toThrow()
  })

  it('are refused while the schema is on its way', () => {
    expect(() => checkComponents([{ type: 'streamingSource', props: { priority: 5 } }])).toThrow(
      'still loading',
    )
  })

  it('are checked once the schema is in', () => {
    loaded = schema
    expect(() =>
      checkComponents([{ type: 'streamingSource', props: { priority: 5 } }]),
    ).not.toThrow()
    expect(() => checkComponents([{ type: 'streamingSource', props: { priority: 900 } }])).toThrow(
      'priority must be at most 255',
    )
  })

  it('changed are those that differ from the ones held', () => {
    expect(changedProps({ priority: 5, grids: ['A'] }, { priority: 6, grids: ['A'] })).toEqual({
      priority: 6,
    })
  })
})

describe('the components an actor patch gives', () => {
  const held = { ...createComponent('streamingSource', { priority: 5, dropped: 1 }), id: 'c1' }

  it('asks the props one changes of the component it holds, all of a new one', () => {
    const changed = { ...held, props: { priority: 6, dropped: 1 } }
    const fresh = { ...createComponent('streamingSource', { priority: 7 }), id: 'c2' }
    const { asked } = askedPatch({ components: [changed, fresh] }, () => [[held]])
    expect(asked).toEqual([
      { type: 'streamingSource', props: { priority: 6 } },
      { type: 'streamingSource', props: { priority: 7 } },
    ])
  })

  it('asks a prop held as it was where one actor it is written on does not hold it so', () => {
    const other = { ...held, props: { priority: 5 } }
    const { asked } = askedPatch({ components: [held] }, () => [[held], [other]])
    expect(asked).toEqual([{ type: 'streamingSource', props: { dropped: 1 } }])
    expect(askedPatch({ components: [held] }, () => [[held], []]).asked).toEqual([
      { type: 'streamingSource', props: held.props },
    ])
  })

  it('asks nothing of a component of the editor', () => {
    const rotator = createComponent('rotator')
    expect(askedPatch({ components: [rotator] }).asked).toEqual([])
  })

  it('stores them without an engine setting null, and asks nothing of a patch giving none', () => {
    const given = { ...held, props: { priority: null } }
    const { patch } = askedPatch({ components: [given] })
    expect(patch.components).toEqual([{ ...held, props: {} }])
    expect(askedPatch({ name: 'Crate' })).toEqual({ patch: { name: 'Crate' }, asked: [] })
  })
})
