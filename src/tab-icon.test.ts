import { describe, expect, it } from 'vitest'
import { indexHtml } from '@/features/export/page'
import foundation from '@/styles/index-foundation.css?raw'
import editorPage from '../index.html?raw'

/** The images the editor serves from its root, each read as text when asked. */
const SERVED = import.meta.glob<string>('../public/*.{svg,png,ico}', {
  query: '?raw',
  import: 'default',
})

/** The `href` of a page's `<link rel="icon">`, read in its text. */
const iconOf = (page: string) =>
  /<link\b[^>]*\brel=["'](?:shortcut )?icon["'][^>]*>/
    .exec(page)?.[0]
    .match(/\bhref=["']([^"']*)["']/)?.[1]

/** A colour token of the editor's theme, as its stylesheet first declares it. */
const token = (name: string) =>
  new RegExp(String.raw`--color-${name}:\s*(#[0-9a-fA-F]{6})\b`).exec(foundation)?.[1]

/**
 * A page names its tab icon. One that names none sends every browser to ask its host for
 * `/favicon.ico`: the editor has no such file, nor has the host of an exported game, and the
 * console of every visit started with that 404.
 */
describe('the tab icon', () => {
  const served = `../public${iconOf(editorPage)}`

  it("is a file the editor serves, named by the editor's page", () => {
    expect(iconOf(editorPage), 'index.html names no <link rel="icon">').toBeDefined()
    expect(Object.keys(SERVED)).toContain(served)
  })

  // An image cannot read the theme's tokens: its two colours are held to them here.
  it("is drawn in the editor's accent and the ink written on it", async () => {
    const drawn = (await SERVED[served]?.()) ?? ''
    const fills = new Set(Array.from(drawn.matchAll(/\bfill="([^"]*)"/g), match => match[1]))
    expect(fills).toEqual(new Set([token('accent'), token('accent-content')]))
  })

  it('is none for an exported game, whose page says so: a project has no icon of its own', () => {
    expect(iconOf(indexHtml('Game', 'en'))).toBe('data:,')
  })
})
