import { beforeAll, beforeEach, describe, expect, it } from 'vitest'
import { actionNamed, registerActions, runAction } from '@/core/actions/registry'
import { addActors } from '@/model/edits'
import { createActor, emptyLevel, meshActor } from '@/model/factory'
import { openLevel, selectActors, useLevelStore } from '@/stores/level'
import { useProjectStore } from '@/stores/project'
import { memoryFileSystem } from '@/testing/memoryFs-fixtures'
import { browsedFolder, useContentStore } from './contentStore'
import { REFERENCE_ACTIONS } from './referenceActions'

const HERO = 'Models/Hero/native/full/manifest.json'
const SCENE = 'Scenes/Main.scene.json'
const hero = { ...createActor('model', { name: 'Hero' }), source: HERO }
const crate = meshActor('box', 'Crate')
const lamp = createActor('light', { name: 'Lamp' })

beforeAll(() => {
  if (!actionNamed('files.info')) registerActions(REFERENCE_ACTIONS)
})

beforeEach(() => {
  useProjectStore.setState({
    fs: memoryFileSystem({
      [SCENE]: JSON.stringify(emptyLevel('Main')),
      [HERO]: '{}',
      'Images/brick.png': new Uint8Array(8),
      'Images/rock.png': new Uint8Array(8),
    }),
  })
  const brick = { ...crate, material: { ...crate.material, map: 'Images/brick.png' } }
  openLevel(SCENE, addActors(emptyLevel('Main'), [hero, brick, lamp]))
})

describe('who uses what, by action', () => {
  /** The open scene as edited: its file on disk still holds no actor at all. */
  it('says which documents use a file, the open scene with its unsaved edits', async () => {
    const answer = await runAction('files.info', { path: 'Images/brick.png' })

    expect(answer).toMatchObject({ ok: true, data: { usedBy: [{ path: SCENE, type: 'level' }] } })
  })

  it("shows the selected actors' files in the Content Browser, selected (Ctrl+B)", async () => {
    selectActors([hero.id, crate.id])

    const answer = await runAction('content.findActorAssets', {})

    expect(answer).toMatchObject({
      ok: true,
      data: { assets: ['Models/Hero', 'Images/brick.png'] },
    })
    expect(browsedFolder(useContentStore.getState())).toBe('Models')
    expect(useContentStore.getState().selection).toEqual(['Models/Hero'])
  })

  it('refuses with no actor selected, and for actors made of no file', async () => {
    selectActors([])
    expect((await runAction('content.findActorAssets', {})).ok).toBe(false)

    const lampOnly = await runAction('content.findActorAssets', { ids: [lamp.id] })
    expect(lampOnly.ok).toBe(false)
  })

  it('selects the actors that use an asset, a model by its folder', async () => {
    const answer = await runAction('level.selectUsing', { path: 'Models/Hero' })

    expect(answer.ok).toBe(true)
    expect(useLevelStore.getState().selection).toEqual([hero.id])
  })

  it('refuses when no actor uses the asset, and leaves the selection alone', async () => {
    selectActors([lamp.id])

    const answer = await runAction('level.selectUsing', { path: 'Images/rock.png' })

    expect(answer.ok).toBe(false)
    expect(useLevelStore.getState().selection).toEqual([lamp.id])
  })
})
