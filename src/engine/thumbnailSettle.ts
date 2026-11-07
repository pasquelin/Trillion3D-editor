import type { World } from 'trillion3d'
import { THUMBNAIL_GROUND } from './thumbnailGround'

/**
 * When a thumbnail's world has finished drawing its subject. A new world opens its session a
 * second or two after the subject joins (measured 2026-11-06: 40 frames drew the ground alone,
 * 150 the sphere), and a model streams its pages after that: no event says either is done, so the
 * picture is read until it holds something and stops changing.
 */

/** The difference, per channel, under which two pixels are one colour. */
const SAME_COLOUR = 3
/** How long one run of frames is waited for: a world that stopped drawing gives up sooner. */
const FRAMES_TIMEOUT_MS = 4000

/**
 * Draws `world`'s frames until `done` says so of one (handed its delta), then resolves; false
 * after `timeoutMs` with no answer, as a world that stopped drawing gives.
 */
export function framesUntil(
  world: Pick<World, 'onFrame' | 'invalidate'>,
  done: (delta: number) => boolean,
  timeoutMs = FRAMES_TIMEOUT_MS,
): Promise<boolean> {
  return new Promise(resolve => {
    const timer = setTimeout(() => {
      off()
      resolve(false)
    }, timeoutMs)
    const off = world.onFrame(frame => {
      if (!done(frame.delta)) return world.invalidate()
      clearTimeout(timer)
      off()
      resolve(true)
    })
    world.invalidate()
  })
}

/** Resolves once `world` has drawn `count` frames, or false after a while. */
export function framesDrawn(
  world: Pick<World, 'onFrame' | 'invalidate'>,
  count: number,
): Promise<boolean> {
  let drawn = 0
  return framesUntil(world, () => ++drawn >= count)
}

/**
 * Whether a picture (RGBA, top row first) is one colour and one alpha: the ground, the subject not
 * drawn yet. The alpha counts: a black subject drawn over black differs by nothing else.
 */
export function isBlank(pixels: Uint8Array): boolean {
  const [r = 0, g = 0, b = 0, a = 0] = pixels
  for (let at = 0; at < pixels.length; at += 4) {
    const far =
      Math.abs((pixels[at] ?? 0) - r) > SAME_COLOUR ||
      Math.abs((pixels[at + 1] ?? 0) - g) > SAME_COLOUR ||
      Math.abs((pixels[at + 2] ?? 0) - b) > SAME_COLOUR ||
      Math.abs((pixels[at + 3] ?? 0) - a) > SAME_COLOUR
    if (far) return false
  }
  return true
}

const GROUND = Number.parseInt(THUMBNAIL_GROUND.slice(1), 16)
const GROUND_BYTES = [(GROUND >> 16) & 255, (GROUND >> 8) & 255, GROUND & 255]

/** Whether a picture is the capture world's ground alone: what it draws of a subject not drawn. */
const isGround = (pixels: Uint8Array): boolean =>
  isBlank(pixels) &&
  GROUND_BYTES.every((byte, channel) => Math.abs((pixels[channel] ?? 0) - byte) <= SAME_COLOUR)

/** A fingerprint of a picture, FNV-1a over its pixels: two equal ones are the same picture. */
export function pictureSignature(pixels: Uint8Array): number {
  // A word per RGBA pixel, by index: measured on a 208×208 picture, 0.06 ms where an iterator over
  // its bytes took 1.15. A view needs its offset on a word, which a copy gives a subarray.
  const bytes = pixels.byteOffset % 4 === 0 ? pixels : pixels.slice()
  const words = new Uint32Array(bytes.buffer, bytes.byteOffset, bytes.length >> 2)
  let hash = 0x811c9dc5
  for (let at = 0; at < words.length; at++) hash = Math.imul(hash ^ (words[at] ?? 0), 0x01000193)
  for (let at = words.length * 4; at < bytes.length; at++)
    hash = Math.imul(hash ^ (bytes[at] ?? 0), 0x01000193)
  return hash >>> 0
}

/**
 * Reads pictures until one is more than the ground — a value may well be of one colour, and may
 * not stop changing —, or gives up when `read` says the time is over (null). Answers which.
 */
export async function leftGround(read: () => Promise<Uint8Array | null>): Promise<boolean> {
  for (let pixels = await read(); pixels; pixels = await read()) if (!isGround(pixels)) return true
  return false
}

/**
 * Reads pictures until one holds a subject and the next is the same, and answers it; null when
 * `read` says the time is over (null) first.
 */
export async function settledPicture(
  read: () => Promise<Uint8Array | null>,
): Promise<Uint8Array | null> {
  let last: number | null = null
  for (let pixels = await read(); pixels; pixels = await read()) {
    if (isBlank(pixels)) continue
    const signature = pictureSignature(pixels)
    if (signature === last) return pixels
    last = signature
  }
  return null
}
