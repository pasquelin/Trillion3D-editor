import { beforeAll, beforeEach, describe, expect, it } from 'vitest'
import { registerActions, runAction } from '@/core/actions/registry'
import { drawsNode, NOTHING_ISOLATED } from '@/engines/scene/isolation'
import { emptyLevel, meshActor } from '@/model/factory'
import type { Actor } from '@/model/level'
import { useEditorStore } from '@/stores/editor'
import { openLevel, selectActors, useLevelStore } from '@/stores/level'
import { useProjectStore } from '@/stores/project'
import { memoryFileSystem } from '@/testing/memoryFs-fixtures'
import { DEFAULT_SHOW_FLAGS } from './showFlags'
import { VIEW_ACTIONS } from './viewActions'

const box = (id: string): Actor => ({ ...meshActor('box', id), id })
const isolation = () => useEditorStore.getState().isolation

beforeAll(() => registerActions(VIEW_ACTIONS))

beforeEach(() => {
  useProjectStore.setState({ fs: memoryFileSystem() })
  useEditorStore.setState({ isolation: NOTHING_ISOLATED, showFlags: DEFAULT_SHOW_FLAGS })
  openLevel('Scenes/Main.scene.json', { ...emptyLevel('Main'), actors: [box('a'), box('b')] })
})

describe('hiding from the view', () => {
  it('hides the selection from the view and leaves the level untouched', async () => {
    const before = useLevelStore.getState().level
    selectActors(['a'])
    await runAction('viewport.hide')

    expect(drawsNode(isolation(), 'a', true)).toBe(false)
    expect(useLevelStore.getState().level).toBe(before)
    expect(useLevelStore.getState().history.past).toHaveLength(0)
  })

  it('toggles an isolation in and back out, as the key does', async () => {
    selectActors(['b'])
    await runAction('viewport.isolate')
    expect(drawsNode(isolation(), 'a', true)).toBe(false)

    await runAction('viewport.isolate')
    expect(isolation()).toBe(NOTHING_ISOLATED)
  })

  it('shows all again, but never what the level itself hides', async () => {
    await runAction('viewport.hide', { ids: ['a', 'b'] })
    await runAction('viewport.showAll')

    expect(drawsNode(isolation(), 'a', true)).toBe(true)
    expect(drawsNode(isolation(), 'a', false)).toBe(false)
  })

  it('refuses to hide nothing', async () => {
    expect((await runAction('viewport.hide')).ok).toBe(false)
  })
})

describe('the show flags', () => {
  it('changes only the flags named', async () => {
    const result = await runAction('viewport.setShowFlags', { bounds: true })

    expect(result).toEqual({ ok: true, data: { ...DEFAULT_SHOW_FLAGS, bounds: true } })
  })
})

describe('the projection', () => {
  it('toggles between perspective and orthographic, as O does, and leaves the level alone', async () => {
    useEditorStore.setState({ projection: 'perspective' })
    const before = useLevelStore.getState().level

    expect(await runAction('viewport.setProjection')).toEqual({
      ok: true,
      data: { projection: 'orthographic' },
    })
    await runAction('viewport.setProjection')
    expect(useEditorStore.getState().projection).toBe('perspective')
    expect(useLevelStore.getState().level).toBe(before)
  })

  it('takes the projection named whatever it was', async () => {
    useEditorStore.setState({ projection: 'orthographic' })
    await runAction('viewport.setProjection', { projection: 'orthographic' })

    expect(useEditorStore.getState().projection).toBe('orthographic')
  })
})
