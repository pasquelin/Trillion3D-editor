import { CUBE_FACES } from '@shared/domain/skybox'
import { TO_DEGREES } from '@shared/vec3'
import { REPLACED_BY_PICTURE } from '@/model/skyParts'
import { faceTables, sampleInto, type LinearPanorama } from './panorama'

/**
 * The light of a panorama, as the engine's sky light takes it: a cube of linear radiance it
 * filters by roughness for what surfaces reflect and sums into harmonics for what they receive. The
 * same two things a prefiltered environment does in AI Desktop Studio, and the one way of the
 * engine a page can change at run time and that lights the chrome probe as well as the matte one.
 */

/** What a sky light's picture is made of: `6 · size² · 3` numbers, the engine's own form. */
export type SkyCube = { size: number; texels: Float32Array }

/** Texels across a still picture's cube: enough for a chrome sphere to read the sky in it. */
export const PICTURE_CUBE_SIZE = 256

/** The engine's cube, frame by frame: its third axis is the scene's up (`cubeToScene`, engine). */
const cubeToScene = (x: number, y: number, z: number): [number, number, number] => [x, z, -y]

/** The tables are the same for every sky of a size, and the costly part of a cube. */
const tablesBySize = new Map<number, Float32Array[]>()

function tablesOf(size: number): Float32Array[] {
  let tables = tablesBySize.get(size)
  if (!tables) {
    tables = faceTables(size, cubeToScene)
    tablesBySize.set(size, tables)
  }
  return tables
}

/** A panorama in linear light as a cube of `size` texels a face, read bilinearly. */
export function panoramaCube(image: LinearPanorama, size: number): SkyCube {
  const tables = tablesOf(size)
  const texels = new Float32Array(CUBE_FACES.length * size * size * 3)
  let at = 0
  for (const table of tables) {
    for (let place = 0; place < table.length; place += 2) {
      sampleInto(image, table[place], table[place + 1], texels, at)
      at += 3
    }
  }
  return { size, texels }
}

/**
 * What `world.scene.sky` holds for a sky lit by a picture and nothing else: the air, the module's
 * sun, the fog and the clouds off, each named because a part left unnamed stays on. The cube's
 * angle is the opposite of the dome's: the light reads the cube AT the turned direction, where the
 * dome carries its picture TO it.
 */
export function panoramaSky(
  cube: SkyCube,
  { intensity, rotationY }: { intensity: number; rotationY: number },
) {
  return {
    ...REPLACED_BY_PICTURE,
    skyLight: {
      realTimeCapture: false,
      sourceType: 'specifiedCubemap',
      cubemapResolution: cube.size,
      cubemap: cube,
      intensity,
      sourceCubemapAngle: -rotationY * TO_DEGREES,
    },
  }
}
