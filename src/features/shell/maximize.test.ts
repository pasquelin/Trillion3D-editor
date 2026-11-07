import { shownIn } from '@pasquelin/panels'
import { beforeEach, describe, expect, it } from 'vitest'
import { useEditorStore } from '@/stores/editor'
import { isMaximized, setMaximized } from './maximize'
import { DEFAULT_OPEN, followModes, panelsOffered, panelStateOf, panelsStore } from './panels'

const rightShows = () => shownIn(panelsStore.getState(), 'right')

beforeEach(() => {
  setMaximized(false)
  useEditorStore.setState({ mode: 'select' })
  panelsStore.getState().reset()
  const specs = panelsOffered('select', panelStateOf())
  panelsStore.getState().declare(specs.map(({ id, zone, slot }) => ({ id, zone, slot, title: id })))
  panelsStore.getState().settle(DEFAULT_OPEN)
})

describe('maximising the viewport', () => {
  it('puts every zone away, and gives the panels back as they were', () => {
    expect(rightShows().primary).toBe('outliner')

    setMaximized(true)
    expect(isMaximized()).toBe(true)
    expect(rightShows().primary ?? null).toBeNull()
    expect(shownIn(panelsStore.getState(), 'left').primary ?? null).toBeNull()

    setMaximized(false)
    expect(isMaximized()).toBe(false)
    expect(rightShows()).toEqual({ primary: 'outliner', secondary: 'details' })
  })

  it('leaves the editor in its mode while the mode’s panel is put away', () => {
    const stop = followModes()
    useEditorStore.setState({ mode: 'landscape' })
    const specs = panelsOffered('landscape', panelStateOf())
    panelsStore
      .getState()
      .declare(specs.map(({ id, zone, slot }) => ({ id, zone, slot, title: id })))

    setMaximized(true)
    expect(useEditorStore.getState().mode).toBe('landscape')
    stop()
  })
})
