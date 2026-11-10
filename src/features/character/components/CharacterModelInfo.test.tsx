// @vitest-environment jsdom
import type { SceneMaterial } from 'trillion3d'
import '@/testing/setup-fixtures'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { i18n } from '@/i18n/i18n'
import { render, screen, waitFor } from '@/testing/library-fixtures'
import userEvent from '@/testing/userEvent-fixtures'
import { useProjectStore } from '@/stores/project'
import { memoryFileSystem } from '@/testing/memoryFs-fixtures'
import type { ModelInfo } from '../modelInfo'
import { CharacterModelInfo } from './CharacterModelInfo'

const { modelInfoOf, act } = vi.hoisted(() => ({ modelInfoOf: vi.fn(), act: vi.fn() }))

vi.mock('../characterDocs', () => ({ modelInfoOf, useCharacterView: () => ({ world: 1 }) }))
vi.mock('@/core/actions/registry', async original => ({
  ...(await original<typeof import('@/core/actions/registry')>()),
  act,
}))

const PATH = 'Models/Crate/native/full/manifest.json'
const LOOK: Omit<SceneMaterial, 'id' | 'name' | 'metalness' | 'roughness'> = {
  baseColor: [1, 1, 1],
  opacity: 1,
  emissive: [0, 0, 0],
  alphaMode: 'opaque',
  alphaCutoff: 0.5,
  tiling: [1, 1],
  side: 'front',
}
const INFO: ModelInfo = {
  bones: 0,
  triangles: 1234,
  vertices: 8,
  draws: 2,
  imageBytes: 2731,
  stale: false,
  materials: [
    {
      ...LOOK,
      id: '0',
      name: 'Wood',
      metalness: 0,
      roughness: 0.8,
      maps: [{ slot: 'baseColor', image: 3 }],
      inSource: true,
    },
    { ...LOOK, id: '1', name: 'Steel', metalness: 1, roughness: 0.3, maps: [], inSource: false },
  ],
  images: [
    {
      image: 3,
      slots: ['baseColor'],
      width: 64,
      height: 32,
      source: {
        name: 'WoodBase',
        mime: 'image/png',
        picture: { bytes: new Uint8Array(4) },
        path: 'Models/Crate.glb#images/3.png',
        refusal: null,
        size: null,
      },
    },
  ],
}

beforeEach(() => {
  modelInfoOf.mockReset()
  act.mockReset()
  useProjectStore.setState({ fs: memoryFileSystem() })
})

describe('what a model is made of, in its Details', () => {
  it('names the model at once, before its numbers are read', () => {
    modelInfoOf.mockReturnValue(new Promise(() => {}))
    render(<CharacterModelInfo path={PATH} />)

    expect(screen.getByText('Crate')).toBeInTheDocument()
    expect(screen.queryByText(i18n.t('character.info.triangles'))).not.toBeInTheDocument()
  })

  it('reads its numbers, then its materials and its textures', async () => {
    modelInfoOf.mockResolvedValue(INFO)
    render(<CharacterModelInfo path={PATH} />)

    expect(await screen.findByText('Wood')).toBeInTheDocument()
    expect(screen.getByText('Steel')).toBeInTheDocument()
    expect(screen.getByText(i18n.t('character.info.triangles'))).toBeInTheDocument()
    expect(screen.getByText('WoodBase')).toBeInTheDocument()
    expect(modelInfoOf).toHaveBeenCalledWith(PATH)
  })

  it('shows no section and no row for what the model does not have', async () => {
    modelInfoOf.mockResolvedValue({ ...INFO, imageBytes: 0, materials: [], images: [] })
    render(<CharacterModelInfo path={PATH} />)

    expect(await screen.findByText(i18n.t('character.info.triangles'))).toBeInTheDocument()
    expect(screen.queryByText(i18n.t('character.info.imageMemory'))).not.toBeInTheDocument()
    expect(
      screen.queryByText(i18n.t('character.info.materials', { count: 0 })),
    ).not.toBeInTheDocument()
    expect(
      screen.queryByText(i18n.t('character.info.textures', { count: 0 })),
    ).not.toBeInTheDocument()
  })

  it('says whether the model has a skeleton', async () => {
    modelInfoOf.mockResolvedValue({ ...INFO, bones: 0 })
    const { unmount } = render(<CharacterModelInfo path={PATH} />)
    expect(await screen.findByText(i18n.t('character.info.noSkeleton'))).toBeInTheDocument()
    unmount()

    modelInfoOf.mockResolvedValue({ ...INFO, bones: 47 })
    render(<CharacterModelInfo path={PATH} />)
    expect(
      await screen.findByText(i18n.t('character.info.bones', { count: 47 })),
    ).toBeInTheDocument()
  })

  it('stays on the name when its numbers cannot be read', async () => {
    modelInfoOf.mockRejectedValue(new Error('no world'))
    render(<CharacterModelInfo path={PATH} />)

    await waitFor(() => expect(modelInfoOf).toHaveBeenCalled())
    expect(screen.getByText('Crate')).toBeInTheDocument()
    expect(screen.queryByText(i18n.t('character.info.triangles'))).not.toBeInTheDocument()
  })

  it('opens a texture in the image editor on a double-click, by the path that names it in its source', async () => {
    modelInfoOf.mockResolvedValue(INFO)
    render(<CharacterModelInfo path={PATH} />)
    // The picture, the first of the two presses that open it (the other, ↗ at the field's end).
    const [picture] = await screen.findAllByRole('button', {
      name: i18n.t('character.info.editImage'),
    })
    if (!picture) throw new Error('no picture to open')

    await userEvent.dblClick(picture)

    // Through `files.open`, which hands an image inside a model to the image editor.
    expect(act).toHaveBeenCalledWith('files.open', { path: 'Models/Crate.glb#images/3.png' }, 'ui')
  })

  it('greys the edit, saying why: no glTF source, a source changed since, or a picture it cannot paint', async () => {
    const [image] = INFO.images
    if (!image?.source) throw new Error('no picture')
    const cases: [ModelInfo, string][] = [
      [{ ...INFO, images: [{ ...image, source: null }] }, 'character.info.editImageNoSource'],
      [{ ...INFO, stale: true }, 'character.info.editImageStale'],
      [
        {
          ...INFO,
          images: [
            {
              ...image,
              source: { ...image.source, refusal: { kind: 'compressed', reason: 'packed' } },
            },
          ],
        },
        'character.info.editImageCompressed',
      ],
      [
        {
          ...INFO,
          images: [
            {
              ...image,
              source: { ...image.source, refusal: { kind: 'unwritable', reason: 'beside' } },
            },
          ],
        },
        'character.info.editImageUnwritable',
      ],
    ]
    const hinted = (reason: string) =>
      [...document.querySelectorAll('[data-tooltip-content]')].some(element =>
        element.getAttribute('data-tooltip-content')?.includes(i18n.t(reason)),
      )
    for (const [info, reason] of cases) {
      modelInfoOf.mockResolvedValue(info)
      const { unmount } = render(<CharacterModelInfo path={PATH} />)
      await waitFor(() => expect(hinted(reason)).toBe(true))
      // Greyed, its tooltip saying why: never a press that opens nothing.
      for (const edit of screen.queryAllByRole('button', {
        name: i18n.t('character.info.editImage'),
      }))
        expect(edit).toHaveAttribute('aria-disabled', 'true')
      unmount()
    }
    expect(act).not.toHaveBeenCalled()
  })
})
