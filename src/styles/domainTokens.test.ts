import { describe, expect, it } from 'vitest'
import { AA_NON_TEXT, blend, contrastRatio, linearRgbOf } from '@shared/domain/color'
import { THEME_ATTRIBUTE } from '@shared/domain/settings'
import { KIND_INK } from '@/features/content/kindStyle'
import components from './index-components.css?raw'
import foundation from './index-foundation.css?raw'
import editor from './editor.css?raw'

/**
 * The hue each kind of file is inked in: ADS's seven section tokens it keeps, and the eight of the
 * editor's own (`editor.css`). ADS's measures — `tokensHue.test.ts` there — held over all fifteen,
 * and one it has not: that no two kinds can be mistaken for one another, colour-blind included.
 */

/** The first `#rrggbb` of each colour token in the block at `from`: that theme's palette. */
function palette(text: string, from: number): Record<string, string> {
  const found: Record<string, string> = {}
  for (const [, name = '', value = ''] of text
    .slice(from, text.indexOf('}', from))
    .matchAll(/--color-([a-z0-9-]+):\s*(#[0-9a-fA-F]{6})\b/g)) {
    found[name] ??= value
  }
  return found
}

const softShare = (text: string, from: number): number =>
  Number(
    /--color-accent-soft:\s*color-mix\(in srgb, var\(--color-accent\) (\d+)%/.exec(
      text.slice(from),
    )?.[1] ?? 0,
  ) / 100

const darkAt = foundation.indexOf('@theme {')
const lightAt = components.indexOf(`name: '${THEME_ATTRIBUTE.light}'`)

/** ADS's theme, then the editor's tokens over it: the dark ones in `@theme`, the light after. */
const THEMES = [
  {
    name: 'dark',
    tokens: { ...palette(foundation, darkAt), ...palette(editor, editor.indexOf('@theme {')) },
    share: softShare(foundation, darkAt),
  },
  {
    name: 'light',
    tokens: {
      ...palette(components, lightAt),
      ...palette(editor, editor.indexOf(`[data-theme='${THEME_ATTRIBUTE.light}']`)),
    },
    share: softShare(components, lightAt),
  },
]

/** Every section token a kind wears, read off the table the surfaces read. */
const SECTIONS = [
  ...new Set(
    Object.values(KIND_INK).flatMap(ink => {
      const [, token] = /^text-(domain-[a-z0-9-]+)$/.exec(ink) ?? []
      return token ? [token] : []
    }),
  ),
]

/** ADS's own, kept as they are: a pair of two of them is ADS's to answer for, not this file's. */
const ADS_SECTIONS = new Set(
  ['image', 'video', '3d', 'code', 'audio', 'materials', 'skyboxes'].map(name => `domain-${name}`),
)

/** The chassis grey is also a tinted folder's emblem, drawn over the section's ink. */
const GROUNDS = ['panel', 'surface', 'chassis']

type Lab = [number, number, number]

/** OKLab, ×100 so a distance reads on the usual scale: about 2 is the least step anyone sees. */
function oklab([red, green, blue]: readonly number[]): Lab {
  const [r = 0, g = 0, b = 0] = [red, green, blue]
  const l = Math.cbrt(0.4122214708 * r + 0.5363325363 * g + 0.0514459929 * b)
  const m = Math.cbrt(0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * b)
  const s = Math.cbrt(0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * b)
  return [
    100 * (0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s),
    100 * (1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s),
    100 * (0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s),
  ]
}

/**
 * The two common colour blindnesses at full severity (Machado, Oliveira and Fernandes, 2009), on
 * linear RGB: the red–green axis gone, so two kinds told apart by it alone fall together here.
 */
const VISIONS: Record<string, readonly (readonly number[])[]> = {
  normal: [
    [1, 0, 0],
    [0, 1, 0],
    [0, 0, 1],
  ],
  protanopia: [
    [0.152286, 1.052583, -0.204868],
    [0.114503, 0.786281, 0.099216],
    [-0.003882, -0.048116, 1.051998],
  ],
  deuteranopia: [
    [0.367322, 0.860646, -0.227968],
    [0.280085, 0.672501, 0.047413],
    [-0.01182, 0.04294, 0.968881],
  ],
}

function seenAs(colour: string, vision: readonly (readonly number[])[]): Lab {
  const linear = linearRgbOf(colour)
  return oklab(
    vision.map(row =>
      Math.min(
        1,
        Math.max(
          0,
          row.reduce((sum, weight, at) => sum + weight * (linear[at] ?? 0), 0),
        ),
      ),
    ),
  )
}

const distance = (one: Lab, other: Lab): number =>
  Math.hypot(...one.map((value, at) => value - (other[at] ?? 0)))

/** How far apart two kinds must stand: well past a step anyone sees, and half that colour-blind. */
const APART: Record<string, number> = { normal: 9, protanopia: 4.5, deuteranopia: 4.5 }

describe('the hue each kind of file is inked in', () => {
  it('reads every section the kinds wear from a stylesheet', () => {
    for (const theme of THEMES) {
      expect(theme.share).toBeGreaterThan(0)
      expect(SECTIONS.filter(section => !theme.tokens[section])).toEqual([])
      // A ground read as nothing would measure as black, where every light ink passes.
      expect([...GROUNDS, 'accent'].filter(name => !theme.tokens[name])).toEqual([])
    }
    expect(SECTIONS.length).toBe(15)
  })

  for (const theme of THEMES) {
    it(`clears what a glyph owes on every ground, a chosen row too, ${theme.name}`, () => {
      const { tokens, share } = theme
      const grounds = GROUNDS.flatMap((ground): [string, string][] => [
        [ground, tokens[ground] ?? ''],
        [`a chosen row over ${ground}`, blend(tokens.accent ?? '', tokens[ground] ?? '', share)],
      ])

      const under = SECTIONS.flatMap(section =>
        grounds
          .filter(([, ground]) => contrastRatio(tokens[section] ?? '', ground) < AA_NON_TEXT)
          .map(([name]) => `${section} on ${name}`),
      )

      expect(under).toEqual([])
    })

    it(`tells every two kinds apart, colour-blind included, ${theme.name}`, () => {
      const close: string[] = []
      for (const [at, one] of SECTIONS.entries()) {
        for (const other of SECTIONS.slice(at + 1)) {
          if (ADS_SECTIONS.has(one) && ADS_SECTIONS.has(other)) continue
          for (const [vision, matrix] of Object.entries(VISIONS)) {
            const apart = distance(
              seenAs(theme.tokens[one] ?? '', matrix),
              seenAs(theme.tokens[other] ?? '', matrix),
            )
            if (apart < (APART[vision] ?? 0)) close.push(`${one} ~ ${other} (${vision})`)
          }
        }
      }

      expect(close).toEqual([])
    })
  }
})
