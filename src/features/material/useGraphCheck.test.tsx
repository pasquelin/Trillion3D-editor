// @vitest-environment jsdom
import '@/testing/setup-fixtures'
import type { GraphCost } from 'trillion3d'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { newMaterial, type MaterialFile } from '@/model/materialAsset'
import type { GraphFault } from '@/model/materialInspection'
import { act, renderHook } from '@/testing/library-fixtures'
import { useGraphCheck } from './useDrawnMaterial'

/** The compiler's answers, held until a test lets them land. */
const asked = vi.hoisted(() => ({
  inspections: [] as { land(faults: unknown): void }[],
  costs: new Map<unknown, { land(cost: unknown): void; answer: Promise<unknown> }>(),
}))

vi.mock('@/engine/materialCheck', () => ({
  inspectMaterial: () => new Promise(land => asked.inspections.push({ land })),
  // The count of a file is asked once, however often it is asked for: the same answer again.
  costMaterial: (file: unknown) => {
    const held = asked.costs.get(file)
    if (held) return held.answer
    let land: (cost: unknown) => void = () => {}
    const answer = new Promise(resolve => (land = resolve))
    asked.costs.set(file, { land, answer })
    return answer
  },
  holdCheck: () => () => {},
}))

const STAGE = { instructions: 1, textureReads: 0, outputs: [] }
const COST: GraphCost = {
  vertex: STAGE,
  pixel: STAGE,
  samplers: { used: 1, max: 16 },
  textures: { used: 1, max: 64 },
}
const FAULT = { node: 'n1', output: null, message: 'A refused node' }
const CLEAN: GraphFault[] = []

const graphed = (): MaterialFile => ({ ...newMaterial(), graph: { nodes: [], outputs: {} } })
/** The same material with other content: a file edited. */
const edited = (file: MaterialFile): MaterialFile => ({ ...file, domain: 'lightFunction' })

type Props = { file: MaterialFile; withCost: boolean; faults?: (typeof FAULT)[] }
const mounted = (file: MaterialFile, withCost: boolean) => {
  const initialProps: Props = { file, withCost }
  return renderHook(
    (props: Props) =>
      useGraphCheck(
        'Materials/A.mtlx',
        { file: props.file, problem: null, faults: props.faults ?? [] },
        props.withCost,
      ),
    { initialProps },
  )
}

/** The check's settle delay passes: the inspection is asked. */
const settle = () => act(async () => void vi.advanceTimersByTime(300))
const landInspection = (answer: GraphFault[], at = asked.inspections.length - 1) =>
  act(async () => void asked.inspections[at]?.land(answer))
const landCost = (cost: GraphCost | null) =>
  act(async () => void [...asked.costs.values()].at(-1)?.land(cost))
/** The panel's effects and the promises they wait on settle. */
const flush = () => act(async () => {})

beforeEach(() => {
  vi.useFakeTimers()
  asked.inspections.length = 0
  asked.costs.clear()
})
afterEach(() => vi.useRealTimers())

describe('the check of a graph and its cost', () => {
  it('counts the cost when the panel is shown after the check', async () => {
    const file = graphed()
    const hook = mounted(file, false)
    await settle()
    await landInspection(CLEAN)
    expect(asked.costs.size).toBe(0)
    hook.rerender({ file, withCost: true })
    expect(asked.inspections).toHaveLength(1)
    expect(asked.costs.size).toBe(1)
    await landCost(COST)
    expect(hook.result.current.cost).toBe(COST)
  })

  it('asks the count at once when the panel is shown while the check is under way', async () => {
    const file = graphed()
    const hook = mounted(file, false)
    await settle()
    hook.rerender({ file, withCost: true })
    // Whether the file may be counted is decided where the build is kept, not here.
    expect(asked.costs.size).toBe(1)
    await landCost(COST)
    expect(hook.result.current.cost).toBe(COST)
    expect(asked.inspections).toHaveLength(1)
  })

  it('shows no cost when the panel was hidden before the count landed', async () => {
    const file = graphed()
    const hook = mounted(file, true)
    await settle()
    hook.rerender({ file, withCost: false })
    await landCost(COST)
    expect(hook.result.current.cost).toBeNull()
  })

  it('checks a new file once and counts it, the panel shown', async () => {
    const first = graphed()
    const hook = mounted(first, false)
    await settle()
    await landInspection(CLEAN)
    const next = edited(first)
    hook.rerender({ file: next, withCost: true })
    await settle()
    expect(asked.inspections).toHaveLength(2)
    expect(asked.costs.size).toBe(1)
    await landCost(COST)
    expect(hook.result.current.cost).toBe(COST)
  })

  it('shows the faults the check found', async () => {
    const file = graphed()
    const hook = mounted(file, false)
    await settle()
    await landInspection([FAULT])
    expect(hook.result.current.faults).toEqual([FAULT])
  })

  it('counts a file once, however often the panel is hidden and shown', async () => {
    const file = graphed()
    const hook = mounted(file, true)
    await settle()
    await landInspection(CLEAN)
    await landCost(COST)
    hook.rerender({ file, withCost: false })
    expect(hook.result.current.cost).toBeNull()
    hook.rerender({ file, withCost: true })
    await flush()
    expect(hook.result.current.cost).toBe(COST)
    expect(asked.inspections).toHaveLength(1)
    expect(asked.costs.size).toBe(1)
  })

  it('shows none of the old file’s cost while the new file’s is awaited', async () => {
    const first = graphed()
    const hook = mounted(first, true)
    await settle()
    await landInspection(CLEAN)
    await landCost(COST)
    expect(hook.result.current.cost).toBe(COST)
    hook.rerender({ file: edited(first), withCost: true })
    expect(hook.result.current.cost).toBeNull()
  })

  it('asks nothing more once the document is closed', async () => {
    const file = graphed()
    const hook = mounted(file, false)
    await settle()
    hook.unmount()
    await settle()
    expect(asked.inspections).toHaveLength(1)
  })
})
