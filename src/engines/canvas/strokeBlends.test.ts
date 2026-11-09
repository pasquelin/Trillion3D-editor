import { describe, expect, it, vi } from 'vitest'

vi.mock('pixi.js', () => ({ RendererType: { WEBGL: 1, WEBGPU: 2 } }))

const { CUT_TO_SOURCE, KEEPING_ALPHA, REPLACING, registerStrokeBlends } =
  await import('./strokeBlends')

/** WebGL's blend factors, by the numbers the spec gives them. */
const GL = { ZERO: 0, ONE: 1, SRC_ALPHA: 0x302, ONE_MINUS_SRC_ALPHA: 0x303, DST_ALPHA: 0x304 }

/**
 * A renderer of `type`: its state's blend table, and the listeners of its context changes — the
 * two things registering a blend touches.
 */
function renderer(type: number, webGLVersion = 2) {
  const listeners: { contextChange: () => void }[] = []
  const blendModesMap: Record<string, number[]> = { normal: [GL.ONE, GL.ONE_MINUS_SRC_ALPHA] }
  const built = {
    type,
    gl: GL,
    context: { webGLVersion },
    state: { blendModesMap },
    runners: {
      contextChange: { add: (listener: { contextChange: () => void }) => listeners.push(listener) },
    },
  }
  // A double: only `type`, `gl`, the context's version, the state's table and the context runner
  // are read.
  const handed = built as unknown as Parameters<typeof registerStrokeBlends>[0]
  return { handed, blendModesMap, listeners }
}

describe('the blends strokes write with', () => {
  it('lay the colour at the alpha each pixel had, cut to the alpha laid, and replace', () => {
    const { handed, blendModesMap } = renderer(1)

    expect(registerStrokeBlends(handed)).toBe(true)

    // colour = src × dstα + dst × (1 − srcα), alpha kept; dst × srcα; and src.
    expect(blendModesMap[KEEPING_ALPHA]).toEqual([
      GL.DST_ALPHA,
      GL.ONE_MINUS_SRC_ALPHA,
      GL.ZERO,
      GL.ONE,
    ])
    expect(blendModesMap[CUT_TO_SOURCE]).toEqual([GL.ZERO, GL.SRC_ALPHA])
    expect(blendModesMap[REPLACING]).toEqual([GL.ONE, GL.ZERO])
  })

  // Pixi builds its table again when the context comes back: the blends must come back with it.
  it('are added again after a lost context', () => {
    const { handed, blendModesMap, listeners } = renderer(1)
    registerStrokeBlends(handed)

    for (const name of Object.keys(blendModesMap)) delete blendModesMap[name]
    for (const listener of listeners) listener.contextChange()

    expect(Object.keys(blendModesMap).sort()).toEqual(
      [CUT_TO_SOURCE, KEEPING_ALPHA, REPLACING].sort(),
    )
  })

  // WebGPU keys a blend by a fixed list of ids; WebGL 1 compiles none of the canvas's passes.
  it.each([
    ['WebGPU', 2, 2],
    ['WebGL 1', 1, 1],
  ])('are left out of %s, which is said', (_, type, version) => {
    const { handed, blendModesMap, listeners } = renderer(type, version)

    expect(registerStrokeBlends(handed)).toBe(false)

    expect(Object.keys(blendModesMap)).toEqual(['normal'])
    expect(listeners).toEqual([])
  })
})
