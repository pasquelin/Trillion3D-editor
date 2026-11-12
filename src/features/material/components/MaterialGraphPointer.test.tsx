// @vitest-environment jsdom
import '@/testing/setup-fixtures'
import { Profiler } from 'react'
import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import tableJson from '../../../../public/engine/material-graph.json'
import { onAction, registerActions } from '@/core/actions/registry'
import { useMaterialNodes } from '@/engine/materialNodes'
import { WHEEL_PER_DOUBLING } from '@/engines/canvas/viewport'
import { documentId, useFrontDocument } from '@/features/shell/documents'
import { frontVerb } from '@/features/shell/frontVerbs'
import { i18n } from '@/i18n/i18n'
import { shownGraph } from '@/model/materialDrawn'
import { FUNCTION_CALL, newMaterial, type MaterialFile } from '@/model/materialAsset'
import { connect, insertReroute } from '@/model/materialGraphEdits'
import { MaterialNodeTable } from '@/model/materialNodeTable'
import { useProjectStore } from '@/stores/project'
import { act, fireEvent, render, screen, waitFor } from '@/testing/library-fixtures'
import { memoryFileSystem } from '@/testing/memoryFs-fixtures'
import { MATERIAL_ACTIONS } from '../actions'
import { useGraphClipboard } from '../materialClipboard'
import { materialDocuments } from '../materialDocuments'
import { graphViewOf, patchGraphView, useMaterialViews } from '../materialView'
import { MaterialGraphCanvas } from './MaterialGraphCanvas'
import { wireInk } from './MaterialGraphNode'

vi.mock('@/engine/materialCheck', async () =>
  (await import('@/testing/materialCheck-fixtures')).materialCheckMock(),
)
// The node table a page fetches, read from the file here.
vi.mock('@/engine/materialNodes', async original => {
  const { MaterialNodeTable: Table } = await import('@/model/materialNodeTable')
  const json = await import('../../../../public/engine/material-graph.json')
  // `as`: `importOriginal` is typed `unknown` by vitest; this is the module the mock stands over.
  const actual = (await original()) as typeof import('@/engine/materialNodes')
  return { ...actual, loadMaterialNodes: async () => Table.parse(json.default) }
})

globalThis.ResizeObserver ??= class {
  observe() {}
  unobserve() {}
  disconnect() {}
}
// jsdom routes no pointer: a capture has nowhere to go, and the drags here never leave the ground.
Element.prototype.setPointerCapture ??= () => {}
// Nor does it lay anything out: the palette's lit row has nowhere to scroll to.
Element.prototype.scrollIntoView ??= () => {}

const table = MaterialNodeTable.parse(tableJson)
const path = 'Materials/Pointer.mtlx'

/** The graph drawn, its starter graph for a material that has none yet. */
function drawnGraph() {
  const held = materialDocuments.held(path).value
  if (held.type === 'instance') throw new Error(`${path} is an instance: it has no graph`)
  return shownGraph(held, table).graph
}
const drawnNodes = () => drawnGraph().nodes

const ran: string[] = []

beforeAll(() => {
  registerActions(MATERIAL_ACTIONS)
  onAction(event => ran.push(event.name))
})

beforeEach(() => {
  ran.length = 0
  useMaterialNodes.setState({ table })
  useProjectStore.setState({ fs: memoryFileSystem(), roles: {} })
  materialDocuments.useEntries.setState({ entries: {} })
  materialDocuments.hold(path, newMaterial())
  // Each test opens the graph afresh: its pan, zoom and picked nodes are the session's.
  useMaterialViews.setState({}, true)
})

/** The canvas alone: by default on the starter graph the document draws a new material as. */
const renderCanvas = (file: MaterialFile = newMaterial()) =>
  render(
    <MaterialGraphCanvas path={path} file={shownGraph(file, table)} table={table} faults={[]} />,
  )

/** The graph's ground: where a press that lands on no node goes. */
const ground = () => screen.getByRole('application', { name: i18n.t('material.graph') })
const paletteOpen = () => screen.queryByRole('dialog', { name: i18n.t('material.palette') })
const view = () => graphViewOf(useMaterialViews.getState(), path)
const openPalette = () => {
  fireEvent.pointerDown(ground(), { button: 2, buttons: 2, clientX: 300, clientY: 300 })
  fireEvent.pointerUp(ground(), { button: 2, clientX: 300, clientY: 300 })
  expect(paletteOpen()).not.toBeNull()
}
const paletteSearch = () =>
  screen.getByRole('searchbox', { name: i18n.t('material.paletteSearch') })

