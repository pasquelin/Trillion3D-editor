type Corner = { x: number; y: number; z: number }

/**
 * The box each foliage model fills in its own frame, as the engine read it when it first placed
 * one (`LoadedModel.bounds`): the mesh bounds the world collision test sizes from.
 * Until a model is drawn, a metre cube on the ground stands in.
 */
type ModelBox = { min: Corner; max: Corner }

const known = new Map<string, ModelBox>()

const STAND_IN_BOX: ModelBox = Object.freeze({
  min: Object.freeze({ x: -0.5, y: 0, z: -0.5 }),
  max: Object.freeze({ x: 0.5, y: 1, z: 0.5 }),
})

export function noteModelBox(mesh: string, box: ModelBox): void {
  known.set(mesh, box)
}

export function modelBoxOf(mesh: string): ModelBox {
  return known.get(mesh) ?? STAND_IN_BOX
}
