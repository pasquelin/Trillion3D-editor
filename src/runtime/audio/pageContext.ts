import type { AssetSource } from '../build'
import { soundBuffer } from './soundBuffers'

/**
 * The page's one audio context — shared rather than one per player, as a browser caps a page at
 * a handful: the editor's viewport, its Sequence editor and take editor, the play mode and an exported
 * game all play through it, and a paused game holds it.
 */

let shared: AudioContext | null = null

/** The page's one audio context, made at first use; none where the page has no Web Audio. */
export function pageContext(): AudioContext | null {
  if (typeof AudioContext === 'undefined') return null
  if (!shared) {
    shared = new AudioContext()
    if (holders.size > 0) void shared.suspend().catch(() => undefined)
  }
  return shared
}

/**
 * What holds the page's sound: a paused game; the editor's project switching the audio module off
 * (`holdSoundWhileAudioOff`), a context made before the switch then held silent.
 */
type PageHold = 'paused' | 'audioOff'

/** Each hold on the page's sound now: nothing may start it again while one is. */
const holders = new Set<PageHold>()

/** The page's context running again, as a gesture or a press of play asks, unless a hold keeps
 *  it. */
export function wakePageAudio(): void {
  if (shared?.state !== 'suspended' || holders.size > 0) return
  void shared.resume().catch(() => undefined)
}

/**
 * The page's sounds held by `by` (a paused game, by default): the page's context suspended, every
 * sound held where it stands (the Ambient Sounds, `playSound`, the sequences', the take editor's),
 * and running again once the last hold lets go.
 */
export function holdPageAudio(hold: boolean, by: PageHold = 'paused'): void {
  const was = holders.size > 0
  if (hold) holders.add(by)
  else holders.delete(by)
  const now = holders.size > 0
  if (was === now || !shared) return
  void (now ? shared.suspend() : shared.resume()).catch(() => undefined)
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
