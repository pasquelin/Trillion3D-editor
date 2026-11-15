import type { Material, Object3D } from 'trillion3d'
import { describe, expect, it, vi } from 'vitest'
import { newMaterial } from '@/model/materialAsset'
import { isMesh } from '@/runtime/meshes'
import { testEngine as engine } from '@/testing/engine-fixtures'
import { framedWorld } from '@/testing/world-fixtures'
import { createMaterialPreview } from './materialPreview'

/**
 * The stage the preview is shown on: a world of the engine's own scene, its frames the test's, and
 * what the preview asked of it.
 */
const fake = vi.hoisted((): { stage: unknown; options: unknown } => ({
  stage: null,
  options: null,
}))
vi.mock('./previewStage', () => ({
  createPreviewStage: (_engine: unknown, _canvas: unknown, options: unknown) => {
    fake.options = options
    return fake.stage
  },
}))
vi.mock('@/vfs/projectUrls', () => ({ editorAssets: null }))

/** Every material file reads as a plain white one. */
const FILES = {
  url: async (path: string) => path,
  read: async () => newMaterial({ color: '#ffffff', roughness: 0.5, metalness: 0 }),
}

function staged() {
  const { world: frames, frame } = framedWorld()
  const scene = new engine.Scene()
  const world = {
    ...frames,
    scene,
    camera: engine.object.group(),
    controls: { target: engine.math.vector3(), update: () => {} },
    effects: { blendables: { add: () => {}, remove: () => {} } },
  }
  fake.stage = {
    world,
    lights: engine.object.group(),
    animate: () => () => {},
    resize: () => {},
    dispose: () => {},
  }
  return { scene, frame }
}

function wornBy(object: Object3D | undefined): Material {
  const material = object && isMesh(object) ? object.material : null
  if (!material || Array.isArray(material)) throw new Error('not a mesh wearing one material')
  return material
}

describe('the material preview', () => {
  // The file's build was freed as its shape was taken out, while the frame waiting on the device
  // could still draw it.
  it('frees the file its shape wore after the next frame, once another shape is shown', async () => {
    const { scene, frame } = staged()
    // `as`: the stage that takes the canvas is faked; nothing reads it.
    const canvas = {} as HTMLCanvasElement
    const preview = createMaterialPreview(engine, canvas, 'Materials/White.mtlx', 'surface', FILES)
    const shape = scene.children.find(isMesh)
    const plain = wornBy(shape)
    await vi.waitFor(() => expect(wornBy(shape)).not.toBe(plain))
    const freed = vi.spyOn(wornBy(shape), 'dispose')

    preview.setShape('box')
    expect(freed).not.toHaveBeenCalled()
    frame()
    expect(freed).toHaveBeenCalledOnce()
    preview.dispose()
  })

  // The shape's own geometry and plain material were freed as it was taken out, while the next
  // frame could still draw it.
  it("frees the shape's own geometry and material after the next frame, once another is shown", () => {
    const { scene, frame } = staged()
    // `as`: the stage that takes the canvas is faked; nothing reads it.
    const canvas = {} as HTMLCanvasElement
    const preview = createMaterialPreview(engine, canvas, 'Materials/White.mtlx', 'surface', FILES)
    const shape = scene.children.find(isMesh)
    if (!shape) throw new Error('a shape')
    const geometry = vi.spyOn(shape.geometry, 'dispose')
    const plain = vi.spyOn(wornBy(shape), 'dispose')

    preview.setShape('box')
    expect(geometry).not.toHaveBeenCalled()
    expect(plain).not.toHaveBeenCalled()
    frame()
    expect(geometry).toHaveBeenCalledOnce()
    expect(plain).toHaveBeenCalledOnce()
    preview.dispose()
  })

  // Its sky lights and backs the material: the editor's studio, kept whatever the project says.
  it('keeps the sky its stage is lit by, whatever the project says of its scenes', () => {
    staged()
    // `as`: the stage that takes the canvas is faked; nothing reads it.
    const canvas = {} as HTMLCanvasElement
    const preview = createMaterialPreview(engine, canvas, 'Materials/White.mtlx', 'surface', FILES)

    expect(fake.options).toMatchObject({ keeps: ['sky'] })
    preview.dispose()
  })
})
