// @vitest-environment jsdom
import '@/testing/setup-fixtures'
import { render, screen, waitFor } from '@/testing/library-fixtures'
import userEvent from '@/testing/userEvent-fixtures'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { materialDocuments } from '@/features/material/materialDocuments'
import { newFunction, newMaterial } from '@/model/materialAsset'
import { materialText } from '@/model/materialMtlx'
import { useProjectStore } from '@/stores/project'
import { memoryFileSystem } from '@/testing/memoryFs-fixtures'
import { mountedAssetPicker, type AssetPickRequest } from '../assetPicker'
import { AssetPicker } from './AssetPicker'

/** The Content Browser's thumbnails, drawn by the engine: here, what each test says is drawn. */
const drawn = vi.hoisted(() => new Map<string, string>())
vi.mock('@/features/content/useThumbnail', () => ({
  useThumbnail: (path: string) => drawn.get(path),
}))

/**
 * AI Desktop Studio's `AssetPicker.test.tsx`, on the editor's project files: an image's id is its
 * path. The texts are French, from the bundle.
 */

const PIXEL = new Uint8Array([137, 80, 78, 71])
const RUST = 'Matières/Rouille.mtlx'
const NOISE = 'Fonctions/Bruit.mtlx'

beforeEach(() => {
  drawn.clear()
  for (const path of Object.keys(materialDocuments.useEntries.getState().entries))
    materialDocuments.forget(path)
  useProjectStore.setState({
    fs: memoryFileSystem({
      'Images/Brique.png': PIXEL,
      'Images/Mousse.png': PIXEL,
      'Scripts/Spin.ts': 'export {}',
      [RUST]: materialText(newMaterial(), RUST),
      [NOISE]: materialText(newFunction(), NOISE),
    }),
  })
})

function ask(
  request: AssetPickRequest = { accepts: ['texture'], label: 'Texture' },
): Promise<string | null> {
  const picker = mountedAssetPicker()
  if (!picker) throw new Error('no picker mounted')
  return picker(request)
}

describe('the asset picker', () => {
  // Nothing on screen until a slot asks: it is a window, not a panel.
  it('shows nothing while nobody is asking', () => {
    render(<AssetPicker />)

    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
  })

  it('offers what the project holds of the kind asked for', async () => {
    render(<AssetPicker />)
    void ask()

    expect(await screen.findByRole('button', { name: /Brique/ })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: /Mousse/ })).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: /Spin/ })).not.toBeInTheDocument()
  })

  // A material is never offered as its own parent, or a function as what it calls.
  it('leaves out the file it is told to', async () => {
    render(<AssetPicker />)
    void ask({ accepts: ['texture'], label: 'Texture', without: 'Images/Brique.png' })

    expect(await screen.findByRole('button', { name: /Mousse/ })).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: /Brique/ })).not.toBeInTheDocument()
  })

  it('answers with the asset that was chosen, and closes', async () => {
    render(<AssetPicker />)
    const chosen = ask()

    await userEvent.click(await screen.findByRole('button', { name: /Brique/ }))

    await expect(chosen).resolves.toBe('Images/Brique.png')
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
  })

  /** `null` is the window being called off, which the caller tells apart from choosing nothing. */
  it('answers null when it is called off', async () => {
    render(<AssetPicker />)
    const chosen = ask()

    await userEvent.click(await screen.findByRole('button', { name: 'Annuler' }))

    await expect(chosen).resolves.toBeNull()
  })

  it('is called off by Escape from anywhere inside it', async () => {
    render(<AssetPicker />)
    const chosen = ask()
    const tile = await screen.findByRole('button', { name: /Brique/ })

    tile.focus()
    await userEvent.keyboard('{Escape}')

    await expect(chosen).resolves.toBeNull()
  })

  it('narrows what it shows to what is typed', async () => {
    render(<AssetPicker />)
    void ask()
    await screen.findByRole('button', { name: /Brique/ })

    await userEvent.type(screen.getByRole('searchbox'), 'mou')

    expect(screen.queryByRole('button', { name: /Brique/ })).not.toBeInTheDocument()
    expect(screen.getByRole('button', { name: /Mousse/ })).toBeInTheDocument()
  })

  /** The second is called off rather than stacked: answering it would fill the wrong slot. */
  it('refuses a second question while one is up', async () => {
    render(<AssetPicker />)
    void ask()
    await screen.findByRole('button', { name: /Brique/ })

    await expect(ask()).resolves.toBeNull()
    await waitFor(() => expect(screen.getByRole('dialog')).toBeInTheDocument())
  })

  /** A function call takes a function: a material chosen here was refused by `material.setNode`. */
  it('offers only the material types the slot takes', async () => {
    render(<AssetPicker />)
    void ask({ accepts: ['material'], label: 'Fonction à appeler', materialTypes: ['function'] })

    expect(await screen.findByRole('button', { name: /Bruit/ })).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: /Rouille/ })).not.toBeInTheDocument()
  })

  /** The tile showed the `.mtlx` itself as a picture, which no browser decodes: « no image ». */
  it('draws a material by the Content Browser’s thumbnail, alone on its ground', async () => {
    drawn.set(RUST, '/@project/p1/Saved/Thumbnails/rouille.png')
    render(<AssetPicker />)
    void ask({ accepts: ['material'], label: 'Matière parente' })

    const tile = await screen.findByRole('button', { name: /Rouille/ })

    const picture = tile.querySelector('img')
    expect(picture?.getAttribute('src')).toBe('/@project/p1/Saved/Thumbnails/rouille.png')
    expect(picture?.className).toContain('object-contain')
  })

  it('draws the shape of its kind while a material’s thumbnail is drawn', async () => {
    render(<AssetPicker />)
    void ask({ accepts: ['material'], label: 'Matière parente' })

    const tile = await screen.findByRole('button', { name: /Rouille/ })

    expect(tile.querySelector('img')).toBeNull()
    expect(tile.querySelector('svg')?.getAttribute('class')).toContain('text-domain-materials')
  })
})
