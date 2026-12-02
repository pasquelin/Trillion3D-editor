import { describe, expect, it, vi } from 'vitest'
import { useProjectStore } from '@/stores/project'
import { projectOfModules } from '@/testing/project-fixtures'
import type { Engine } from './loadEngine'
import { createPreviewStage, groundFor, MODEL_LIGHT } from './previewStage'

// A preview's world, as far as the project's modules reach it: its streaming, its frames and its
// disposal are their own suites'.
vi.mock('./editStreaming', () => ({ createEditStreaming: () => ({}) }))
vi.mock('./frameReadout', () => ({
  watchFrames: () => () => {},
  followEngineStats: () => ({ stop: () => {}, rehome: () => {} }),
}))
vi.mock('@/runtime/worldGone', () => ({ disposeWorld: () => {} }))

describe('the grid under a model', () => {
  it.each([
    ['a chest', 1.9, 1, 3],
    ['a house', 30, 10, 30],
    ['a cup', 0.15, 0.1, 0.30000000000000004],
    ['nothing measured', 0, 1, 3],
  ])('fits %s', (_case, longest, step, half) => {
    expect(groundFor(longest)).toEqual({ axes: false, step, half })
  })

  it('stays a few lines each way, whatever the size', () => {
    for (const longest of [0.003, 0.9, 7, 99, 4200]) {
      const { half, step } = groundFor(longest)
      expect(half / step).toBeLessThanOrEqual(10)
      expect(half).toBeGreaterThanOrEqual(longest / 2)
    }
  })
})

describe('a preview’s world', () => {
  // The project's off holds before anything of the preview switches a module on.
  it('takes the project’s modules as it is made, before its scene is dressed, until it goes', () => {
    useProjectStore.setState({ project: projectOfModules({ sky: false }) })
    const said: string[] = []
    const lamp = () => ({ add: () => {}, position: { set: () => {} } })
    const world = {
      modules: {
        list: () => [{ name: 'sky' }, { name: 'physics' }],
        editor: {
          set: (name: string, value: unknown) => void said.push(`editor ${name} ${String(value)}`),
          clear: (name: string) => void said.push(`editor clear ${name}`),
        },
      },
      invalidate: () => {},
      loading: { fault: null },
      onLoading: () => () => {},
      scene: {
        set sky(value: unknown) {
          said.push(`scene sky ${String(value)}`)
        },
        background: null,
        add: () => {},
      },
    }
    // `as`: the engine as the stage asks it for a world, its colours and its lamps.
    const engine = {
      createWorld: () => world,
      math: { color: () => ({}) },
      object: { group: lamp },
      light: { directional: lamp, hemisphere: lamp },
    } as unknown as Engine

    // `as`: the canvas goes to the world made of it, which is faked.
    const stage = createPreviewStage(engine, {} as HTMLCanvasElement, MODEL_LIGHT)
    stage.dispose()
    useProjectStore.setState({ project: null })

    expect(said).toEqual(['editor sky false', 'scene sky false'])
  })

  // A material's preview is lit by a sky of its own: the editor's studio, never the project's.
  it('keeps the modules its studio needs, whatever the project says of them', () => {
    useProjectStore.setState({ project: projectOfModules({ sky: false, physics: false }) })
    const said: string[] = []
    const world = {
      modules: {
        list: () => [{ name: 'sky' }, { name: 'physics' }],
        editor: {
          set: (name: string, value: unknown) => void said.push(`editor ${name} ${String(value)}`),
          clear: (name: string) => void said.push(`editor clear ${name}`),
        },
      },
      invalidate: () => {},
      loading: { fault: null },
      onLoading: () => () => {},
      scene: { sky: null, background: null, add: () => {} },
    }
    const lamp = () => ({ add: () => {}, position: { set: () => {} } })
    // `as`: the engine as the stage asks it for a world, its colours and its lamps.
    const engine = {
      createWorld: () => world,
      math: { color: () => ({}) },
      object: { group: lamp },
      light: { directional: lamp, hemisphere: lamp },
    } as unknown as Engine

    // `as`: the canvas goes to the world made of it, which is faked.
    const canvas = {} as HTMLCanvasElement
    const stage = createPreviewStage(engine, canvas, { ...MODEL_LIGHT, keeps: ['sky'] })
    stage.dispose()
    useProjectStore.setState({ project: null })

    expect(said).toEqual(['editor physics false'])
  })
})
