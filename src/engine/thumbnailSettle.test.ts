import { describe, expect, it, vi } from 'vitest'
import {
  framesDrawn,
  isBlank,
  leftGround,
  pictureSignature,
  settledPicture,
} from './thumbnailSettle'

/** A 2×2 picture of one colour, a pixel of it changed where asked. */
function picture(dot?: [number, number, number]): Uint8Array {
  const pixels = new Uint8Array(16)
  for (let at = 0; at < 16; at += 4) pixels.set([43, 45, 49, 255], at)
  if (dot) pixels.set([...dot, 255], 4)
  return pixels
}

/** Hands the pictures one by one, then null: the time is over. */
const reading = (pictures: Uint8Array[]) => async () => pictures.shift() ?? null

describe('when a thumbnail has finished drawing', () => {
  it('takes a picture of the ground alone for one not drawn yet', () => {
    expect(isBlank(picture())).toBe(true)
    expect(isBlank(picture([200, 40, 40]))).toBe(false)
  })

  // Over black, a black subject differs from the ground by its alpha alone (`clearedPixels`).
  it('does not take a black subject on a black ground for the ground', () => {
    const pixels = new Uint8Array(16)
    for (let at = 0; at < 16; at += 4) pixels[at + 3] = 255
    expect(isBlank(pixels)).toBe(true)
    pixels[7] = 0
    expect(isBlank(pixels)).toBe(false)
  })

  it('tells two pictures apart by their fingerprint', () => {
    expect(pictureSignature(picture([200, 40, 40]))).toBe(pictureSignature(picture([200, 40, 40])))
    expect(pictureSignature(picture([200, 40, 40]))).not.toBe(pictureSignature(picture([9, 9, 9])))
  })

  // A new world draws its ground for a second or two before the subject, then pages stream in.
  it('waits past the ground and the pictures still changing, for two alike', async () => {
    const pictures = [picture(), picture(), picture([90, 90, 90]), picture([200, 40, 40])]
    pictures.push(picture([200, 40, 40]), picture([1, 2, 3]))

    const kept = pictures[4]
    await expect(settledPicture(reading(pictures))).resolves.toBe(kept)
    // The last one was never read: two alike are enough, and the second is the picture kept.
    expect(pictures).toHaveLength(1)
  })

  it('gives up when the time runs out on a subject never drawn', async () => {
    await expect(settledPicture(reading([picture(), picture(), picture()]))).resolves.toBeNull()
  })

  // A value of one colour is a picture too, and the ground is what shows until it is drawn.
  it('reads past the ground for a value of one colour', async () => {
    const value = new Uint8Array(16).fill(200)
    const pictures = [picture(), picture(), value, picture()]
    await expect(leftGround(reading(pictures))).resolves.toBe(true)
    expect(pictures).toHaveLength(1)
  })

  it('gives up when the time runs out on a value never drawn', async () => {
    await expect(leftGround(reading([picture(), picture()]))).resolves.toBe(false)
  })

  it('stops waiting on a world that draws no frame', async () => {
    vi.useFakeTimers()
    const waiting = framesDrawn({ onFrame: () => () => undefined, invalidate: () => undefined }, 1)
    await vi.advanceTimersByTimeAsync(5_000)
    await expect(waiting).resolves.toBe(false)
    vi.useRealTimers()
  })
})
