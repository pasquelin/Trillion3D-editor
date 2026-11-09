// @vitest-environment jsdom
import { describe, expect, it, vi } from 'vitest'
import type { Texture } from 'pixi.js'

/** Every program `Filter.from` was handed, as each pass of the canvas builds one. */
const programs: { vertex: string; fragment: string }[] = []

// Pixi's own, but for what builds a pass — recorded, and handed back as an object holding what the
// builders write into it — and a sprite that draws nothing, at whatever size.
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
    setSize(): void {}
    destroy(): void {}
  },
}))

const { FRAGMENT_PRELUDE } = await import('./shaderPrelude')
const { gaussianPasses } = await import('./gaussian')
const { createRetouch } = await import('./retouchFilter')
const { createHeal } = await import('./healFilter')
const { footprinting } = await import('./footprint')
const { gradingFor } = await import('./layerFilters')
const { ADJUSTMENT_KINDS } = await import('./canvasState')
const { straighteningPass } = await import('./readback')
const { createSoftCut } = await import('./selectionMask')
const { FILTER_PASSES } = await import('./filterPasses')
const { STYLE_PASSES } = await import('./stylePasses')
const { viewTransform } = await import('./viewTransform')
const { inkPass } = await import('./inkFilter')

/**
 * The canvas's sources, as text: the modules that build a pass are the ones naming `Filter.from(` or
 * `Shader.from(`.
 */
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
  // Straight or not, a stroke sets on the healing brushes' passes (`Heal.start`).
  createHeal(false)
  createHeal(true)
  footprinting()
  for (const kind of ADJUSTMENT_KINDS) for (const light of [false, true]) gradingFor(kind, light)
  straighteningPass()
  viewTransform()
  inkPass([0.5, 0.25, 0], 'normal', [1, 2, 4])
  // `as`: the pass reads no more of a texture than its source and its size.
  const scratch = { source: {}, width: 1, height: 1 } as unknown as Texture
  createSoftCut(scratch, scratch)
}

describe('the passes of the canvas', () => {
  // Pixi compiles a program as GLSL ES 1.00 unless its fragment names 3.00 on its first line: then
  // a constant array or a loop over a uniform array fails, and the pass lays black.
  it('open every fragment with the one prelude, in GLSL ES 3.00 throughout', () => {
    programs.length = 0

    buildEveryPass()

    expect(programs.length).toBeGreaterThan(0)
    // The Filter menu's and the layer styles' passes are meshes, each with a shader of its own:
    // their sources as written.
    const meshes = [...Object.values(FILTER_PASSES), ...Object.values(STYLE_PASSES)].map(
      ({ fragment }) => ({ vertex: '', fragment }),
    )
    for (const { vertex, fragment } of [...programs, ...meshes]) {
      expect(fragment.startsWith(FRAGMENT_PRELUDE)).toBe(true)
      for (const source of [vertex, fragment]) {
        expect(source).not.toMatch(/\b(gl_FragColor|texture2D|varying|attribute)\b/)
      }
    }
  })

  it('are built only by the modules this guard builds', () => {
    const building = Object.entries(SOURCES)
      .filter(([, source]) => source.includes('Filter.from(') || source.includes('Shader.from('))
      .map(([path]) => path.replace('./', ''))
      .sort()

    expect(building).toEqual([
      'adjustFilter.ts',
      'footprint.ts',
      'gaussian.ts',
      'healFilter.ts',
      'inkFilter.ts',
      'layerFilters.ts',
      'meshPasses.ts',
      'readback.ts',
      'retouchFilter.ts',
      'selectionMask.ts',
      'viewTransform.ts',
    ])
  })
})
