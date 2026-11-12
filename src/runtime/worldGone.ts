import type { World } from 'trillion3d'
import { disposeWorldLights } from './lightFiles'
import { worldClosed } from './modelLoadHook'

/**
 * A world disposed with what the editor follows of it: its models (`worldClosed`, the pictures
 * painted live forget them) and what its lights read — freed after the world, whose device gave
 * back what the GPU holds; what lands later is freed as it lands. One way out for every world.
 */
export function disposeWorld(world: World): void {
  world.dispose()
  worldClosed(world.scene)
  disposeWorldLights(world)
}
