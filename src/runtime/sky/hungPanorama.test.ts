import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { NEUTRAL_ADJUSTMENTS, type AdjustmentStack } from '@shared/domain/adjustments'
import type { Engine } from '@/engine/loadEngine'
import { createHungPanorama, type PaintedSkies } from './hungPanorama'

/** What the backdrop was asked, in order: it draws on the engine, and is tested in the app. */
const backdrop = vi.hoisted(() => ({ log: [] as unknown[][] }))

vi.mock('./skyBackdrop', () => ({
  createSkyBackdrop: (_engine: unknown, options: { onChange: () => void }) => ({
    part: () => null,
    // A hang moves its map, its turn and whether it shows: told as each moves.
    hang: (source: { path?: string } | null, stack: unknown) => {
      backdrop.log.push(['hang', source?.path ?? null, stack])
      options.onChange()
      options.onChange()
    },
    setAdjustments: (stack: unknown) => backdrop.log.push(['grade', stack]),
    dispose: () => undefined,
  }),
}))

vi.mock('./panoramaSource', () => ({
  openPanorama: async (path: string) => ({
    kind: 'picture',
    path,
    image: { width: 2, height: 1, pixels: new Float32Array(8).fill(1) },
    release: () => undefined,
  }),
  paintedPanorama: (image: unknown) => ({
    kind: 'picture',
    path: 'painted',
    image,
    release: () => undefined,
  }),
}))

const A = 'Images/a.png'
const B = 'Images/b.png'

function setup(settleGrade = false, painted?: PaintedSkies) {
  const reads = vi.fn(async (_path: string) => new Uint8Array())
  const watchers: ((path: string) => void)[] = []
  const told: string[] = []
  // `as`: the backdrop is mocked, so nothing here reaches the engine.
  const hung = createHungPanorama({} as Engine, {
    maxWidth: 4,
    read: reads,
    onFrame: () => undefined,
    onBackdrop: () => told.push('backdrop'),
    onHung: () => undefined,
    onLight: () => told.push('light'),
    onProblem: () => undefined,
    watch: listen => {
      watchers.push(listen)
      return () => watchers.splice(watchers.indexOf(listen), 1)
    },
    settleGrade,
    painted,
  })
  return { hung, reads, watchers, told }
}

const graded = (patch: Partial<AdjustmentStack>): AdjustmentStack => ({
  ...NEUTRAL_ADJUSTMENTS,
  ...patch,
})

describe('a file hung as the backdrop', () => {
  it('tells its owner once its light is made, not once for each move of the backdrop or the light', async () => {
    const { hung, told } = setup()
    hung.load(A)
    await hung.settled()
    // The light and the backdrop moved together: one word, not two.
    expect(told).toEqual(['light'])

    told.length = 0
    hung.dispose()
    expect(told).toEqual([])
  })

  beforeEach(() => {
    backdrop.log.length = 0
  })
  afterEach(() => vi.useRealTimers())

  it('reads its file again when it is written or its folder taken away, and no other', async () => {
    const { hung, reads, watchers } = setup()
    hung.load(A)
    await hung.settled()
    expect(reads).toHaveBeenCalledTimes(1)

    watchers[0](B)
    watchers[0]('Img')
    expect(reads).toHaveBeenCalledTimes(1)
    watchers[0](A)
    await hung.settled()
    watchers[0]('Images')
    await hung.settled()
    expect(reads).toHaveBeenCalledTimes(3)

    hung.dispose()
    expect(watchers).toEqual([])
  })

  it('hangs a picture painted unsaved as painted, its file unread, and holds what it hangs', async () => {
    const light = { width: 1, height: 1, pixels: Float32Array.of(9, 9, 9, 1) }
    const held: string[] = []
    const painted: PaintedSkies = {
      lightOf: path => (path === A ? light : undefined),
      hang: path => {
        held.push(path)
        return () => held.splice(held.indexOf(path), 1)
      },
    }
    const { hung, reads, watchers } = setup(false, painted)

    hung.load(A)
    await hung.settled()
    expect(reads).not.toHaveBeenCalled()
    expect(backdrop.log.at(-1)?.[1]).toBe('painted')
    // Read again as it changes: held once all the same.
    watchers[0](A)
    expect(held).toEqual([A])

    hung.load(B)
    await hung.settled()
    expect(reads).toHaveBeenCalledTimes(1)
    expect(held).toEqual([B])
    hung.dispose()
    expect(held).toEqual([])
  })

  it('regrades at once by default', async () => {
    const { hung } = setup()
    hung.load(A)
    await hung.settled()
    hung.grade(graded({ exposure: 1 }))
    expect(backdrop.log.at(-1)).toEqual(['grade', graded({ exposure: 1 })])
    hung.dispose()
  })

  it('turns at once and regrades once the hand settles, under settleGrade', async () => {
    vi.useFakeTimers()
    const { hung } = setup(true)
    hung.load(A)
    await hung.settled()
    backdrop.log.length = 0

    hung.grade(graded({ exposure: 1, rotationY: 0.5 }))
    expect(backdrop.log).toEqual([['grade', graded({ rotationY: 0.5 })]])
    vi.advanceTimersByTime(120)
    expect(backdrop.log.at(-1)).toEqual(['grade', graded({ exposure: 1, rotationY: 0.5 })])
    hung.dispose()
  })

  it('paints what lands under the grade asked for, not the one left waiting', async () => {
    vi.useFakeTimers()
    const { hung } = setup(true)
    hung.load(A)
    await hung.settled()
    hung.grade(graded({ exposure: 2 }))
    backdrop.log.length = 0

    hung.load(B)
    await hung.settled()
    // Handed with the grade, not taken down first: the canvas the last picture held is kept.
    expect(backdrop.log).toEqual([['hang', B, graded({ exposure: 2 })]])
    hung.dispose()
  })

  it('regrades nothing on its way out while the next file is read', async () => {
    vi.useFakeTimers()
    const { hung, reads } = setup(true)
    hung.load(A)
    await hung.settled()
    let arrive = (): void => {}
    reads.mockImplementationOnce(
      () => new Promise(resolve => (arrive = () => resolve(new Uint8Array()))),
    )
    // A drag's quiet still waiting as another file is asked for, with a grade of its own.
    hung.grade(graded({ exposure: 1 }))
    backdrop.log.length = 0
    hung.load(B)
    hung.grade(graded({ exposure: 2 }))

    vi.advanceTimersByTime(1000)
    expect(backdrop.log).toEqual([])
    arrive()
    await hung.settled()
    expect(backdrop.log).toEqual([['hang', B, graded({ exposure: 2 })]])
    hung.dispose()
  })
})
