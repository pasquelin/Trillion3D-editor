// @vitest-environment jsdom
import '@/testing/setup-fixtures'
import { afterEach, describe, expect, it } from 'vitest'
import { useProjectStore } from '@/stores/project'
import { act, render } from '@/testing/library-fixtures'
import { projectOfModules } from '@/testing/project-fixtures'
import { EngineReadout } from './EngineReadout'

const readout = () => document.querySelector('[data-sc="header.readout"]')

afterEach(() => useProjectStore.setState({ project: null }))

describe('the header’s readout of the engine', () => {
  // Its click opens the stats module's panel: with the module off, the figures alone, no switch.
  it('is no switch while the project switches the stats off, and one again with them', () => {
    useProjectStore.setState({ project: projectOfModules({ stats: false }) })
    render(<EngineReadout />)

    expect(readout()?.tagName).toBe('SPAN')
    expect(readout()?.getAttribute('data-tooltip-content')).toMatch(/Édition › Modules/)

    act(() => useProjectStore.setState({ project: projectOfModules({}) }))
    expect(readout()?.tagName).toBe('BUTTON')
  })
})
