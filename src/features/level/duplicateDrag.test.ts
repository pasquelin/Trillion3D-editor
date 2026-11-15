// @vitest-environment jsdom
import { afterEach, describe, expect, it } from 'vitest'
import { createActor, emptyLevel, meshActor } from '@/model/factory'
import type { Actor } from '@/model/level'
import { useLogStore } from '@/stores/editor'
import { closeLevel, openLevel, useLevelStore } from '@/stores/level'
import { useProjectStore } from '@/stores/project'
import { projectOfModules } from '@/testing/project-fixtures'
import { duplicateDragged } from './duplicateDrag'

/**
 * Alt+drag's copies make what `level.duplicate` makes, and nothing it refuses: an effect while the
 * particles are off, a joint, or a box carrying one, while the physics is.
 */

const actorsNow = () => useLevelStore.getState().level?.actors.length ?? 0

function scene(...actors: Actor[]): void {
  openLevel('Scenes/Main.scene.json', { ...emptyLevel('Main'), actors })
}

afterEach(() => {
  closeLevel()
  useProjectStore.setState({ project: null })
  useLogStore.setState({ entries: [], unread: [], failures: 0 })
})

describe('an Alt+drag copy', () => {
  it('makes none of an actor of a module switched off, and says why', () => {
    const effect = createActor('particleEffect')
    const box = meshActor('box', 'Box')
    const joint = { ...createActor('constraint'), parentId: box.id }
    scene(effect, box, joint)
    useProjectStore.setState({ project: projectOfModules({ particles: false, physics: false }) })

    duplicateDragged([effect.id], 'move:test:1')
    // A joint under the box goes with it: the copy would hold one.
    duplicateDragged([box.id], 'move:test:2')

    expect(actorsNow()).toBe(3)
    expect(useLogStore.getState().entries).toHaveLength(2)
  })

  it('makes the copy of what the project leaves on', () => {
    const box = meshActor('box', 'Box')
    scene(box, createActor('particleEffect'))
    useProjectStore.setState({ project: projectOfModules({ particles: false }) })

    duplicateDragged([box.id], 'move:test:3')

    expect(actorsNow()).toBe(3)
    expect(useLogStore.getState().entries).toEqual([])
  })
})
