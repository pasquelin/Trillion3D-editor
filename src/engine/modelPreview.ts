import type { Object3D } from 'trillion3d'
import type { AssetSource } from '@/runtime/build'
import type { Engine } from './loadEngine'
import { createPreviewStage, MODEL_STAGE } from './previewStage'

/** A compiled model alone on a floor, in a world of its own: what a model's tab shows. */
export function createModelPreview(
  engine: Engine,
  canvas: HTMLCanvasElement,
  manifest: string,
  assets: AssetSource,
) {
  const stage = createPreviewStage(engine, canvas, MODEL_STAGE)
  const { world } = stage
  let model: Object3D | null = null

  const ready = (async () => {
    const found = await world.scene.load(await assets.url(manifest))
    world.scene.add(found)
    model = found
    stage.frame(found)
  })()

  return {
    ready,
    frame() {
      if (model) stage.frame(model)
    },
    resize: stage.resize,
    dispose() {
      world.dispose()
    },
  }
}
