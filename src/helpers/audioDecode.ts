import { audioDataOf, type AudioData } from '@/engines/audio/audioData'
import { readWav } from '@/engines/audio/wavRead'

/** The rate a compressed take is decoded at when the file does not say: ADS's decode worker's. */
const COMPRESSED_RATE = 44_100

/**
 * A sound file's bytes as plain arrays — AI Desktop Studio's `decodeAsset`, for a file of the
 * project. A WAV is read here, at its own rate; anything else goes to the browser, through an
 * `OfflineAudioContext`, which holds no output device (ADS closes the `AudioContext` of its
 * fallback for that very reason).
 */
export async function decodeSoundBytes(bytes: Uint8Array): Promise<AudioData> {
  const wav = readWav(bytes)
  if (wav) return wav
  if (typeof OfflineAudioContext === 'undefined') throw new Error('this page cannot decode sound')
  const context = new OfflineAudioContext(1, 1, COMPRESSED_RATE)
  // A copy, which `decodeAudioData` may detach: the caller's bytes are not ours to take.
  const buffer = await context.decodeAudioData(bytes.slice().buffer)
  return audioDataOf(buffer)
}