describe('a material graph, in a language written right to left', () => {
  it('stays laid out left to right: its nodes and wires are placed by numbers from the left', () => {
    renderCanvas()

    expect(ground().getAttribute('dir')).toBe('ltr')
  })
})

describe('the pointer on a material graph', () => {
  it('opens the palette on a right-click that stays put, and pans on one that travels', () => {
    const mounted = renderCanvas()
    const surface = ground()

    fireEvent.pointerDown(surface, { button: 2, buttons: 2, clientX: 300, clientY: 300 })
    fireEvent.pointerUp(surface, { button: 2, clientX: 302, clientY: 301 })
    expect(paletteOpen()).not.toBeNull()

    // A press elsewhere closes it, as it does today; this one travels, and pans instead.
    const before = view()
    fireEvent.pointerDown(surface, { button: 2, buttons: 2, clientX: 300, clientY: 300 })
    fireEvent.pointerMove(surface, { buttons: 2, clientX: 330, clientY: 310 })
    fireEvent.pointerUp(surface, { button: 2, clientX: 330, clientY: 310 })
    expect(paletteOpen()).toBeNull()
    expect({ x: view().x - before.x, y: view().y - before.y }).toEqual({ x: 30, y: 10 })
    // Not inside another `act`: `unmount` is one already, and nested its thenable leaves an
    // async scope unawaited, under which no later render commits.
    mounted.unmount()
  })

  it('selects the nodes a left drag on the ground touches, and a click there clears them', () => {
    const mounted = renderCanvas()
    const surface = ground()
    const { x, y } = view()
    // The starter graph's BaseColor at 40, 40 and Roughness at 40, 220; Metallic lower, at 320.
    fireEvent.pointerDown(surface, { button: 0, buttons: 1, clientX: x + 20, clientY: y + 20 })
    fireEvent.pointerMove(surface, { buttons: 1, clientX: x + 60, clientY: y + 260 })
    fireEvent.pointerUp(surface, { button: 0, clientX: x + 60, clientY: y + 260 })
    expect(view().selected).toEqual(['n1', 'n2'])

    fireEvent.pointerDown(surface, { button: 0, buttons: 1, clientX: x + 600, clientY: y + 600 })
    fireEvent.pointerUp(surface, { button: 0, clientX: x + 601, clientY: y + 600 })
    expect(view().selected).toEqual([])
    mounted.unmount()
  })

  it('starts a marquee on a wire as on the ground, but leaves ⌥/Alt on a wire to its cut', () => {
    const mounted = renderCanvas()
    const surface = ground()
    const wire = surface.querySelector('path')
    if (!wire) throw new Error('The starter graph has wires')
    const { x, y } = view()
    const drag = (altKey: boolean) => {
      fireEvent.pointerDown(wire, {
        button: 0,
        buttons: 1,
        altKey,
        clientX: x + 20,
        clientY: y + 20,
      })
      fireEvent.pointerMove(surface, { buttons: 1, altKey, clientX: x + 60, clientY: y + 60 })
      fireEvent.pointerUp(surface, { button: 0, altKey, clientX: x + 60, clientY: y + 60 })
    }

    drag(true)
    expect(view().selected).toEqual([])
    drag(false)
    expect(view().selected).toEqual(['n1'])
    mounted.unmount()
  })

  it('gives a marquee up when its release never came', () => {
    const mounted = renderCanvas()
    const surface = ground()
    const { x, y } = view()
    fireEvent.pointerDown(surface, { button: 0, buttons: 1, clientX: x + 20, clientY: y + 20 })
    fireEvent.pointerMove(surface, { buttons: 1, clientX: x + 60, clientY: y + 60 })
    // The button is no longer down at the next move: nothing is picked, and no rectangle hangs on.
    fireEvent.pointerMove(surface, { buttons: 0, clientX: x + 80, clientY: y + 80 })
    fireEvent.pointerUp(surface, { button: 0, clientX: x + 80, clientY: y + 80 })
    expect(view().selected).toEqual([])
    expect(surface.querySelector('[data-sc="section:scene.marquee"]')).toBeNull()
    mounted.unmount()
  })

  it('aligns the picked nodes’ tops on ⇧W, and does nothing with one node picked', async () => {
    const mounted = renderCanvas()
    const surface = ground()
    act(() => patchGraphView(path, { selected: ['n2'] }))
    fireEvent.keyDown(surface, { key: 'W', shiftKey: true })
    expect(ran).not.toContain('material.alignNodes')

    act(() => patchGraphView(path, { selected: ['n1', 'n2'] }))
    fireEvent.keyDown(surface, { key: 'W', shiftKey: true })
    await waitFor(() => expect(drawnNodes().find(node => node.id === 'n2')?.y).toBe(40))
    expect(ran).toContain('material.alignNodes')
    mounted.unmount()
  })

  it('holds a ⌥/Alt press on the surface, drawing nothing', () => {
    const renders = vi.fn()
    const mounted = render(
      <Profiler id="graph" onRender={renders}>
        <MaterialGraphCanvas
          path={path}
          file={shownGraph(newMaterial(), table)}
          table={table}
          faults={[]}
        />
      </Profiler>,
    )
    renders.mockClear()
    fireEvent.keyDown(window, { key: 'Alt', altKey: true })
    expect(ground().hasAttribute('data-cutting')).toBe(true)
    fireEvent.keyUp(window, { key: 'Alt', altKey: false })
    expect(ground().hasAttribute('data-cutting')).toBe(false)
    expect(renders).not.toHaveBeenCalled()
    mounted.unmount()
  })

  it('shows the scissors on a reroute’s two wired pins, as on any other pin', () => {
    const { file, id } = insertReroute(
      shownGraph(newMaterial(), table),
      table,
      { output: 'baseColor' },
      { x: 200, y: 40 },
    )
    const mounted = renderCanvas(file)
    const reroute = ground().querySelector(`[data-node="${id}"]`)
    expect(reroute?.querySelectorAll('button[data-cut-target]')).toHaveLength(2)
    mounted.unmount()
  })

  it('cuts by ⌥/Alt+click what the pin or the wire under it names, and nothing without the key', async () => {
    // Each cut is a fresh canvas on the starter graph: n1 wired into baseColor, and so on.
    const cut = async (of: (surface: HTMLElement) => Element | null | undefined) => {
      materialDocuments.useEntries.setState({ entries: {} })
      materialDocuments.hold(path, newMaterial())
      ran.length = 0
      const mounted = renderCanvas()
      const target = of(ground())
      if (!target) throw new Error('Nothing to click')
      fireEvent.click(target)
      expect(ran).toEqual([])
      fireEvent.pointerDown(target, { button: 0, buttons: 1, altKey: true })
      fireEvent.pointerUp(target, { button: 0, altKey: true })
      fireEvent.click(target, { altKey: true })
      await waitFor(() => expect(drawnGraph().outputs.baseColor).toBeUndefined())
      expect(ran).toEqual(['material.disconnect'])
      mounted.unmount()
    }
    // The material's own input, the output that feeds it, the wire between them.
    await cut(surface => surface.querySelector('[data-pin-output="baseColor"]'))
    await cut(surface => surface.querySelector('[data-node="n1"] button:not([data-pin-input])'))
    await cut(surface => surface.querySelector('path[data-cut-target*="baseColor"]'))
  })

  it('leaves a free pin alone under ⌥/Alt: there is nothing to cut', async () => {
    const mounted = renderCanvas()
    const free = ground().querySelector('[data-pin-output="emissive"]')
    if (!free) throw new Error('The material has an emissive input')
    fireEvent.click(free, { altKey: true })
    // An action runs on the next tick: given the time to be heard.
    await act(() => new Promise(resolve => setTimeout(resolve, 0)))
    expect(ran).toEqual([])
    mounted.unmount()
  })

  it('draws a function call’s wire white, as its dot, whatever its output is named', () => {
    const file: MaterialFile = {
      ...newMaterial(),
      graph: {
        nodes: [
          {
            id: 'call',
            kind: FUNCTION_CALL,
            x: 0,
            y: 0,
            props: {},
            inputs: {},
            function: 'Materials/Fn.mtlx',
            pins: { inputs: [], outputs: ['r'] },
          },
        ],
        outputs: { baseColor: { node: 'call', output: 0 } },
      },
    }
    const mounted = renderCanvas(file)
    expect(ground().querySelector('svg path')?.getAttribute('stroke')).toBe(wireInk(''))
    mounted.unmount()
  })

  it('keeps the palette open while Escape or Enter answers an input method, not the palette', () => {
    const mounted = renderCanvas()
    openPalette()
    fireEvent.keyDown(paletteSearch(), { key: 'Escape', isComposing: true })
    expect(paletteOpen()).not.toBeNull()
    fireEvent.keyDown(paletteSearch(), { key: 'Enter', isComposing: true })
    expect(paletteOpen()).not.toBeNull()
    expect(ran).toEqual([])
    fireEvent.keyDown(paletteSearch(), { key: 'Escape' })
    expect(paletteOpen()).toBeNull()
    mounted.unmount()
  })

  it('closes the palette on a press outside the canvas, and not on one inside it', () => {
    const mounted = renderCanvas()
    openPalette()
    fireEvent.pointerDown(paletteSearch())
    expect(paletteOpen()).not.toBeNull()
    fireEvent.pointerDown(document.body)
    expect(paletteOpen()).toBeNull()
    mounted.unmount()
  })

  it('pans on two fingers or a plain wheel, taking the swipe from the browser', () => {
    const mounted = renderCanvas()
    const before = view()
    // `dispatchEvent` answers false once a listener has refused the browser its reaction.
    expect(fireEvent.wheel(ground(), { deltaX: 30, deltaY: 10 })).toBe(false)
    expect(view()).toMatchObject({ x: before.x - 30, y: before.y - 10, zoom: before.zoom })
    mounted.unmount()
  })

  it.each([{ ctrlKey: true }, { metaKey: true }])(
    'zooms smoothly about the pointer on a pinch or %o + wheel',
    keys => {
      const mounted = renderCanvas()
      const before = view()
      const at = { clientX: 300, clientY: 200 }
      const pointed = { x: (300 - before.x) / before.zoom, y: (200 - before.y) / before.zoom }
      expect(fireEvent.wheel(ground(), { deltaY: -50, ...keys, ...at })).toBe(false)
      const after = view()
      expect(after.zoom).toBeCloseTo(before.zoom * Math.exp(50 / WHEEL_PER_DOUBLING))
      // The point under the pointer stays under it.
      expect(pointed.x * after.zoom + after.x).toBeCloseTo(300)
      expect(pointed.y * after.zoom + after.y).toBeCloseTo(200)
      mounted.unmount()
    },
  )

  it('leaves the graph where it is under a wheel over the palette, whose list it scrolls', () => {
    const mounted = renderCanvas()
    openPalette()
    const before = view()
    fireEvent.wheel(paletteSearch(), { deltaY: 40 })
    fireEvent.wheel(paletteSearch(), { deltaY: 40, ctrlKey: true })
    expect(view()).toEqual(before)
    mounted.unmount()
  })

  it('lays ⌘V under the pointer after a swipe moved the ground beneath it', async () => {
    useFrontDocument.setState({ id: documentId('material', path) })
    const [node] = drawnNodes()
    if (!node) throw new Error('The starter graph has nodes')
    act(() => useGraphClipboard.setState({ clip: { nodes: [node], comments: [] } }))
    const mounted = renderCanvas()
    fireEvent.pointerMove(ground(), { clientX: 300, clientY: 200 })
    fireEvent.wheel(ground(), { deltaX: 100, deltaY: 0, clientX: 300, clientY: 200 })
    const { x, y, zoom } = view()
    act(() => frontVerb('paste')?.())
    await waitFor(() => expect(drawnNodes()).toHaveLength(4))
    expect(drawnNodes().at(-1)).toMatchObject({
      x: Math.round((300 - x) / zoom),
      y: Math.round((200 - y) / zoom),
    })
    act(() => useGraphClipboard.setState({ clip: null }))
    mounted.unmount()
  })

  it('inks a whole value’s ring, fill and wire one grey, and leaves a channel’s its own', () => {
    const mounted = renderCanvas()
    const dot = (selector: string) => {
      const found = ground().querySelector<HTMLElement>(selector)
      if (!found) throw new Error(`No ${selector}`)
      return found.style
    }
    // n2's output, into the material's roughness: filled, its ring not laid over its fill.
    expect(dot('[data-pin-output="roughness"]').background).toBe(wireInk(''))
    expect(dot('[data-pin-output="roughness"]').borderColor).toBe('transparent')
    // Nothing wired into the emissive: a ring alone, in that grey.
    expect(dot('[data-pin-output="emissive"]').borderColor).toBe(wireInk(''))
    expect(dot('[data-pin-output="emissive"]').background).toBe('')
    // BaseColor's free R, G, B and A: each in its channel's own ink.
    expect(dot('[data-node="n1"] button[aria-label="G"]').borderColor).toBe(wireInk('g'))
    expect(dot('[data-node="n1"] button[aria-label="A"]').borderColor).toBe(wireInk('a'))
    mounted.unmount()

    // A linked channel is opaque: its ring stays in its ink, as it always was, to the pixel.
    const wired = connect(
      shownGraph(newMaterial(), table),
      table,
      { node: 'n1', output: 1 },
      { output: 'emissive' },
    )
    const again = renderCanvas(wired)
    expect(dot('[data-node="n1"] button[aria-label="R"]').background).toBe(wireInk('r'))
    expect(dot('[data-node="n1"] button[aria-label="R"]').borderColor).toBe(wireInk('r'))
    again.unmount()
  })
})
