// @vitest-environment jsdom
import '@/testing/setup-fixtures'
import { act, fireEvent, render, screen } from '@/testing/library-fixtures'
import { beforeAll, beforeEach, describe, expect, it } from 'vitest'
import { registerActions, runAction } from '@/core/actions/registry'
import { LEVEL_ACTIONS } from '@/features/level/actions'
import { i18n } from '@/i18n/i18n'
import { sequenceDocuments } from '@/features/sequenceEditor/sequenceDocuments'
import { createActor, emptyLevel } from '@/model/factory'
import type { ActorOf } from '@/model/level'
import { emptySequence } from '@/model/sequence'
import { bindActors, markPlayer } from '@/model/sequenceEdits'
import { openLevel, useLevelStore } from '@/stores/level'
import { useProjectStore } from '@/stores/project'
import { memoryFileSystem } from '@/testing/memoryFs-fixtures'
import { SequencePlayerSections } from './SequencePlayerSection'

const MAIN = 'Scenes/Main.scene.json'
const INTRO = 'Sequences/Intro.seq.json'

const settle = () => act(() => new Promise(resolve => setTimeout(resolve, 60)))

const crate = { ...createActor('mesh', { name: 'Crate' }), id: 'crate' }
const barrel = { ...createActor('mesh', { name: 'Barrel' }), id: 'barrel' }
const hero = { ...createActor('mesh', { name: 'Hero' }), id: 'hero' }
const door = { ...createActor('trigger', { name: 'Door' }), id: 'door' }

const held = (): ActorOf<'sequencePlayer'> | undefined => {
  const found = useLevelStore.getState().level?.actors.find(actor => actor.id === 'player')
  return found?.kind === 'sequencePlayer' ? found : undefined
}

/** The sections as Details draws them: on the player as the store holds it now. */
function Player() {
  const actor = useLevelStore(state => state.level?.actors.find(one => one.id === 'player'))
  return actor?.kind === 'sequencePlayer' ? <SequencePlayerSections actor={actor} /> : null
}

const field = (id: string) => document.querySelector(`[data-sc="field:sequencePlayer.${id}"]`)
const greyed = (id: string) => field(id)?.getAttribute('aria-disabled') === 'true'
const tipOf = (id: string) => field(id)?.getAttribute('data-tooltip-content') ?? ''
const choose = (id: string, value: string) => {
  const select = field(id)
  if (!(select instanceof HTMLSelectElement)) throw new Error(`no choice ${id}`)
  fireEvent.change(select, { target: { value } })
}
const patch = (values: Record<string, unknown>) =>
  runAction('level.updateActor', { id: 'player', patch: values })

beforeAll(() => registerActions(LEVEL_ACTIONS))

/** The sequence's bindings: the crate's, and the hero's, made the player's. */
let crateBinding = ''
let heroBinding = ''

beforeEach(async () => {
  let serial = 0
  const bound = bindActors(emptySequence('cinematic', 'main'), [crate, hero], () => `b${++serial}`)
  crateBinding = bound.bindings[0]?.id ?? ''
  heroBinding = bound.bindings[1]?.id ?? ''
  const sequence = markPlayer(bound, [heroBinding], true)
  useProjectStore.setState({ fs: memoryFileSystem({ [INTRO]: JSON.stringify(sequence) }) })
  sequenceDocuments.forget(INTRO)
  const player = { ...createActor('sequencePlayer', { name: 'Intro' }), id: 'player' }
  openLevel(MAIN, { ...emptyLevel('Main'), actors: [crate, barrel, hero, door, player] })
  render(<Player />)
  await settle()
})

