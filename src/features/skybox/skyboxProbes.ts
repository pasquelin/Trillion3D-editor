import type { Object3D, Texture } from 'trillion3d'
import { editorUrl, type Engine } from '@/engine/loadEngine'
import { fetchBytes } from '@/runtime/assetRead'

/**
 * The probes an environment is judged by — ported from AI Desktop Studio's `testObjects`. A skybox
 * is not judged as a picture but by what it lights: a chrome sphere shows what the scene reflects,
 * a matte sphere the diffuse colour it receives, a ground where the light falls and how hard.
 * Ordinary meshes with no light of their own.
 */
type SkyboxProbes = {
  setVisible(visible: boolean): void
  dispose(): void
}

const SPHERE_RADIUS = 1
const SPHERE_OFFSET = 1.4
/** Metres across, and therefore tiles across: one square of the working texture is one metre. */
const GROUND_SIZE = 40
/** Without it the forty tiles blur to flat grey at the grazing angles a floor is mostly seen at. */
const GROUND_ANISOTROPY = 8
/** The floor's grid: AI Desktop Studio's own file. Nothing a probe wears is written to a project. */
const GROUND_TEXTURE = 'textures/GridLarge.png'

async function groundMap(engine: Engine): Promise<Texture> {
  const bytes = await fetchBytes(editorUrl(GROUND_TEXTURE))
  const map = engine.texture.image(await createImageBitmap(new Blob([bytes])))
  map.repeat.set(GROUND_SIZE, GROUND_SIZE)
  map.anisotropy = GROUND_ANISOTROPY
  return map
}

/**
 * `probeDistance` is how far in front of the origin the two spheres float, along `+Z`, for a camera
 * standing at the centre of the environment, which would otherwise be inside them.
 */
export function createSkyboxProbes(
  engine: Engine,
  scene: Object3D,
  options: { probeDistance: number; onChange: () => void; onProblem: (error: unknown) => void },
): SkyboxProbes {
  const group = engine.object.group()
  const sphere = () => engine.geometry.sphere(SPHERE_RADIUS, 64, 32)

  // Just above zero: a perfect mirror shows every compression artefact of the source.
  const chromeMaterial = engine.material.meshStandard({ metalness: 1, roughness: 0.05 })
  const chrome = engine.object.mesh(sphere(), chromeMaterial)
  chrome.position.set(-SPHERE_OFFSET, SPHERE_RADIUS, options.probeDistance)

  const matteMaterial = engine.material.meshStandard({ metalness: 0, roughness: 0.9 })
  const matte = engine.object.mesh(sphere(), matteMaterial)
  matte.position.set(SPHERE_OFFSET, SPHERE_RADIUS, options.probeDistance)

  const groundMaterial = engine.material.meshStandard({ metalness: 0, roughness: 0.8 })
  const ground = engine.object.mesh(engine.geometry.plane(GROUND_SIZE, GROUND_SIZE), groundMaterial)
  // A plane stands upright; a ground has to be laid down.
  ground.rotation.x = -Math.PI / 2

  group.add(chrome, matte, ground)
  // Before the first frame rather than after: a viewport must not flash the ground over no sky.
  group.visible = false
  scene.add(group)

  let map: Texture | null = null
  let gone = false
  groundMap(engine).then(
    loaded => {
      if (gone) return loaded.dispose()
      map = loaded
      groundMaterial.map = loaded
      options.onChange()
    },
    error => options.onProblem(error),
  )

  return {
    setVisible(visible) {
      group.visible = visible
      options.onChange()
    },
    dispose() {
      gone = true
      group.destroy()
      for (const material of [chromeMaterial, matteMaterial, groundMaterial]) material.dispose()
      for (const { geometry } of [chrome, matte, ground]) geometry.dispose()
      map?.dispose()
    },
  }
}
