import { describe, expect, it } from 'vitest'
import { THUMBNAIL_SIZE } from '@shared/domain/project'
import { tileWave, waveBars } from './waveTile'

const tone = (seconds: number, level: number, rate = 8000) => ({
  sampleRate: rate,
  channels: [
    Float32Array.from({ length: seconds * rate }, (_unused, at) => Math.sin(at / 3) * level),
  ],
})

describe('a sound drawn on its tile', () => {
  it('spreads the whole take across the tile, inside its margins', () => {
    const bars = waveBars(tileWave(tone(3, 0.5)))

    expect(bars.length).toBeGreaterThan(THUMBNAIL_SIZE / 2)
    expect(Math.min(...bars.map(bar => bar.x))).toBeGreaterThan(0)
    expect(Math.max(...bars.map(bar => bar.x))).toBeLessThan(THUMBNAIL_SIZE)
  })

  // A blip of a twentieth of a second is still a picture as wide as a long take's.
  it('fills the width with a take shorter than the tile has pixels', () => {
    expect(waveBars(tileWave(tone(0.05, 0.5, 44_100))).length).toBe(THUMBNAIL_SIZE - 32)
  })

  // Fitted to its own peak: a whisper and a shout of the same shape draw the same picture.
  it('draws a quiet take as tall as a loud one', () => {
    const quiet = waveBars(tileWave(tone(1, 0.05)))
    const loud = waveBars(tileWave(tone(1, 0.9)))
    const tallest = (bars: typeof quiet) => Math.max(...bars.map(bar => bar.height))

    expect(tallest(quiet)).toBeCloseTo(tallest(loud), 3)
  })

  it('draws silence as a line through the middle', () => {
    const bars = waveBars(tileWave(tone(1, 0)))

    expect(bars.every(bar => bar.height === 1 && bar.y === THUMBNAIL_SIZE / 2 - 0.5)).toBe(true)
  })

  it('draws nothing for a take with no samples', () => {
    expect(waveBars(tileWave(tone(0, 0.5)))).toEqual([])
  })
})
