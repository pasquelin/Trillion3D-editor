import { create } from 'zustand'
import { actedOn } from '@/helpers/selection'

type CloudState = {
  /**
   * The ids a transfer is moving or about to, once per transfer: what marks their tiles. Beside the
   * queue rather than read off it, since a tile knows an id and a row only a name.
   */
  moving: readonly string[]
  /**
   * The assets picked, in the order taken. Not the browser's selection, which names files of the
   * project by path: nothing listed here is in the project yet.
   */
  picked: readonly string[]
  /** How many tiles the list draws, for the browser's foot. */
  shown: number
}

/** ADS's `useCloud` and `useLibraryPick`: what a transfer is doing and what is picked. */
export const useCloud = create<CloudState>(() => ({ moving: [], picked: [], shown: 0 }))

export function setPicked(picked: readonly string[]): void {
  useCloud.setState({ picked })
}

export function setShown(shown: number): void {
  useCloud.setState({ shown })
}

/** What a gesture on this tile acts on: the whole picked range, or itself when it is not in it. */
export const pickedWith = (assetId: string): readonly string[] =>
  actedOn(useCloud.getState().picked, assetId)

export function markMoving(assetIds: readonly string[]): void {
  useCloud.setState(state => ({ moving: [...state.moving, ...assetIds] }))
}

/**
 * How long a transfer keeps being shown, however quick it turned out to be. Measured by ADS: a 45 Ko
 * picture arrives in 200 ms, and the mark meant to say it was coming never lasted long enough to be
 * read. A floor on the sign, never on the work.
 */
const SIGN_MS = 600

export function unmarkMoving(assetIds: readonly string[], started: number): void {
  // One mark each: the same asset asked again is still on its way when the first attempt ends.
  const clear = () =>
    useCloud.setState(state => {
      const moving = [...state.moving]
      for (const id of assetIds) {
        const at = moving.indexOf(id)
        if (at >= 0) moving.splice(at, 1)
      }
      return { moving }
    })
  const left = SIGN_MS - (Date.now() - started)
  if (left > 0) setTimeout(clear, left)
  else clear()
}
