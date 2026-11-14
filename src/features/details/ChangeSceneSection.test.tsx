// @vitest-environment jsdom
import '@/testing/setup-fixtures'
import { act, fireEvent, render, screen } from '@/testing/library-fixtures'
import { beforeAll, beforeEach, describe, expect, it } from 'vitest'
import { registerActions, runAction } from '@/core/actions/registry'
import { LEVEL_ACTIONS } from '@/features/level/actions'
import { createActor, emptyLevel } from '@/model/factory'
import type { ActorOf } from '@/model/level'
import { openLevel, undoLevel, useLevelStore } from '@/stores/level'
import { useProjectStore } from '@/stores/project'
import { memoryFileSystem } from '@/testing/memoryFs-fixtures'
import { ChangeSceneSection } from './ChangeSceneSection'

const MAIN = 'Scenes/Main.scene.json'
const HOUSE = 'Scenes/House.scene.json'

const settle = () => act(() => new Promise(resolve => setTimeout(resolve, 60)))

const door = (): ActorOf<'trigger'> | undefined => {
  const found = useLevelStore.getState().level?.actors.find(actor => actor.id === 'door')
  return found?.kind === 'trigger' ? found : undefined
}

/** The section as Details draws it: on the trigger as the store holds it now. */
function Door() {
  const actor = useLevelStore(state => state.level?.actors.find(one => one.id === 'door'))
  return actor?.kind === 'trigger' ? <ChangeSceneSection actor={actor} /> : null
}

const select = (id: string) =>
  document.querySelector<HTMLSelectElement>(`[data-sc="field:trigger.changeScene.${id}"]`)

/** The scene row: the asset field whose list holds the project's scenes, named by their stem. */
const sceneSlot = () => {
  const found = document.querySelector('[data-sc="field:trigger.changeScene.scene"]')
  if (!(found instanceof HTMLButtonElement)) throw new Error('no scene row')
  return found
}

function pickScene(name: string) {
  fireEvent.click(sceneSlot())
  fireEvent.click(screen.getByRole('menuitemradio', { name }))
}

beforeAll(() => registerActions(LEVEL_ACTIONS))

beforeEach(async () => {
  const house = {
    ...emptyLevel('House'),
    actors: [
      { ...createActor('playerStart'), label: 'Porte' },
      { ...createActor('playerStart'), label: 'Jardin' },
    ],
  }
  useProjectStore.setState({
    fs: memoryFileSystem({ [MAIN]: '{}', [HOUSE]: JSON.stringify(house) }),
  })
  const trigger = { ...createActor('trigger'), id: 'door' }
  openLevel(MAIN, { ...emptyLevel('Main'), actors: [trigger] })
  render(<Door />)
  await settle()
})

describe('a trigger taking the player to another scene', () => {
  it('goes nowhere at first, and asks for no arrival point', () => {
    expect(sceneSlot()).toHaveTextContent('Aucune')
    expect(select('start')).toBeNull()
  })

  it('takes the scene chosen, then offers that scene’s Player Starts by their label', async () => {
    pickScene('House')
    await settle()
    expect(door()?.changeScene).toEqual({ scene: HOUSE })
    const starts = [...(select('start')?.options ?? [])].map(option => option.value)
    expect(starts).toEqual(['', 'Porte', 'Jardin'])

    const start = select('start')
    if (start) fireEvent.change(start, { target: { value: 'Porte' } })
    await settle()
    expect(door()?.changeScene).toEqual({ scene: HOUSE, start: 'Porte' })
  })

  // The label was merged into what the actor held: never taken off, it outlived its scene.
  it('takes the label off for « the start it names », and for another scene', async () => {
    pickScene('House')
    await settle()
    const choose = (value: string) => {
      const start = select('start')
      if (start) fireEvent.change(start, { target: { value } })
    }
    choose('Porte')
    await settle()
    choose('')
    await settle()
    expect(door()?.changeScene).toEqual({ scene: HOUSE })
    choose('Jardin')
    await settle()
    pickScene('Main')
    await settle()
    expect(door()?.changeScene).toEqual({ scene: MAIN })
  })

  it('shows an arrival point that scene does not name, as missing, rather than a blank', async () => {
    await act(async () => {
      await runAction(
        'level.updateActor',
        { id: 'door', patch: { changeScene: { scene: HOUSE, start: 'Cave' } } },
        'ui',
      )
    })
    await settle()
    const start = select('start')
    expect(start?.value).toBe('Cave')
    expect(start?.selectedOptions[0]?.textContent).toBe('Cave (introuvable)')
    expect(start?.selectedOptions[0]?.disabled).toBe(true)
  })

  it('is one undo step per choice, and forgets the trip with « none »', async () => {
    pickScene('House')
    await settle()
    pickScene('Aucune')
    await settle()
    expect(door()?.changeScene).toBeUndefined()
    act(() => undoLevel())
    expect(door()?.changeScene).toEqual({ scene: HOUSE })
  })
})
