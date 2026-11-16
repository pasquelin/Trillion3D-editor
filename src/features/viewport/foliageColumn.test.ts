import { describe, expect, it } from 'vitest'
import { shownTools } from '@/components/Toolbar/tools'
import type { EditorMode } from '@/stores/editor'
import { armedTool, deriveViewportTools, type ViewportToolFacts } from './viewportToolFacts'
import type { FoliageFacts } from './foliageTools'

const facts = (foliage: FoliageFacts): ViewportToolFacts => ({
  bindings: {},
  label: signature => signature ?? '',
  nothingSelected: true,
  picked: false,
  bandPicked: false,
  inSequence: false,
  editor: { gizmoSpace: 'world', snapping: false, displayMode: 'shaded', quad: false, flat: false },
  isolated: false,
  mode: 'foliage',
  placedIn: 'scene',
  modules: undefined,
  landscape: { terrains: 0, scatters: 0, freeEdit: false, otherMask: false },
  foliage,
})

const column = (foliage: FoliageFacts) => shownTools(deriveViewportTools(facts(foliage)))

describe('the tool column in Foliage mode', () => {
  // `foliageOps.ts`: a locked or hidden type takes no stroke, and one with no model draws nothing.
  it('greys the painting tools with only checked types that cannot be painted', () => {
    const tools = column({ types: 1, active: 1, usable: 0, terrains: 1, selected: 0 })
    for (const id of ['paint', 'single', 'fill', 'erase', 'reapply']) {
      const tool = tools.find(one => one.id === id)
      expect(tool?.disabled).toBe(true)
      expect(tool?.descriptionKey).toBe('foliage.needsUsable')
    }
    expect(tools.find(one => one.id === 'lasso')?.disabled).toBeFalsy()
  })

  it('lays the foliage tools in their order, the selection’s verbs left out with nothing selected', () => {
    expect(column({ types: 1, active: 1, terrains: 1, selected: 0 }).map(tool => tool.id)).toEqual([
      'select',
      'navigate',
      'lasso',
      'foliageAll',
      'foliageInvalid',
      'paint',
      'reapply',
      'single',
      'fill',
      'erase',
      'display',
      'quad',
    ])
    const selected = column({ types: 1, active: 1, terrains: 1, selected: 3 }).map(tool => tool.id)
    expect(selected).toEqual(
      expect.arrayContaining(['foliageNone', 'foliageRemove', 'foliageSnap']),
    )
  })

  it('greys the painting tools while the palette is empty, saying why', () => {
    const paint = column({ types: 0, active: 0, terrains: 1, selected: 0 }).find(
      tool => tool.id === 'paint',
    )
    expect(paint?.disabled).toBe(true)
    expect(paint?.descriptionKey).toBe('foliage.needsTypes')
    const fill = column({ types: 1, active: 1, terrains: 0, selected: 0 }).find(
      tool => tool.id === 'fill',
    )
    expect(fill?.descriptionKey).toBe('foliage.needsTerrain')
    // A box or a plane is enough for Fill: the paint bucket fills an actor.
    const onActor = column({ types: 1, active: 1, terrains: 0, selected: 0, surfaces: 1 }).find(
      tool => tool.id === 'fill',
    )
    expect(onActor?.disabled).toBeFalsy()
  })

  it('lights the armed foliage tool, Select when none is', () => {
    const mode: EditorMode = 'foliage'
    const at = { navigating: false, gizmoMode: 'translate', mode, lit: null }
    expect(armedTool({ ...at, foliage: 'erase' })).toBe('erase')
    expect(armedTool({ ...at, foliage: null })).toBe('select')
  })

  // The mode holds the terrain's grass alone then, worked from its panel: Select picks instances.
  it('only moves the view while the project switches the foliage off', () => {
    const full = { types: 1, active: 1, terrains: 1, selected: 3 }
    const off = shownTools(deriveViewportTools({ ...facts(full), modules: { foliage: false } }))

    expect(off.map(tool => tool.id)).toEqual(['navigate', 'display', 'quad'])
    expect(column(full).map(tool => tool.id)).toContain('paint')
  })
})
