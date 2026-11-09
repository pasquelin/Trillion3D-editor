// @vitest-environment jsdom
import { describe, expect, it, vi } from 'vitest'
import type { Renderer, Texture } from 'pixi.js'
import type { PassName } from './filterPlan'

/** Every program `Filter.from` was handed, as each pass of the canvas builds one. */
const programs: { vertex: string; fragment: string }[] = []

// Pixi's own, but for what builds a pass — recorded, and handed back as an object holding what the
// builders write into it — and a sprite that draws nothing.
vi.mock('pixi.js', async importOriginal => ({
  ...(await importOriginal<typeof import('pixi.js')>()),
  Filter: {
    from: (options: { gl: { vertex: string; fragment: string } }) => {
      programs.push(options.gl)
      return { resources: {}, once: () => undefined, destroy: () => undefined }
    },
  },
  Sprite: class {
    filters: unknown[] = []
    destroy(): void {}
  },
}))

const { FRAGMENT_PRELUDE } = await import('./shaderPrelude')
const { gaussianPasses } = await import('./gaussian')
const { createRetouch } = await import('./retouchFilter')
const { footprinting } = await import('./footprint')
const { gradingFor } = await import('./layerFilters')
const { ADJUSTMENT_KINDS } = await import('./canvasState')
const { straighteningPass } = await import('./readback')
const { createSoftCut } = await import('./selectionMask')
const { FilterKit } = await import('./filterPasses')
const { SOURCE } = await import('./filterPlan')
const { viewTransform } = await import('./viewTransform')
const { inkPass } = await import('./inkFilter')

/** Every pass of the Filter menu, each named once: a pass added there is a key missing here. */
const FILTER_PASSES: Record<PassName, true> = {
  half: true,
  gauss: true,
  up: true,
  comb: true,
  detail: true,
  noise: true,
  median: true,
  cells: true,
  spread: true,
  emboss: true,
  edges: true,
  offset: true,
  clouds: true,
  normal: true,
  opaque: true,
}

/** The canvas's sources, as text: the modules that build a pass are the ones naming `Filter.from(`. */
const SOURCES: Record<string, string> = import.meta.glob(['./*.ts', '!./*.test.ts'], {
  query: '?raw',
  import: 'default',
  eager: true,
})

/** Builds every pass the canvas draws through, each kind of it once. */
function buildEveryPass(): void {
  gaussianPasses()
  for (const straight of [false, true]) {
    for (const light of [false, true]) {
      createRetouch('blur', straight, light)
      createRetouch('sharpen', straight, light)
    }
  }
  footprinting()
  for (const kind of ADJUSTMENT_KINDS) for (const light of [false, true]) gradingFor(kind, light)
  straighteningPass()
  viewTransform()
  inkPass([0.5, 0.25, 0], 'normal', [1, 2, 4])
  // `as`: the pass reads no more of a texture than its source and its size.
  const scratch = { source: {}, width: 1, height: 1 } as unknown as Texture
  createSoftCut(scratch, scratch)
  // `as`: a kit asks a renderer only to link what it built, which this one, with no GL, never does.
  const kit = new FilterKit({} as Renderer)
  for (const pass of Object.keys(FILTER_PASSES)) {
    // `as`: the keys of a record of every pass name.
    const step = { pass: pass as PassName, read: SOURCE, into: 'out', size: scratch, wrap: false }
    kit.run(scratch, { steps: [{ ...step, uniforms: {} }], result: 'out' })
  }
}

describe('the passes of the canvas', () => {
  // Pixi compiles a program as GLSL ES 1.00 unless its fragment names 3.00 on its first line: then
  // a constant array or a loop over a uniform array fails, and the pass lays black.
  it('open every fragment with the one prelude, in GLSL ES 3.00 throughout', () => {
    programs.length = 0

    buildEveryPass()

    expect(programs.length).toBeGreaterThan(0)
    for (const { vertex, fragment } of programs) {
      expect(fragment.startsWith(FRAGMENT_PRELUDE)).toBe(true)
      for (const source of [vertex, fragment]) {
        expect(source).not.toMatch(/\b(gl_FragColor|texture2D|varying|attribute)\b/)
      }
    }
  })

  it('are built only by the modules this guard builds', () => {
    const building = Object.entries(SOURCES)
      .filter(([, source]) => source.includes('Filter.from('))
      .map(([path]) => path.replace('./', ''))
      .sort()

    expect(building).toEqual([
      'adjustFilter.ts',
      'filterPasses.ts',
      'footprint.ts',
      'gaussian.ts',
      'inkFilter.ts',
      'layerFilters.ts',
      'readback.ts',
      'retouchFilter.ts',
      'selectionMask.ts',
      'viewTransform.ts',
    ])
  })
})
