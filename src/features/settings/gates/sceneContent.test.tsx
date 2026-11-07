// @vitest-environment jsdom
import '@/testing/setup-fixtures'
import { act, renderHook } from '@/testing/library-fixtures'
import { describe, expect, it } from 'vitest'
import { lightActor, meshActor, emptyLevel } from '@/model/factory'
import type { Actor } from '@/model/level'
import { openLevel, useLevelStore } from '@/stores/level'
import { NO_CONTENT, sceneContentOf, useGateScene } from './sceneContent'

const lamp = (more: Partial<Actor> = {}): Actor =>
  ({ ...lightActor('point', 'Lamp'), id: 'lamp', ...more }) as Actor // a light with fields of its own

describe('what the scene holds, for the gates', () => {
  it('holds nothing in an empty scene or with no level', () => {
    expect(sceneContentOf(undefined)).toEqual(NO_CONTENT)
    expect(sceneContentOf([meshActor('box', 'Crate'), lamp()])).toEqual(NO_CONTENT)
  })

  it('finds a light wearing a light function, whether modelled or set by field', () => {
    expect(
      sceneContentOf([lamp({ lightFunction: 'Images/Window.png' } as Partial<Actor>)]),
    ).toMatchObject({
      lightFunction: true,
    })
    expect(sceneContentOf([lamp({ engine: { light: { lightFunction: 'x' } } })])).toMatchObject({
      lightFunction: true,
    })
  })

  it('finds a light that names a draw distance, and none that names 0', () => {
    expect(sceneContentOf([lamp({ engine: { light: { maxDrawDistance: 30 } } })])).toMatchObject({
      lightDrawDistance: true,
    })
    expect(sceneContentOf([lamp({ engine: { light: { maxDrawDistance: 0 } } })])).toMatchObject({
      lightDrawDistance: false,
    })
  })

  it('finds first-person objects, and those that stand for the body', () => {
    const crate = { ...meshActor('box', 'Arm'), engine: { object: { firstPerson: true } } }
    expect(sceneContentOf([crate])).toMatchObject({
      firstPersonObject: true,
      firstPersonBody: false,
    })
    const body = {
      ...meshActor('box', 'Body'),
      engine: { object: { firstPersonWorldSpaceRepresentation: true } },
    }
    expect(sceneContentOf([body])).toMatchObject({ firstPersonBody: true })
  })
})

describe('the gates’ view of the scene’s actors', () => {
  it('keeps the same answers while an actor that matters to none of them moves', () => {
    const crate = { ...meshActor('box', 'Crate'), id: 'crate' }
    const sun = { ...lightActor('directional', 'Sun'), id: 'sun' }
    openLevel('Scenes/Main.scene.json', { ...emptyLevel('Main'), actors: [crate, sun] })
    const { result } = renderHook(() => useGateScene())
    const first = result.current
    act(() =>
      useLevelStore.setState(state => ({
        level: state.level && {
          ...state.level,
          actors: state.level.actors.map(one =>
            one.id === 'crate'
              ? { ...one, transform: { ...one.transform, position: [1, 2, 3] } }
              : one,
          ),
        },
      })),
    )
    expect(result.current.content).toBe(first.content)
    expect(result.current.lamps).toBe(first.lamps)
  })
})
