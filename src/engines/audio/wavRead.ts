import type { AudioData } from './audioData'

/**
 * A PCM or float WAV read back without a browser, at its own sample rate — what `encodeWav`
 * writes and what « Appliquer » writes over. `decodeAudioData` resamples to its context's rate,
 * so a take applied after a browser decode would come back at another rate than it went in; and
 * the actions run headless, where no `AudioContext` exists. Anything else answers `null` and is
 * left to the browser.
 */
export function readWav(bytes: Uint8Array): AudioData | null {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength)
  const ascii = (at: number): string =>
    at + 4 <= view.byteLength
      ? String.fromCharCode(...[0, 1, 2, 3].map(offset => view.getUint8(at + offset)))
      : ''
  if (ascii(0) !== 'RIFF' || ascii(8) !== 'WAVE') return null

  let format: { code: number; channels: number; rate: number; bits: number } | null = null
  let at = 12
  while (at + 8 <= view.byteLength) {
    const id = ascii(at)
    const size = view.getUint32(at + 4, true)
    const body = at + 8
    if (id === 'fmt ' && size >= 16) {
      const code = view.getUint16(body, true)
      format = {
        // WAVE_FORMAT_EXTENSIBLE names its real format in the first two bytes of its GUID.
        code: code === 0xfffe && size >= 40 ? view.getUint16(body + 24, true) : code,
        channels: view.getUint16(body + 2, true),
        rate: view.getUint32(body + 4, true),
        bits: view.getUint16(body + 14, true),
      }
    }
    if (id === 'data' && format) return samplesOf(view, body, size, format)
    // Chunks are padded to an even length.
    at = body + size + (size % 2)
  }
  return null
}

function samplesOf(
  view: DataView,
  from: number,
  size: number,
  format: { code: number; channels: number; rate: number; bits: number },
): AudioData | null {
  const { code, channels: count, rate, bits } = format
  const width = bits / 8
  const read = sampleReader(view, code, bits)
  if (!read || count < 1 || rate <= 0) return null
  // A data chunk cut short by the writer still holds the frames before the cut.
  const frames = Math.floor(Math.min(size, view.byteLength - from) / (width * count))
  const channels = Array.from({ length: count }, () => new Float32Array(frames))
  for (let frame = 0; frame < frames; frame++)
    for (let channel = 0; channel < count; channel++) {
      const samples = channels[channel]
      if (samples) samples[frame] = read(from + (frame * count + channel) * width)
    }
  return { sampleRate: rate, channels }
}

/** The one sample at a byte, between −1 and 1, for the formats a game's sounds come in. */
function sampleReader(view: DataView, code: number, bits: number): ((at: number) => number) | null {
  if (code === 3 && bits === 32) return at => view.getFloat32(at, true)
  if (code !== 1) return null
  switch (bits) {
    case 8:
      return at => (view.getUint8(at) - 128) / 128
    case 16:
      return at => view.getInt16(at, true) / 0x8000
    case 24:
      return at => {
        const low = view.getUint16(at, true)
        const high = view.getInt8(at + 2)
        return (high * 0x10000 + low) / 0x800000
      }
    case 32:
      return at => view.getInt32(at, true) / 0x80000000
    default:
      return null
  }
}
