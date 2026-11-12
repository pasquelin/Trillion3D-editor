import '@/testing/engine-fixtures'
import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { z } from 'zod'
import { SECOND } from '@shared/domain/time'
import { defineAction, registerActions, runAction, actionNamed } from '@/core/actions/registry'
import { ENGINE_ACTIONS } from '@/features/engine/actions'
import { SEQUENCE_ACTIONS } from '@/features/sequencer/actions'
import { sequenceDocuments } from '@/features/sequencer/sequenceDocuments'
import { emptyLevel, meshActor } from '@/model/factory'
import type { Actor } from '@/model/level'
import { emptySequence } from '@/model/sequence'
import { ensureTrack, setKeys } from '@/model/sequenceEdits'
import { openLevel, useLevelStore } from '@/stores/level'
import { useProjectStore } from '@/stores/project'
import { memoryFileSystem } from '@/testing/memoryFs-fixtures'
import schema from '../../../public/engine/schema.json'
import { stepFacts } from './historyLabels'
import { nameAllSteps } from './historySources'

/** The Undo History names a step after the action that began it, not one that ran meanwhile. */

const crate: Actor = { ...meshActor('box', 'Crate'), id: 'crate' }
const PATH = 'Video/Intro.otio'
const settled = () => new Promise(resolve => setTimeout(resolve, 0))

let release = () => {}

describe('the action a step is named after, across an await', () => {
  beforeAll(() => {
    if (!actionNamed('engine.setActorFields')) registerActions(ENGINE_ACTIONS)
    if (!actionNamed('levelSequence.editKeys')) registerActions(SEQUENCE_ACTIONS)
    registerActions([
      defineAction({
        name: 'test.slowEdit',
        title: 'actions.level.updateActor',
        description: 'An editing action that stays in flight until released.',
        input: z.object({}),
        risk: 'edit',
        run: () => new Promise<void>(resolve => (release = resolve)),
      }),
    ])
    vi.stubGlobal('fetch', async () => new Response(JSON.stringify(schema)))
    nameAllSteps()
  })

  beforeEach(() => {
    useProjectStore.setState({ fs: memoryFileSystem() })
    openLevel('Scenes/Main.scene.json', { ...emptyLevel('Main'), actors: [crate] })
  })

  it('names a level edit after the action that read first (engine.setActorFields)', async () => {
    const first = runAction('engine.setActorFields', {
      id: 'crate',
      target: 'physics',
      values: { damping: { linear: 0.5 } },
    })
    const other = runAction('test.slowEdit', {})
    await settled()
    release()
    await Promise.all([first, other])
    const top = useLevelStore.getState().history.past.at(-1)
    expect(top && stepFacts(top, {}).action).toBe('engine.setActorFields')
  })

  it('names a file document edit after the action that read first (levelSequence.editKeys)', async () => {
    const made = ensureTrack(emptySequence('custom', null), crate, 'lightIntensity', () => 'id1')
    sequenceDocuments.hold(PATH, setKeys(made.sequence, made.trackId, SECOND, [5]))
    const first = runAction('levelSequence.editKeys', {
      path: PATH,
      keys: [{ trackId: made.trackId, time: 1 }],
      value: 6,
    })
    const other = runAction('test.slowEdit', {})
    await settled()
    release()
    await Promise.all([first, other])
    const top = sequenceDocuments.held(PATH).history.past.at(-1)
    expect(top && stepFacts(top, {}).action).toBe('levelSequence.editKeys')
  })
})
