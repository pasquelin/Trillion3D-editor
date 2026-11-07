import { describe, expect, it } from 'vitest'
import type { AudioData } from './audioData'
import { encodeWav } from './wav'
import { readWav } from './wavRead'

const stereo: AudioData = {
  sampleRate: 22_050,
  channels: [Float32Array.from([0, 0.5, -0.5, 1]), Float32Array.from([0.25, -0.25, 0, -1])],
}

describe('reading a wav back', () => {
  it('gives back what encodeWav wrote, at its own rate, within a quantisation step', () => {
    const read = readWav(encodeWav(stereo))
    expect(read?.sampleRate).toBe(22_050)
    expect(read?.channels).toHaveLength(2)
    for (const [channel, samples] of stereo.channels.entries())
      for (const [frame, sample] of samples.entries())
        expect(read?.channels[channel]?.[frame]).toBeCloseTo(sample, 3)
  })

  it('reads 32-bit float samples as they are', () => {
    const bytes = new Uint8Array(44 + 8)
    const view = new DataView(bytes.buffer)
    const ascii = (at: number, text: string) =>
      [...text].forEach((char, index) => view.setUint8(at + index, char.charCodeAt(0)))
    ascii(0, 'RIFF')
    view.setUint32(4, bytes.length - 8, true)
    ascii(8, 'WAVE')
    ascii(12, 'fmt ')
    view.setUint32(16, 16, true)
    view.setUint16(20, 3, true)
    view.setUint16(22, 1, true)
    view.setUint32(24, 48_000, true)
    view.setUint16(34, 32, true)
    ascii(36, 'data')
    view.setUint32(40, 8, true)
    view.setFloat32(44, 0.75, true)
    view.setFloat32(48, -0.125, true)
    expect(readWav(bytes)?.channels[0]).toEqual(Float32Array.from([0.75, -0.125]))
  })

  it('leaves anything that is not a wav to the browser', () => {
    expect(readWav(new TextEncoder().encode('ID3 an mp3, say'))).toBeNull()
  })
})
