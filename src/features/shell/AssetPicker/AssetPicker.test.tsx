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
 * AI Desktop Studio's `AssetPicker.test.tsx`, on the editor's project files and its window: an
 * image's id is its path, the files a list of options. The texts are French, from the bundle.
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
  // Nothing on screen until a field asks: it is a window, not a panel.
  it('shows nothing while nobody is asking', () => {
    render(<AssetPicker />)

    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
  })

  it('offers what the project holds of the kind asked for', async () => {
    render(<AssetPicker />)
    void ask()

    expect(await screen.findByRole('option', { name: /Brique/ })).toBeInTheDocument()
    expect(screen.getByRole('option', { name: /Mousse/ })).toBeInTheDocument()
    expect(screen.queryByRole('option', { name: /Spin/ })).not.toBeInTheDocument()
  })

  // A field that lists its own files — of a material type, a sky's — offers those alone.
  it('offers the files the field lists, where it lists them', async () => {
    render(<AssetPicker />)
    void ask({ accepts: ['texture'], label: 'Texture', paths: ['Images/Mousse.png'] })

    expect(await screen.findByRole('option', { name: /Mousse/ })).toBeInTheDocument()
    expect(screen.queryByRole('option', { name: /Brique/ })).not.toBeInTheDocument()
  })

  // A material is never offered as its own parent, or a function as what it calls.
  it('leaves out the file it is told to', async () => {
    render(<AssetPicker />)
    void ask({ accepts: ['texture'], label: 'Texture', without: 'Images/Brique.png' })

    expect(await screen.findByRole('option', { name: /Mousse/ })).toBeInTheDocument()
    expect(screen.queryByRole('option', { name: /Brique/ })).not.toBeInTheDocument()
  })

  it('answers with the file double-clicked, and closes', async () => {
    render(<AssetPicker />)
    const chosen = ask()

    await userEvent.dblClick(await screen.findByRole('option', { name: /Brique/ }))

    await expect(chosen).resolves.toBe('Images/Brique.png')
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
  })

  it('answers with the file picked once « Choose » is pressed', async () => {
    render(<AssetPicker />)
    const chosen = ask()
    const tile = await screen.findByRole('option', { name: /Mousse/ })
    const choose = screen.getByRole('button', { name: 'Choisir' })
    expect(choose).toHaveAttribute('aria-disabled', 'true')

    await userEvent.click(tile)
    await userEvent.click(choose)

    await expect(chosen).resolves.toBe('Images/Mousse.png')
  })

  it('opens on the file the field holds, picked', async () => {
    render(<AssetPicker />)
    void ask({ accepts: ['texture'], label: 'Texture', value: 'Images/Mousse.png' })

    expect(await screen.findByRole('option', { name: /Mousse/ })).toHaveAttribute(
      'aria-selected',
      'true',
    )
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
    const tile = await screen.findByRole('option', { name: /Brique/ })

    tile.focus()
    await userEvent.keyboard('{Escape}')

    await expect(chosen).resolves.toBeNull()
  })

  it('narrows what it shows to what is typed', async () => {
    render(<AssetPicker />)
    void ask()
    await screen.findByRole('option', { name: /Brique/ })

    await userEvent.type(screen.getByRole('searchbox'), 'mou')

    expect(screen.queryByRole('option', { name: /Brique/ })).not.toBeInTheDocument()
    expect(screen.getByRole('option', { name: /Mousse/ })).toBeInTheDocument()
  })

  it('narrows what it shows to the folder picked in its column', async () => {
    useProjectStore.setState({
      fs: memoryFileSystem({ 'Images/Brique.png': PIXEL, 'Sols/Herbe.png': PIXEL }),
    })
    render(<AssetPicker />)
    void ask()
    await screen.findByRole('option', { name: /Herbe/ })

    await userEvent.click(screen.getByRole('button', { name: 'Sols' }))

    expect(screen.queryByRole('option', { name: /Brique/ })).not.toBeInTheDocument()
    expect(screen.getByRole('option', { name: /Herbe/ })).toBeInTheDocument()
  })

  /**
   * A compiled model is one asset, as the Content Browser draws it: the column stops at the folder
   * holding it, and never walks into the model's own folder nor the compiler's inside it.
   */
  it('files a compiled model under the folder holding it, never inside it', async () => {
    useProjectStore.setState({
      fs: memoryFileSystem({
        'Models/Hero/native/full/manifest.json': '{}',
        'Models/Hero/.compile.json': '{}',
        'Models/Props/Crate.glb': PIXEL,
      }),
    })
    render(<AssetPicker />)
    void ask({ accepts: ['model'], label: 'Modèle compilé' })

    expect(await screen.findByRole('option', { name: /Hero/ })).toBeInTheDocument()
    const column = screen.getByRole('navigation')
    const folders = [...column.querySelectorAll('button')].map(button => button.textContent)
    expect(folders).toContain('Models')
    expect(folders).toContain('Props')
    for (const inside of ['Hero', 'native', 'full']) expect(folders).not.toContain(inside)
    // Named by what it picks, not by the field's own words.
    expect(screen.getByRole('dialog', { name: 'Choisir un modèle 3D' })).toBeInTheDocument()
  })

  /** The second is called off rather than stacked: answering it would fill the wrong field. */
  it('refuses a second question while one is up', async () => {
    render(<AssetPicker />)
    void ask()
    await screen.findByRole('option', { name: /Brique/ })

    await expect(ask()).resolves.toBeNull()
    await waitFor(() => expect(screen.getByRole('dialog')).toBeInTheDocument())
  })

  /** A function call takes a function: a material chosen here was refused by `material.setNode`. */
  it('offers only the material types the field takes', async () => {
    render(<AssetPicker />)
    void ask({ accepts: ['material'], label: 'Fonction à appeler', materialTypes: ['function'] })

    expect(await screen.findByRole('option', { name: /Bruit/ })).toBeInTheDocument()
    expect(screen.queryByRole('option', { name: /Rouille/ })).not.toBeInTheDocument()
  })

  /** The tile showed the `.mtlx` itself as a picture, which no browser decodes: « no image ». */
  it('draws a material by the Content Browser’s thumbnail, alone on its ground', async () => {
    drawn.set(RUST, '/@project/p1/Saved/Thumbnails/rouille.png')
    render(<AssetPicker />)
    void ask({ accepts: ['material'], label: 'Matière parente' })

    const tile = await screen.findByRole('option', { name: /Rouille/ })

    const picture = tile.querySelector('img')
    expect(picture?.getAttribute('src')).toBe('/@project/p1/Saved/Thumbnails/rouille.png')
    expect(picture?.className).toContain('object-contain')
  })

  it('draws the shape of its kind while a material’s thumbnail is drawn', async () => {
    render(<AssetPicker />)
    void ask({ accepts: ['material'], label: 'Matière parente' })

    const tile = await screen.findByRole('option', { name: /Rouille/ })

    expect(tile.querySelector('img')).toBeNull()
    expect(tile.querySelector('svg')?.getAttribute('class')).toContain('text-domain-materials')
  })
})
