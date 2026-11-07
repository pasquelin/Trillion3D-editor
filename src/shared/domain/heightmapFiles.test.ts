import { describe, expect, it } from 'vitest'
import { heightmapFromPng, png16FromHeightmap } from './heightmapFiles'

const ramp = (width: number, height: number) => ({
  width,
  height,
  values: Float32Array.from({ length: width * height }, (_, at) => at / (width * height)),
})

/** Where the first chunk of `type` starts, at its length field. */
function chunkAt(bytes: Uint8Array, type: string): number {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength)
  for (let at = 8; at + 8 <= bytes.length; at += view.getUint32(at) + 12)
    if (String.fromCharCode(...bytes.subarray(at + 4, at + 8)) === type) return at
  throw new Error(`no ${type}`)
}

describe('a 16-bit heightmap PNG read back', () => {
  it('keeps every sample to the 16-bit step', () => {
    const slope = ramp(9, 7)
    const back = heightmapFromPng(png16FromHeightmap(slope))
    expect(back.width).toBe(9)
    expect(back.height).toBe(7)
    back.values.forEach((value, at) => expect(value).toBeCloseTo(slope.values[at] ?? 0, 4))
  })

  it('refuses a file whose data no longer matches its CRC', () => {
    const bytes = png16FromHeightmap(ramp(8, 8))
    const idat = chunkAt(bytes, 'IDAT')
    // The last byte of the chunk's data: its checksum then fails.
    bytes[idat + 8 + new DataView(bytes.buffer).getUint32(idat) - 1] ^= 0xff
    expect(() => heightmapFromPng(bytes)).toThrow(/CRC/)
  })

  it('refuses a header asking for more rows than its data could hold', () => {
    const bytes = png16FromHeightmap(ramp(8, 8))
    const ihdr = chunkAt(bytes, 'IHDR')
    const view = new DataView(bytes.buffer)
    view.setUint32(ihdr + 8, 60000)
    view.setUint32(ihdr + 12, 60000)
    // Signed again, so only the size can be wrong.
    const crc = crcOf(bytes.subarray(ihdr + 4, ihdr + 8 + 13))
    view.setUint32(ihdr + 8 + 13, crc)
    expect(() => heightmapFromPng(bytes)).toThrow(/too short/)
  })
})

function crcOf(bytes: Uint8Array): number {
  let crc = 0xffffffff
  for (const byte of bytes) {
    crc ^= byte
    for (let k = 0; k < 8; k++) crc = crc & 1 ? 0xedb88320 ^ (crc >>> 1) : crc >>> 1
  }
  return (crc ^ 0xffffffff) >>> 0
}
