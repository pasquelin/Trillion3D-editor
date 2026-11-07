/** A pose's point, as the engine hands it: a vector or a triple. */
export function poseTriple(value: unknown): [number, number, number] {
  if (Array.isArray(value)) return [Number(value[0]), Number(value[1]), Number(value[2])]
  const v = value as { x: number; y: number; z: number } // a Vector3-like pose field
  return [v.x, v.y, v.z]
}
