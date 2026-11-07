import { describe, expect, it } from 'vitest'
import { NEUTRAL_ADJUSTMENTS } from '@shared/domain/adjustments'
import { pictureFromExr } from '@shared/domain/openExr'
import { decodePng } from '@shared/domain/png'
import { decodeRgbe, encodeRgbe } from '@shared/domain/rgbe'
import { createSkyboxContent, type SkyboxContent } from '@shared/domain/skybox'
import { renderSkyboxFiles } from './skyboxExport'

/** A `.hdr` source: decoded without a browser, so the whole export runs here. */
function radiance(width: number, height: number) {
  const pixels = new Float32Array(width * height * 4)
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const at = (y * width + x) * 4
      // Top half lit past white, bottom half a dim red: range and a way up to check.
      pixels.set(y < height / 2 ? [4, 2, 1, 1] : [0.25, 0, 0, 1], at)
    }
  }
  return encodeRgbe(pixels, width, height)
}

const content = (patch: Partial<SkyboxContent> = {}): SkyboxContent => ({
  ...createSkyboxContent(),
  source: { path: 'Images/sky.hdr' },
  ...patch,
})

const read = (file: Uint8Array) => async () => file

describe('what an export writes', () => {
  it('names six faces as an importer matches them, as PNG', async () => {
    const files = await renderSkyboxFiles(
      content(),
      'Dawn',
      { kind: 'faces', size: 8 },
      read(radiance(64, 32)),
    )
    expect(files.map(file => file.name)).toEqual([
      'Dawn_Rt',
      'Dawn_Lf',
      'Dawn_Up',
      'Dawn_Dn',
      'Dawn_Ft',
      'Dawn_Bk',
    ])
    expect(files.every(file => file.extension === '.png')).toBe(true)
    const face = decodePng(files[0].bytes)
    expect(face.width).toBe(8)
    expect(face.height).toBe(8)
  })

  it('draws the sky the right way up on every side face', async () => {
    const files = await renderSkyboxFiles(
      content(),
      'Dawn',
      { kind: 'faces', size: 8 },
      read(radiance(64, 32)),
    )
    for (const index of [0, 1, 4, 5]) {
      const { pixels } = decodePng(files[index].bytes)
      // The top row looks up, into the part lit past white: it clips there.
      expect(pixels[0]).toBe(255)
      expect(pixels[(7 * 8 + 3) * 4 + 1]).toBe(0)
    }
    expect(decodePng(files[2].bytes).pixels[1]).toBeGreaterThan(200)
    expect(decodePng(files[3].bytes).pixels[1]).toBe(0)
  })

  it('writes one Radiance file that keeps the range and the grade', async () => {
    const files = await renderSkyboxFiles(
      content({ adjustments: { ...NEUTRAL_ADJUSTMENTS, exposure: 1 } }),
      'Dawn',
      { kind: 'panorama', target: 'sky.hdr' },
      read(radiance(16, 8)),
    )
    expect(files).toHaveLength(1)
    expect(files[0].name).toBe('Dawn')
    expect(files[0].extension).toBe('.hdr')
    const back = decodeRgbe(files[0].bytes)
    expect(back.width).toBe(16)
    expect(back.pixels[0]).toBeGreaterThan(7.5)
    expect(back.pixels[0]).toBeLessThan(8.5)
  })

  it('writes one OpenEXR file that keeps the range, the top row first', async () => {
    const files = await renderSkyboxFiles(
      content(),
      'Dawn',
      { kind: 'panorama', target: 'sky.exr' },
      read(radiance(16, 8)),
    )
    expect(files[0].extension).toBe('.exr')
    const back = pictureFromExr(files[0].bytes)
    expect(back.width).toBe(16)
    expect(back.height).toBe(8)
    expect(back.pixels[0]).toBeCloseTo(4, 1)
    expect(back.pixels[1]).toBeCloseTo(2, 1)
    expect(back.pixels[7 * 16 * 4]).toBeCloseTo(0.25, 1)
  })

  it('turns the horizon into a panorama, as the viewer shows it', async () => {
    const width = 16
    const pixels = new Float32Array(width * 4)
    pixels.set([8, 8, 8, 1], 0)
    const files = await renderSkyboxFiles(
      content({ adjustments: { ...NEUTRAL_ADJUSTMENTS, rotationY: (Math.PI * 2 * 3) / width } }),
      'Dawn',
      { kind: 'panorama', target: 'sky.hdr' },
      read(encodeRgbe(pixels, width, 1)),
    )
    const back = decodeRgbe(files[0].bytes)
    // Read three columns further along: the bright column lands three columns back, on the seam.
    expect(back.pixels[(width - 3) * 4]).toBeGreaterThan(4)
    expect(back.pixels[0]).toBeLessThan(1)
  })

  it('refuses a sky with no picture', async () => {
    await expect(
      renderSkyboxFiles(
        createSkyboxContent(),
        'Dawn',
        { kind: 'faces', size: 8 },
        read(new Uint8Array()),
      ),
    ).rejects.toThrow(/no picture/)
  })
})

describe('what an export tells whoever watches it', () => {
  it('hears each step up to the last, a face at a time', async () => {
    const steps: [number, number][] = []
    await renderSkyboxFiles(content(), 'Dawn', { kind: 'faces', size: 8 }, read(radiance(64, 32)), {
      onStep: (done, total) => steps.push([done, total]),
    })

    expect(steps.at(0)).toEqual([1, 8])
    expect(steps.at(-1)).toEqual([8, 8])
    expect(steps.map(([done]) => done)).toEqual([1, 2, 3, 4, 5, 6, 7, 8])
  })

  it('counts one file for a panorama', async () => {
    const steps: number[] = []
    await renderSkyboxFiles(
      content(),
      'Dawn',
      { kind: 'panorama', target: 'sky.hdr' },
      read(radiance(64, 32)),
      { onStep: (done, total) => steps.push(done / total) },
    )

    expect(steps.at(-1)).toBe(1)
  })

  it('stops between two faces once told to', async () => {
    const stop = new AbortController()
    const asked = renderSkyboxFiles(
      content(),
      'Dawn',
      { kind: 'faces', size: 8 },
      read(radiance(64, 32)),
      {
        signal: stop.signal,
        onStep: done => {
          if (done === 3) stop.abort()
        },
      },
    )

    await expect(asked).rejects.toThrow()
  })
})
