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
