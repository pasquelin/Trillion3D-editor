import type { World } from 'trillion3d'
import { hearingFor } from './audio/worldEars'

/**
 * The pace the world sets its sounds at, which the sounds of a sequence follow: its sequences move
 * by its clock (paused, dilated), and a sound played on the page's audio context alone would drift
 * from them. Read from the engine's own members: `world.clock` (`paused`, `timeDilation`,
 * `onChange`) and the listener as the world's sounds hear it (`hearingFor`).
 */
export type Pace = {
  /** The loudness of everything the world plays. */
  volume(): number
  /** How fast a sound plays against real time: the clock's dilation and the listener's pace; 0
   *  while either holds the world. */
  rate(): number
  /**
   * Seconds of the world's time, since the pace was made: real seconds times the clock's dilation,
   * none while it is paused — what a sequence's head moves by, the clock the engine's audio track
   * measures a voice's drift against.
   */
  clock(): number
  /** Tells when the clock was paused, resumed or dilated, or the listener's pace or loudness
   *  changed; the result stops telling. */
  onChange(listener: () => void): () => void
}

export function worldPace(
  world: Pick<World, 'clock' | 'listener' | 'onFrame'>,
  now: () => number = () => performance.now() / 1000,
): Pace {
  const hearing = hearingFor(world)
  const clockRate = () => (world.clock.paused ? 0 : world.clock.timeDilation)
  let rate = clockRate()
  let total = 0
  let last = now()
  /** Counts the real time since the last change at the rate it ran at. */
  const settle = () => {
    const at = now()
    total += (at - last) * rate
    last = at
  }
  return {
    volume: () => hearing().volume,
    // The world's sounds play on through a paused clock (the game's pause suspends the page's
    // audio); a sequence's stand with its head.
    rate: () => (world.clock.paused ? 0 : hearing().pace),
    clock() {
      settle()
      return total
    },
    onChange(listener) {
      const offClock = world.clock.onChange(() => {
        settle()
        rate = clockRate()
        listener()
      })
      // The listener tells no change (ecarts-moteur.md): it is read each frame, as the world's
      // sounds read it.
      let { pace, volume } = hearing()
      const offFrame = world.onFrame(() => {
        const heard = hearing()
        if (heard.pace === pace && heard.volume === volume) return
        ;({ pace, volume } = heard)
        listener()
      })
      return () => {
        offClock()
        offFrame()
      }
    },
  }
}
