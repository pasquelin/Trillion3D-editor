// @vitest-environment jsdom
import '@/testing/setup-fixtures'
import { beforeAll, describe, expect, it } from 'vitest'
import { registerActions } from '@/core/actions/registry'
import { LEVEL_ACTIONS } from '@/features/level/actions'
import { i18n } from '@/i18n/i18n'
import { createActor, emptyLevel } from '@/model/factory'
import { openLevel, useLevelStore } from '@/stores/level'
import { useProjectStore } from '@/stores/project'
import { memoryFileSystem } from '@/testing/memoryFs-fixtures'
import { act, fireEvent, render, screen } from '@/testing/library-fixtures'
import { CameraRailSections } from './CameraRailSection'

beforeAll(() => {
  registerActions(LEVEL_ACTIONS)
})

/** The rail's points as the scene holds them now. */
const pointsNow = () => {
  const rail = useLevelStore.getState().level?.actors.find(one => one.kind === 'cameraRail')
  return rail?.kind === 'cameraRail' ? rail.points : null
}

/** The rail's sections, drawn again as the scene changes, as Details draws them. */
function Shown() {
  const rail = useLevelStore(state => state.level?.actors.find(one => one.kind === 'cameraRail'))
  return rail?.kind === 'cameraRail' ? <CameraRailSections actor={rail} /> : null
}

/** The action a click asks for, run: it lands after the click returns. */
const settle = () => act(() => new Promise(resolve => setTimeout(resolve, 0)))

const button = (key: string, at = 0) => {
  const found = screen.getAllByRole('button', { name: i18n.t(key) })[at]
  if (!found) throw new Error(`no button ${key}`)
  return found
}

describe('a camera rail in Details', () => {
  it('adds a point past the last, as far on as its last step, and takes points away to two', async () => {
    useProjectStore.setState({ fs: memoryFileSystem() })
    openLevel('Scenes/Main.scene.json', {
      ...emptyLevel('Main'),
      actors: [createActor('cameraRail')],
    })
    render(<Shown />)
    fireEvent.click(button('details.cameraRail.addPoint'))
    await settle()
    expect(pointsNow()).toEqual([
      [0, 0, 0],
      [0, 0, -2],
      [0, 0, -4],
      [0, 0, -6],
    ])
    for (const at of [1, 1]) {
      fireEvent.click(button('details.cameraRail.removePoint', at))
      await settle()
    }
    // Two left: a rail keeps them, its buttons greyed.
    fireEvent.click(button('details.cameraRail.removePoint', 0))
    await settle()
    expect(button('details.cameraRail.removePoint', 0).getAttribute('aria-disabled')).toBe('true')
    expect(pointsNow()).toEqual([
      [0, 0, 0],
      [0, 0, -6],
    ])
  })
})