describe('a Sequence Player in Details', () => {
  it('plays nothing at first, every row waiting on a sequence, and says what to choose', () => {
    expect(field('sequence')).toHaveTextContent('Aucune')
    for (const id of ['when', 'playback.loop', 'whilePlaying.lockControls', 'skipKey', 'then'])
      expect(greyed(id), id).toBe(true)
    expect(tipOf('when')).toContain('Choisissez d’abord une séquence')
    expect(field(`bindings.${crateBinding}`)).toBeNull()
  })

  it('plays on through a change of scene once asked, off by default, the row saying what it does', async () => {
    expect(greyed('whilePlaying.carryOver')).toBe(true)
    await patch({ sequence: INTRO })
    await settle()
    const row = field('whilePlaying.carryOver')
    if (!(row instanceof HTMLInputElement)) throw new Error('no carry-over row')
    expect(row.checked).toBe(false)
    // The row's bubble says what it does.
    const said = [...document.querySelectorAll('[data-tooltip-content]')].map(
      one => one.getAttribute('data-tooltip-content') ?? '',
    )
    expect(said.some(tip => tip.startsWith('La séquence ne s’arrête pas'))).toBe(true)
    fireEvent.click(row)
    expect(held()?.carryOver).toBe(true)
  })

  it('starts as the scene does, else names the trigger or the event it waits on', async () => {
    await patch({ sequence: INTRO })
    await settle()
    expect(greyed('when')).toBe(false)
    expect(field('trigger')).toBeNull()
    choose('when', 'trigger')
    await settle()
    choose('trigger', 'door')
    expect(held()).toMatchObject({ when: 'trigger', trigger: 'door' })
    choose('when', 'event')
    await settle()
    expect(field('trigger')).toBeNull()
    expect(field('event')).not.toBeNull()
  })

  // Trimmed at each keystroke, « Door » then a space came back « Door »: no second word.
  it('keeps the event name as typed, a space at its end included', async () => {
    await patch({ sequence: INTRO, when: 'event' })
    await settle()
    const event = field('event')
    if (!(event instanceof HTMLInputElement)) throw new Error('no event row')
    fireEvent.change(event, { target: { value: 'Door ' } })
    expect(held()?.event).toBe('Door ')
  })

  it('lists the sequence’s bindings, each played by its own actor or the one chosen', async () => {
    await patch({ sequence: INTRO })
    await settle()
    choose(`bindings.${crateBinding}`, 'barrel')
    expect(held()?.bindings).toEqual({ [crateBinding]: 'barrel' })
    choose(`bindings.${crateBinding}`, '')
    expect(held()?.bindings).toEqual({})
    // The Player binding plays the avatar: no actor of the scene is offered for it.
    expect(greyed(`bindings.${heroBinding}`)).toBe(true)
    expect(tipOf(`bindings.${heroBinding}`)).toContain('celle du joueur')
  })

  // Looked for under the path as written, the sequence was never found: no binding was listed.
  it('lists the bindings of a sequence named with a leading slash, as the game finds it', async () => {
    await patch({ sequence: `/${INTRO}` })
    await settle()
    expect(field(`bindings.${crateBinding}`)).not.toBeNull()
  })

  // Each step of the drag was written, the actor edited at every one of them.
  it('writes its play rate dragged once, as the drag ends: one undo step', async () => {
    await patch({ sequence: INTRO })
    await settle()
    const rate = field('playback.playRate')
    if (!(rate instanceof HTMLInputElement)) throw new Error('no play rate row')
    const steps = useLevelStore.getState().history.past.length
    let writes = 0
    const stop = useLevelStore.subscribe((now, before) => {
      if (now.level !== before.level) writes++
    })
    fireEvent.pointerDown(rate, { pointerId: 1, button: 0, clientX: 100 })
    fireEvent.pointerMove(rate, { pointerId: 1, clientX: 110 })
    fireEvent.pointerMove(rate, { pointerId: 1, clientX: 140 })
    expect(writes).toBe(0)
    fireEvent.pointerUp(rate, { pointerId: 1, button: 0, clientX: 140 })
    await settle()
    stop()
    expect(writes).toBe(1)
    expect(held()?.playRate).toBeGreaterThan(1)
    expect(useLevelStore.getState().history.past).toHaveLength(steps + 1)
  })

  // The key pressed once B was shown landed on B, though the capture was armed on A.
  it('disarms the skip key’s capture when another player is shown', async () => {
    const one = (id: string) => ({
      ...createActor('sequencePlayer', { name: id }),
      id,
      sequence: INTRO,
    })
    openLevel(MAIN, { ...emptyLevel('Main'), actors: [one('a'), one('b')] })
    const skipKeyOf = (id: string) => {
      const found = useLevelStore.getState().level?.actors.find(actor => actor.id === id)
      return found?.kind === 'sequencePlayer' ? found.skipKey : 'none'
    }
    function Shown({ id }: { id: string }) {
      const actor = useLevelStore(state => state.level?.actors.find(found => found.id === id))
      return actor?.kind === 'sequencePlayer' ? <SequencePlayerSections actor={actor} /> : null
    }
    const view = render(<Shown id="a" />)
    await settle()
    fireEvent.click(screen.getByRole('button', { name: i18n.t('game.inputMap.capture') }))
    view.rerender(<Shown id="b" />)
    await settle()
    fireEvent.keyDown(window, { code: 'KeyE' })
    expect(skipKeyOf('a')).toBeUndefined()
    expect(skipKeyOf('b')).toBeUndefined()
    // Armed on the one shown, the key is its own.
    fireEvent.click(screen.getByRole('button', { name: i18n.t('game.inputMap.capture') }))
    fireEvent.keyDown(window, { code: 'KeyQ' })
    expect(skipKeyOf('b')).toBe('KeyQ')
  })

  it('opens a scene or plays a sequence at its end, each asking for its file', async () => {
    await patch({ sequence: INTRO })
    await settle()
    expect(field('endScene')).toBeNull()
    choose('then', 'openScene')
    await settle()
    expect(held()?.atEnd).toBe('openScene')
    expect(field('endScene')).toHaveTextContent('Aucune')
    choose('then', 'playSequence')
    await settle()
    expect(field('endScene')).toBeNull()
    expect(field('endSequence')).not.toBeNull()
  })
})
