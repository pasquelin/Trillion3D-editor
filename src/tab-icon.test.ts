import { describe, expect, it } from 'vitest'
import { indexHtml } from '@/features/export/page'
import editorPage from '../index.html?raw'

/** The images the editor serves from its root, each read as text when asked. */
const SERVED = import.meta.glob<string>('../public/*.{svg,png,ico}', {
  query: '?raw',
  import: 'default',
})

/** The `href` of a page's `<link rel="icon">` (or of another `rel`), read in its text. */
const iconOf = (page: string, rel = '(?:shortcut )?icon') =>
  new RegExp(String.raw`<link\b[^>]*\brel=["']${rel}["'][^>]*>`)
    .exec(page)?.[0]
    .match(/\bhref=["']([^"']*)["']/)?.[1]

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

  // The same mark, drawn for a phone's home screen: iOS asks for a PNG, not the SVG.
  it("has its home-screen image served too, named by the editor's page", () => {
    expect(Object.keys(SERVED)).toContain(`../public${iconOf(editorPage, 'apple-touch-icon')}`)
  })

  // The Trillion3D mark, the one www.trillion3d.com shows: a cube's three faces on a navy tile, so
  // the tab and a search result read "3D" at 16 pixels. Its colours are held here.
  it('is the Trillion3D mark: a cube of three faces on a navy tile', async () => {
    const drawn = (await SERVED[served]?.()) ?? ''
    const fills = new Set(Array.from(drawn.matchAll(/\bfill="([^"]*)"/g), match => match[1]))
    expect(fills).toEqual(new Set(['#1e2b4f', '#9be38a', '#5b8def', '#33498a']))
    expect(drawn.match(/<path\b/g)).toHaveLength(3)
  })

  it('is none for an exported game, whose page says so: a project has no icon of its own', () => {
    expect(iconOf(indexHtml('Game', 'en'))).toBe('data:,')
  })
})
