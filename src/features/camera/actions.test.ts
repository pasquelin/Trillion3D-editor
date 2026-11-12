// @vitest-environment jsdom
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { registerActions, runAction } from '@/core/actions/registry'
import { inEditGesture, newEditGesture } from '@/core/gesture'
import { addActors, replaceActor } from '@/model/edits'
import { createActor, emptyLevel } from '@/model/factory'
import type { ActorOf } from '@/model/level'
import { editLevel, openLevel, undoLevel, useLevelStore } from '@/stores/level'
import { useProjectStore } from '@/stores/project'
import { memoryFileSystem } from '@/testing/memoryFs-fixtures'
import schemaText from '../../../public/engine/schema.json?raw'
import { CAMERA_ACTIONS } from './actions'

let id = ''
let other = ''

const run = async (input: unknown) => {
  const result = await runAction('camera.setPostProcess', input)
  if (!result.ok) throw new Error(result.error)
  return result.data
}

const camera = (which = id): ActorOf<'camera'> => {
  const actor = useLevelStore.getState().level?.actors.find(one => one.id === which)
  if (actor?.kind !== 'camera') throw new Error('the camera actor is in the level')
  return actor
}

beforeAll(() => registerActions(CAMERA_ACTIONS))

beforeEach(() => {
  useProjectStore.setState({ fs: memoryFileSystem() })
  const shot = createActor('camera', { name: 'Shot' })
  const wide = createActor('camera', { name: 'Wide' })
  const lamp = createActor('light', { name: 'Lamp' })
  id = shot.id
  other = wide.id
  openLevel('Scenes/Main.scene.json', addActors(emptyLevel('Main'), [shot, wide, lamp]))
  // The engine's schema, as the editor fetches it.
  vi.stubGlobal(
    'fetch',
    vi.fn(async () => new Response(schemaText)),
  )
})

afterEach(() => vi.unstubAllGlobals())

describe("a camera's own post-process", () => {
  it('takes the fields the engine lets a camera set, and a field null back to the world', async () => {
    expect(await run({ id, values: { vignette: 0.8, exposureBias: 1.5 }, weight: 0.5 })).toEqual({
      postProcess: { vignette: 0.8, exposureBias: 1.5 },
      weight: 0.5,
    })
    await run({ id, values: { exposureBias: null }, weight: null })
    expect(camera()).toMatchObject({ postProcess: { vignette: 0.8 } })
    expect(camera().postProcessWeight).toBeUndefined()
    await run({ id, values: { vignette: null } })
    expect(camera().postProcess).toBeUndefined()
  })

  it('refuses a field a camera cannot set, a value past its bound, and an actor that is no camera', async () => {
    await expect(run({ id, values: { bloomIntensity: 1 } })).rejects.toThrow(/camera post-process/)
    await expect(run({ id, values: { vignette: -1 } })).rejects.toThrow(/vignette/)
    const lamp = useLevelStore.getState().level?.actors.find(one => one.kind === 'light')
    await expect(run({ id: lamp?.id, values: { vignette: 0.5 } })).rejects.toThrow(/not a camera/)
  })

  it('sets several cameras in one undo step', async () => {
    await run({ ids: [id, other], values: { filmGrainIntensity: 0.3 } })
    expect(camera(other).postProcess).toEqual({ filmGrainIntensity: 0.3 })
    undoLevel()
    expect(camera().postProcess).toBeUndefined()
    expect(camera(other).postProcess).toBeUndefined()
  })

  it('keeps an edit landing while the schema is read, each gesture its own undo step', async () => {
    await run({ id, values: { vignette: 0.2 } })
    await inEditGesture(newEditGesture(), () => run({ id, values: { vignette: 0.5 } }))
    const pending = inEditGesture(newEditGesture(), () => run({ id, values: { vignette: 0.8 } }))
    editLevel('rename', level => replaceActor(level, { ...camera(), name: 'Renamed' }))
    await pending
    expect(camera()).toMatchObject({ name: 'Renamed', postProcess: { vignette: 0.8 } })
    undoLevel()
    expect(camera()).toMatchObject({ name: 'Renamed', postProcess: { vignette: 0.5 } })
  })
})
