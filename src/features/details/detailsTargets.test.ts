import { describe, expect, it } from 'vitest'
import { mergedInto } from '@/model/engineFields'
import { meshActor } from '@/model/factory'
import { changesOf, commonFields, mixedKeys, mixedTransformAxes } from './detailsTargets'

describe('fields shared by several actors', () => {
  it('keeps only what every one has, and names where they disagree', () => {
    const own = [
      { name: 'width', value: 1 },
      { name: 'height', value: 2 },
      { name: 'depth', value: 3 },
    ]
    const others = [
      [
        { name: 'width', value: 1 },
        { name: 'height', value: 5 },
      ],
    ]

    expect(commonFields(own, others)).toEqual([
      { name: 'width', value: 1 },
      { name: 'height', value: 2, mixed: true },
    ])
  })

  it('compares vectors by value', () => {
    const own = [{ name: 'scale', value: [1, 1, 1] satisfies [number, number, number] }]
    const others = [[{ name: 'scale', value: [1, 1, 1] satisfies [number, number, number] }]]

    expect(commonFields(own, others)[0]?.mixed).toBeUndefined()
  })

  it('finds a field another actor lists elsewhere', () => {
    const own = [
      { name: 'width', value: 1 },
      { name: 'height', value: 2 },
    ]
    const others = [
      [
        { name: 'height', value: 2 },
        { name: 'width', value: 4 },
      ],
    ]

    expect(commonFields(own, others)).toEqual([
      { name: 'width', value: 1, mixed: true },
      { name: 'height', value: 2 },
    ])
  })
})

describe('an optional field of several actors, the anchor holding nothing', () => {
  it('is no longer unset once another holds a value, so its reset stays', () => {
    const own = [{ name: 'mass', value: 1, optional: true, unset: true }]
    const others = [[{ name: 'mass', value: 5, optional: true }]]
    const [field] = commonFields(own, others)
    expect(field?.mixed).toBe(true)
    expect(field?.unset).toBeFalsy()
  })

  it('stays unset where none holds a value', () => {
    const own = [{ name: 'mass', value: 1, optional: true, unset: true }]
    const [field] = commonFields(own, [[{ name: 'mass', value: 1, optional: true, unset: true }]])
    expect(field?.unset).toBe(true)
  })
})

describe('engine fields of several actors', () => {
  it('names the keys one of them sets otherwise, an unset key included', () => {
    expect([
      ...mixedKeys([{ mobility: 'static', a: 1 }, { mobility: 'movable', a: 1 }, {}]),
    ]).toEqual(['mobility', 'a'])
    expect(mixedKeys([{ a: 1 }]).size).toBe(0)
  })

  it('answers one empty set wherever they agree, which a memoised form keeps', () => {
    expect(mixedKeys([{ a: 1 }, { a: 1 }])).toBe(mixedKeys([{ a: 1 }]))
  })
})

describe('transforms of several actors', () => {
  it('names each axis they disagree on', () => {
    const one = meshActor('box', 'A')
    const other = {
      ...one,
      transform: { ...one.transform, position: [0, 2, 0] satisfies [number, number, number] },
    }

    expect(mixedTransformAxes([one, other])).toBe('position.y')
    expect(mixedTransformAxes([one])).toBe('')
  })
})

describe('a change carried into another actor’s own value', () => {
  it('lays down the keys a patch names, at any depth, and keeps the others', () => {
    const own = { responses: { avatar: 'overlap', camera: 'block' }, enabled: 'queryOnly' }

    expect(mergedInto(own, { responses: { camera: 'block', visibility: 'overlap' } })).toEqual({
      responses: { avatar: 'overlap', camera: 'block', visibility: 'overlap' },
      enabled: 'queryOnly',
    })
    expect(mergedInto({ a: 1, b: 2 }, { b: undefined })).toEqual({ a: 1 })
    expect(mergedInto({ type: 'sphere' }, [1, 2])).toEqual([1, 2])
  })

  it('reads off a whole value only the keys that moved, at any depth', () => {
    const before = { profile: 'Custom', responses: { camera: 'ignore' } }
    const after = { profile: 'Custom', responses: { camera: 'ignore', visibility: 'overlap' } }

    expect(changesOf(before, after)).toEqual({ responses: { visibility: 'overlap' } })
    expect(changesOf({ a: 1, b: 2 }, { a: 1 })).toEqual({ b: null })
    expect(changesOf(1, 2)).toBe(2)
  })
})
