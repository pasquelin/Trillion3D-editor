// @vitest-environment jsdom
import '@/testing/setup-fixtures'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { newMaterial } from '@/model/materialAsset'
import { fireEvent, render, screen } from '@/testing/library-fixtures'
import { useMaterialReadouts } from '../materialReadout'
import { graphViewOf, useMaterialViews } from '../materialView'
import { MaterialStatsActions, MaterialStatsPanel } from './MaterialStatsPanel'

const PATH = 'Materials/Faulty.mtlx'

vi.mock('@/features/shell/documents', async original => ({
  ...(await original<typeof import('@/features/shell/documents')>()),
  useFrontPath: () => PATH,
}))

/** A graph of one node, with a fault on it and another on the whole material. */
function publish() {
  useMaterialReadouts.setState({
    [PATH]: {
      file: {
        ...newMaterial(),
        graph: {
          nodes: [{ id: 'n1', kind: 'add', x: 0, y: 0, props: {}, inputs: {} }],
          outputs: {},
        },
      },
      problem: null,
      cost: null,
      faults: [
        { node: 'n1', output: null, message: 'A refused node' },
        { node: null, output: null, message: 'A refused material' },
      ],
    },
  })
}

const row = (text: string) => {
  const found = screen.getByText(text).closest('button')
  if (!found) throw new Error(`No row says ${text}`)
  return found
}

beforeEach(() => {
  useMaterialViews.setState({}, true)
  publish()
})

describe('the faults in Statistiques', () => {
  it('draws each with the Problems panel’s row, in the error’s tone', () => {
    const mounted = render(<MaterialStatsPanel />)
    expect(row('A refused node').getAttribute('data-sc')).toBe('field:material.statsFault')
    expect(row('A refused node').querySelector('.text-error')?.textContent).toBe('●')
    mounted.unmount()
  })

  it('picks the node a row is about, and offers nothing on a row about no node', () => {
    const mounted = render(<MaterialStatsPanel />)
    fireEvent.click(row('A refused node'))
    expect(graphViewOf(useMaterialViews.getState(), PATH).selected).toEqual(['n1'])
    expect(row('A refused material')).toHaveAttribute('aria-disabled', 'true')
    mounted.unmount()
  })
})

describe('the cost in the readings', () => {
  it('says the instructions and samplers the engine counts, once the graph compiles', () => {
    const readout = useMaterialReadouts.getState()[PATH]
    if (!readout) throw new Error('No readout')
    const stage = { instructions: 0, textureReads: 0, outputs: [] }
    useMaterialReadouts.setState({
      [PATH]: {
        ...readout,
        faults: [],
        cost: {
          pixel: { ...stage, instructions: 42 },
          vertex: { ...stage, instructions: 7 },
          samplers: { used: 1, max: 16 },
          textures: { used: 2, max: 64 },
        },
      },
    })
    render(<MaterialStatsActions />)
    expect(screen.getByText(/42 ops pixel, 7 ops sommet, 1\/16 échantillonneurs/)).toBeTruthy()
  })
})
