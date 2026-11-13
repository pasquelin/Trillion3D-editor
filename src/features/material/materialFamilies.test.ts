import { describe, expect, it } from 'vitest'
import { categoryOf, PALETTE_CATEGORIES } from '@/model/materialNodeTable'
import { familyLook } from './materialFamilies'

/** A kind of each family, read off the table: `familyLook` takes a kind, not a family. */
const KINDS = [
  'scalarParameter',
  'functionCall',
  'constant',
  'textureSample',
  'time',
  'worldPosition',
  'add',
  'sine',
  'dot',
  'fresnel',
  'if',
]

describe('the families of material nodes', () => {
  it('gives every family found its own hue, its own glyph and its own header', () => {
    const looks = KINDS.map(familyLook)
    expect(new Set(KINDS.map(categoryOf)).size).toBe(KINDS.length)
    expect(new Set(looks.map(look => look.ink)).size).toBe(KINDS.length)
    expect(new Set(looks.map(look => look.icon)).size).toBe(KINDS.length)
    expect(new Set(looks.map(look => look.header)).size).toBe(KINDS.length)
  })

  it('keeps every family off the material node’s violet and the selection’s blue', () => {
    const inks = KINDS.map(kind => familyLook(kind).ink)
    expect(inks).not.toContain('text-domain-materials')
    expect(inks).not.toContain('text-info')
    expect(inks).not.toContain('text-accent')
    expect(familyLook('fresnel')).toMatchObject({
      ink: 'text-domain-effects',
      tile: 'bg-domain-effects/15',
      header: 'bg-domain-effects/30',
    })
    expect(familyLook('time')).toMatchObject({
      ink: 'text-domain-input',
      tile: 'bg-domain-input/15',
      header: 'bg-domain-input/30',
    })
  })

  it('files the per-instance values with the world’s, beside the object’s position', () => {
    expect(['perInstanceRandom', 'perInstanceFadeAmount'].map(categoryOf)).toEqual([
      categoryOf('objectPosition'),
      categoryOf('objectPosition'),
    ])
  })

  it('leaves a kind no family claims in the family that says nothing', () => {
    expect(categoryOf('not-a-kind')).toBe('other')
    expect(PALETTE_CATEGORIES).toContain('other')
    expect(familyLook('not-a-kind').ink).toBe('text-muted')
  })
})
