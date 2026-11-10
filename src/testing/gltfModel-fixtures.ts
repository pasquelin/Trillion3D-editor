import { glb } from '@/runtime/gltfContainer'

/** A car: one body node drawing a mesh of two materials, two wheels sharing one mesh. */
export function car(extra: Record<string, unknown> = {}): Uint8Array {
  const positions = new Float32Array([0, 0, 0, 2, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 1, 3])
  const bin = new Uint8Array(positions.buffer)
  const half = Math.SQRT1_2
  const json = {
    asset: { version: '2.0' },
    scenes: [{ nodes: [0] }],
    nodes: [
      { name: 'Car', mesh: 0, children: [1, 2], translation: [0, 0.5, 0] },
      { name: 'Wheel', mesh: 1, translation: [1, 2, 3], rotation: [0, half, 0, half] },
      { mesh: 1, scale: [2, 2, 2] },
    ],
    materials: [
      { name: 'Paint', pbrMetallicRoughness: { baseColorFactor: [0.5, 0.5, 0.5, 1] } },
      { name: 'Tyre', pbrMetallicRoughness: { metallicFactor: 0, roughnessFactor: 0.25 } },
    ],
    meshes: [
      {
        name: 'Body',
        primitives: [
          { attributes: { POSITION: 0 }, material: 0 },
          { attributes: { POSITION: 1 }, material: 1 },
        ],
      },
      { name: 'Rim', primitives: [{ attributes: { POSITION: 1 }, material: 1 }] },
    ],
    buffers: [{ byteLength: bin.byteLength }],
    bufferViews: [
      { buffer: 0, byteOffset: 0, byteLength: 36 },
      { buffer: 0, byteOffset: 36, byteLength: 36 },
    ],
    accessors: [
      { bufferView: 0, componentType: 5126, count: 3, type: 'VEC3' },
      { bufferView: 1, componentType: 5126, count: 3, type: 'VEC3' },
    ],
    ...extra,
  }
  return glb(json, [bin])
}

/**
 * An arm: two joints, Upper and Lower under it, bending a three-vertex skin, and one clip turning
 * Lower, a notify in its extras. Wrapped in an Armature root that places nothing.
 */
export function arm(): Uint8Array {
  const parts = [
    new Float32Array([0, 0, 0, 1, 0, 0, 0, 2, 0]),
    new Uint16Array([0, 0, 0, 0, 0, 1, 0, 0, 1, 0, 0, 0]),
    new Float32Array([1, 0, 0, 0, 0.5, 0.5, 0, 0, 1, 0, 0, 0]),
    new Float32Array([
      ...[1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1],
      ...[1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, -1, 0, 1],
    ]),
    new Float32Array([0, 1]),
    new Float32Array([0, 0, 0, 1, 0, 0, Math.SQRT1_2, Math.SQRT1_2]),
  ]
  const views: { buffer: number; byteOffset: number; byteLength: number }[] = []
  let length = 0
  for (const part of parts) {
    views.push({ buffer: 0, byteOffset: length, byteLength: part.byteLength })
    length += part.byteLength
  }
  const bin = new Uint8Array(length)
  parts.forEach((part, at) => bin.set(new Uint8Array(part.buffer), views[at]?.byteOffset ?? 0))
  const json = {
    asset: { version: '2.0' },
    scenes: [{ nodes: [0] }],
    nodes: [
      { name: 'Armature', children: [1, 3] },
      { name: 'Upper', children: [2] },
      { name: 'Lower', translation: [0, 1, 0] },
      { name: 'Skin', mesh: 0, skin: 0 },
    ],
    meshes: [
      { name: 'Skin', primitives: [{ attributes: { POSITION: 0, JOINTS_0: 1, WEIGHTS_0: 2 } }] },
    ],
    skins: [{ joints: [1, 2], inverseBindMatrices: 3 }],
    animations: [
      {
        name: 'Wave',
        samplers: [{ input: 4, output: 5 }],
        channels: [{ sampler: 0, target: { node: 2, path: 'rotation' } }],
        extras: { aidesktopstudio: { notifies: [{ id: 'n1', name: 'Step', time: 0.5 }] } },
      },
    ],
    buffers: [{ byteLength: length }],
    bufferViews: views,
    accessors: [
      { bufferView: 0, componentType: 5126, count: 3, type: 'VEC3' },
      { bufferView: 1, componentType: 5123, count: 3, type: 'VEC4' },
      { bufferView: 2, componentType: 5126, count: 3, type: 'VEC4' },
      { bufferView: 3, componentType: 5126, count: 2, type: 'MAT4' },
      { bufferView: 4, componentType: 5126, count: 2, type: 'SCALAR', min: [0], max: [1] },
      { bufferView: 5, componentType: 5126, count: 2, type: 'VEC4' },
    ],
  }
  return glb(json, [bin])
}
