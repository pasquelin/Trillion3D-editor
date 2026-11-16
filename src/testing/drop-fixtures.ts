import type { Asset } from '@shared/domain/asset'
import { actionInProgress, onAction, type ActionResult } from '@/core/actions/registry'
import type { Viewport } from '@/engine/viewport'
import { dropAsset } from '@/features/viewport/dropAsset'

/**
 * The view under the pointer: nothing hit, the grid where it fell. `as`: a drop asks the view what
 * lies under the pointer, and nothing else.
 */
const OVER_NOTHING = {
  sceneryAt: async () => null,
  groundAt: () => [0, 0, 0],
} as unknown as Viewport

const ADD_ACTOR = 'level.addActor'

/** A turn of the event loop: every answer made of promises alone, given by then. */
const aTurn = () => new Promise<void>(resolve => setTimeout(resolve, 0))

/**
 * What `level.addActor` answered the drop of `asset`'s file on the scene, over nothing; refused at
 * once — not at the test's time-out — where the drop asked for no actor (a file the view has no use
 * for, a drop missed). Heard from the drop on, and no longer once it answered or refused.
 */
export async function droppedOnScene(asset: Asset): Promise<ActionResult> {
  const answers: ActionResult[] = []
  const off = onAction(({ name, result }) => {
    if (name === ADD_ACTOR) answers.push(result)
  })
  try {
    await dropAsset(OVER_NOTHING, Promise.resolve(asset), 0, 0)
    // The drop asks for the actor without waiting for its answer (`act`): answered within a turn,
    // or still running then, and waited for.
    do {
      await aTurn()
    } while (answers.length === 0 && actionInProgress()?.name === ADD_ACTOR)
    const [answer] = answers
    if (!answer) throw new Error(`The drop of ${asset.id} asked for no actor (${ADD_ACTOR})`)
    return answer
  } finally {
    off()
  }
}
