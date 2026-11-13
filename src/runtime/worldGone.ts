import type { World } from 'trillion3d'
import { runEach } from '@shared/collections'
import { disposeWorldLights } from './lightFiles'
import { worldClosed } from './modelLoadHook'

/**
 * A world disposed with what the editor follows of it: its models (`worldClosed`, the pictures
 * painted live forget them) and what its lights read — freed after the world, whose device gave
 * back what the GPU holds; what lands later is freed as it lands. One way out for every world.
 * Once the world is disposed, each of the others goes though one refuses: the world is then said
 * disposed (`isDisposed`) exactly when its own dispose went through.
 */
export function disposeWorld(world: World): void {
  world.dispose()
  runEach([() => worldClosed(world.scene), () => disposeWorldLights(world)], step => step())
}
