import { describe, expect, it } from 'vitest'
import { paletteEntry, paletteFound } from './MaterialPalette'

const entries = [
  paletteEntry('lerp', ['Interpolation linéaire', 'a vers b selon alpha', 'Math']),
  paletteEntry('panner', ['Panoramique', 'fait glisser les coordonnées', 'Coordonnées']),
]
const found = (query: string) => paletteFound(entries, query)

describe('the palette search', () => {
  it('finds a kind by every word typed, in its name or in what it does, accents aside', () => {
    expect(found('interpolation lineaire')).toEqual(['lerp'])
    expect(found('ALPHA math')).toEqual(['lerp'])
    expect(found('alpha texture')).toEqual([])
    expect(found('COORDONNEES')).toEqual(['panner'])
  })

  it('reads punctuation as no part of a word, and offers every kind while nothing is typed', () => {
    expect(found('linéaire.')).toEqual(['lerp'])
    expect(found('glisser, coordonnées')).toEqual(['panner'])
    expect(found('  ')).toEqual(['lerp', 'panner'])
    expect(found('')).toEqual(['lerp', 'panner'])
  })
})
