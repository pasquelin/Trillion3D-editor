import type { AssetSource } from '../build'
import { soundBuffer } from './soundBuffers'

/**
 * The page's one audio context — shared rather than one per player, as a browser caps a page at
 * a handful: the editor's viewport, its Sequencer and take editor, the play mode and an exported
 * game all play through it, and a paused game holds it.
 */

let shared: AudioContext | null = null

/** The page's one audio context, made at first use; none where the page has no Web Audio. */
export function pageContext(): AudioContext | null {
  if (typeof AudioContext === 'undefined') return null
  if (!shared) {
    shared = new AudioContext()
    if (held) void shared.suspend().catch(() => undefined)
  }
  return shared
}

/** Whether a paused game holds the page's sound: nothing may start it again meanwhile. */
let held = false

/** The page's context running again, as a gesture or a press of play asks, unless a paused game
 *  holds it. */
export function wakePageAudio(): void {
  if (shared?.state === 'suspended' && !held) void shared.resume().catch(() => undefined)
}

/**
 * A paused game's sounds: the page's context suspended, every sound held where it stands (the
 * Ambient Sounds, `playSound`, the sequences', the take editor's), and running again once let go.
 */
export function holdPageAudio(hold: boolean): void {
  if (held === hold) return
  held = hold
  if (!shared) return
  void (hold ? shared.suspend() : shared.resume()).catch(() => undefined)
}

/** A sound file of the project, decoded for the page's context once per version of it. */
async function decodeSound(url: string): Promise<AudioBuffer> {
  const context = pageContext()
  if (!context) throw new Error('this page has no Web Audio')
  return soundBuffer(url, context)
}

/** What a player loads its sounds with: each project path decoded from where `assets` serves it. */
export const soundLoader =
  (assets: Pick<AssetSource, 'url'>) =>
  async (path: string): Promise<AudioBuffer> =>
    decodeSound(await assets.url(path))
