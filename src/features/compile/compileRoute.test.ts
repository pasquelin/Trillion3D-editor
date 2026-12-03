import { describe, expect, it } from 'vitest'
import {
  readsGpu,
  routeCompile,
  type BridgeCompiler,
  type CompileFacts,
  type PageBlock,
  type Runner,
} from './compileRoute'

const facts = (patch: Partial<CompileFacts>): CompileFacts => ({
  asked: null,
  page: null,
  hlod: false,
  gpu: true,
  bridge: 'none',
  ...patch,
})

describe('routeCompile', () => {
  it('compiles in the page by default, bridge or not', () => {
    expect(routeCompile(facts({}))).toEqual({ runner: 'page' })
    expect(routeCompile(facts({ bridge: 'ready' }))).toEqual({ runner: 'page' })
  })

  it('compiles an HLOD in the page when the page has a GPU', () => {
    expect(routeCompile(facts({ hlod: true, gpu: true }))).toEqual({ runner: 'page' })
  })

  it('runs on the bridge when asked, and only when it has its compiler', () => {
    expect(routeCompile(facts({ asked: 'bridge', bridge: 'ready' }))).toEqual({
      runner: 'bridge',
      reason: 'asked',
    })
    const absent: BridgeCompiler[] = ['none', 'noCompiler']
    for (const bridge of absent) {
      const route = routeCompile(facts({ asked: 'bridge', bridge }))
      expect(route).toHaveProperty('refused', expect.stringContaining('runner "bridge"'))
    }
  })

  it('hands what the page cannot do to a ready bridge, saying why', () => {
    const blocks: PageBlock[] = ['noModule', 'notIsolated', 'noWaitAsync']
    for (const page of blocks)
      expect(routeCompile(facts({ page, bridge: 'ready' }))).toEqual({
        runner: 'bridge',
        reason: page,
      })
    expect(routeCompile(facts({ hlod: true, gpu: false, bridge: 'ready' }))).toEqual({
      runner: 'bridge',
      reason: 'noGpu',
    })
  })

  it('refuses what the page cannot do without a bridge, naming the reason and the way out', () => {
    const route = routeCompile(facts({ page: 'notIsolated' }))
    expect(route).toHaveProperty('refused', expect.stringContaining('cross-origin isolated'))
    expect(route).toHaveProperty('refused', expect.stringContaining('pnpm bridge'))
    const gpu = routeCompile(facts({ hlod: true, gpu: false, bridge: 'noCompiler' }))
    expect(gpu).toHaveProperty('refused', expect.stringContaining('WebGPU'))
  })

  it('never moves a job asked to run in the page', () => {
    const route = routeCompile(facts({ asked: 'page', page: 'noModule', bridge: 'ready' }))
    expect(route).toHaveProperty('refused', expect.stringContaining('in-page compiler'))
    expect(route).not.toHaveProperty('refused', expect.stringContaining('pnpm bridge'))
  })
})

describe('readsGpu', () => {
  // The caller asks the engine by it: a route that read `gpu` unasked would take `true` for an
  // answer, one that ignored it would have the engine asked for nothing.
  it('says exactly when the route reads gpu, over every combination of the other facts', () => {
    const askings: (Runner | null)[] = [null, 'page', 'bridge']
    const pages: (PageBlock | null)[] = [null, 'noModule', 'notIsolated', 'noWaitAsync']
    const bridges: BridgeCompiler[] = ['none', 'noCompiler', 'ready']
    const disagreements = askings.flatMap(asked =>
      pages.flatMap(page =>
        [false, true].flatMap(hlod =>
          bridges.flatMap(bridge => {
            const known = { asked, page, hlod, bridge }
            const reads =
              JSON.stringify(routeCompile({ ...known, gpu: true })) !==
              JSON.stringify(routeCompile({ ...known, gpu: false }))
            return reads === readsGpu(known) ? [] : [JSON.stringify({ ...known, reads })]
          }),
        ),
      ),
    )
    expect(disagreements).toEqual([])
  })
})
