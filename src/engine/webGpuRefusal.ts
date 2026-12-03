import { messageOf } from '@shared/guards'
import { coalesced } from '@shared/promises'
import { loadEngine } from './loadEngine'

/** Set once the engine says it can draw: its adapter test is not repeated by every view. A
 *  refusal is not kept — an adapter refused once (the GPU process restarting) may be granted at
 *  the next ask. */
let draws = false

/** The engine's adapter test, one at a time: views that start together share it. The engine is
 *  the one already loaded (`loadEngine` keeps the first). */
const detect = coalesced(async () => (await loadEngine()).detectCapabilities())

/**
 * Why the engine cannot draw with WebGPU on this page, in its own words, or null when it can: the
 * engine's own test (`detectCapabilities`), asked of the engine loaded from `url` (`loadEngine`),
 * the one place the editor and the exported player learn it. A test that throws (an adapter
 * request rejecting) is a refusal in the error's words: an engine that cannot even ask cannot draw
 * here. A load that fails rejects: it is no answer about WebGPU, and the next call loads again.
 */
export async function webGpuRefusal(url?: string): Promise<string | null> {
  await loadEngine(url)
  if (draws) return null
  try {
    const capabilities = await detect()
    if (capabilities.tier === 'unavailable') return capabilities.reason
    draws = true
    return null
  } catch (error) {
    // A workaround for an engine gap (`docs/fr/ecarts-moteur.md`): its test rejects when the
    // adapter request does. It goes the day the pinned engine answers `unavailable` itself.
    return messageOf(error)
  }
}

/** The line a log holds for `reason` (`webGpuRefusal`'s): its wording in one place. */
export const refusalLine = (reason: string): string => `No WebGPU: ${reason}`
