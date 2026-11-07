import { describe, expect, it } from 'vitest'
import { createComponent, lightActor, meshActor } from './factory'
import { actorMatches, actorProperty } from './findActors'

const red = meshActor('box', 'Red Crate')
red.material.color = '#FF2200'
red.tags = ['loot']
red.components = [createComponent('script', { source: 'Scripts/Spin.ts' })]
const lamp = lightActor('point', 'Lamp')

describe('Find in Level', () => {
  it('keeps finding by name, tag and kind', () => {
    expect(actorMatches(red, { name: 'crate' })).toBe(true)
    expect(actorMatches(red, { tag: 'loot', kind: 'mesh' })).toBe(true)
    expect(actorMatches(lamp, { kind: 'mesh' })).toBe(false)
  })

  it('finds by the value at a dotted path, a text by a part of it in any case', () => {
    expect(actorMatches(red, { property: 'material.color', value: '#ff22' })).toBe(true)
    expect(actorMatches(red, { property: 'material.color', value: '#00ff00' })).toBe(false)
    expect(actorMatches(lamp, { property: 'intensity', value: lamp.intensity })).toBe(true)
    expect(actorMatches(lamp, { property: 'castShadow', value: !lamp.castShadow })).toBe(false)
  })

  it('finds the actors that have a property at all when no value is given', () => {
    expect(actorMatches(lamp, { property: 'intensity' })).toBe(true)
    expect(actorMatches(red, { property: 'intensity' })).toBe(false)
  })

  it('lets a star stand for any key or index', () => {
    const query = { property: 'components.*.props.source', value: 'spin.ts' }
    expect(actorMatches(red, query)).toBe(true)
    expect(actorProperty(red, query.property)).toEqual(['Scripts/Spin.ts'])
  })

  it('finds a value anywhere when no path is given, and a word in any text', () => {
    expect(actorMatches(red, { value: 'Scripts/Spin' })).toBe(true)
    expect(actorMatches(red, { text: 'SPIN' })).toBe(true)
    expect(actorMatches(lamp, { text: 'spin' })).toBe(false)
  })

  it('answers every part given at once', () => {
    expect(actorMatches(red, { name: 'crate', text: 'loot', kind: 'light' })).toBe(false)
  })
})
