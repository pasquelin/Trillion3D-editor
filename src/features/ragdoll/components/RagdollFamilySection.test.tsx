// @vitest-environment jsdom
import { installIntersectionObserver } from '@/testing/setup-fixtures'
import { act, fireEvent, lineOf, render, tipOf, waitFor, within } from '@/testing/library-fixtures'
import { afterAll, beforeAll, beforeEach, describe, expect, it, onTestFinished, vi } from 'vitest'
import { registerActions } from '@/core/actions/registry'
import { engineSchema, type FieldSchema } from '@/engine/engineSchema'
import { Details } from '@/features/details/Details'
import { searchDetails } from '@/features/details/detailsSearch'
import { LEVEL_ACTIONS } from '@/features/level/actions'
import { i18n } from '@/i18n/i18n'
import { emptyLevel } from '@/model/factory'
import { openLevel, selectActors } from '@/stores/level'
import { useProjectStore } from '@/stores/project'
import { asideOf, field, resetOf, section, settle, unfold } from '@/testing/details-fixtures'
import { serveSchema } from '@/testing/engineSchema-fixtures'
import { memoryFileSystem } from '@/testing/memoryFs-fixtures'
import { parsedProject } from '@/testing/project-fixtures'
import {
  probedSchema,
  ragdollModel as model,
  ragdollOf,
  setRagdoll,
} from '@/testing/ragdoll-fixtures'
import { RAGDOLL_ACTIONS } from '../actions'
import { shownGroups } from '../ragdollFamilies'

/**
 * A model's ragdoll in Details: every family the engine takes on a live ragdoll drawn from the
 * engine's schema — its tuning, some 500 values, group by group —, nothing of it mounted folded.
 */

/** A group of the tuning, and its value, that no word and no list of the editor's names. */
const PROBE: FieldSchema = {
  type: 'object',
  properties: { wobble: { type: 'number', default: 0.25, minimum: 0, maximum: 1 } },
}

/** How many of the tuning's values are mounted. */
const tuningRows = () => document.querySelectorAll('[data-sc^="field:ragdoll.tuning."]').length

/** A value's row's own reset. */
function rowResetOf(handle: string): HTMLElement {
  const row = lineOf(field(handle))
  if (!(row instanceof HTMLElement)) throw new Error(`${handle} is drawn`)
  return within(row).getByRole('button', { name: i18n.t('inspector.reset') })
}

beforeAll(async () => {
  registerActions([...LEVEL_ACTIONS, ...RAGDOLL_ACTIONS])
  await serveSchema(probedSchema('tuning', 'probe', PROBE))
})

afterAll(() => vi.unstubAllGlobals())

beforeEach(() => {
  act(() => useProjectStore.setState({ project: parsedProject(), fs: memoryFileSystem() }))
  openLevel('Scenes/Main.scene.json', {
    ...emptyLevel('Main'),
    actors: [model('guard'), model('hero')],
  })
  searchDetails({ text: '', favourites: false })
})

describe("a model's fine tuning in Details", () => {
  it('draws every group the engine lists, one the editor names nowhere, its values once opened', async () => {
    selectActors(['hero'])
    render(<Details />)
    await settle()
    // Folded, the tuning mounts nothing below its title.
    expect(section('ragdoll.tuning')).not.toBeNull()
    expect(section('ragdoll.tuning.body')).toBeNull()

    unfold('ragdoll.tuning')
    const groups = Object.keys(engineSchema()?.ragdoll.tuning ?? {})
    expect(groups).toContain('probe')
    for (const group of groups) expect(section(`ragdoll.tuning.${group}`)).not.toBeNull()
    expect(tuningRows()).toBe(0)

    unfold('ragdoll.tuning.probe')
    expect(field('ragdoll.tuning.probe.wobble')).not.toBeNull()
    expect(tuningRows()).toBe(1)
  })

  it('reads back a value set, counts it on its group, and takes its group back to the defaults', async () => {
    await setRagdoll({ id: 'hero', tuning: { body: { reaction: 0.5 }, probe: { wobble: 0.75 } } })
    selectActors(['hero'])
    render(<Details />)
    await settle()
    unfold('ragdoll.tuning')
    unfold('ragdoll.tuning.body')
    const slider = field('ragdoll.tuning.body.reaction')
    expect(slider?.getAttribute('aria-valuenow')).toBe('0.5')
    const group = section('ragdoll.tuning.body')?.closest('section')
    expect(group?.textContent).toContain(i18n.t('ragdoll.actor.changed', { count: 1 }))

    fireEvent.click(resetOf('ragdoll.tuning.body'))
    // The other group keeps what it set.
    await waitFor(() => expect(ragdollOf('hero')).toEqual({ tuning: { probe: { wobble: 0.75 } } }))
    expect(group?.textContent).not.toContain(i18n.t('ragdoll.actor.changed', { count: 1 }))
  })

  it('says « Multiple Values » where the models edited together disagree, and resets them all', async () => {
    await setRagdoll({ id: 'hero', tuning: { body: { reaction: 0.5 } } })
    selectActors(['guard', 'hero'])
    render(<Details />)
    await settle()
    unfold('ragdoll.tuning')
    unfold('ragdoll.tuning.body')
    const row = lineOf(field('ragdoll.tuning.body.reaction'))
    const tipped = row ? [...row.querySelectorAll('[data-tooltip-content]')].map(tipOf) : []
    expect(tipped).toContain(i18n.t('details.multipleValues'))

    fireEvent.click(resetOf('ragdoll.tuning.body'))
    await waitFor(() => expect(ragdollOf('hero')).toEqual({}))
    expect(ragdollOf('guard')).toEqual({})
  })

  // Read off the anchor alone, another character's values went uncounted and their row had no
  // reset; and a value of another pin of the engine was counted, though no row draws it.
  it('counts and resets what any character edited together sets, none the engine lacks', async () => {
    // Guard sets a value, and keeps a value and a group the engine no longer lists.
    const tuning = { body: { reaction: 0.5, wobble: 1 }, gone: { step: 1 } }
    openLevel('Scenes/Main.scene.json', {
      ...emptyLevel('Main'),
      actors: [{ ...model('guard'), ragdoll: { tuning } }, model('hero')],
    })
    // Hero, picked last, is the anchor: it sets nothing.
    selectActors(['guard', 'hero'])
    render(<Details />)
    await settle()
    unfold('ragdoll.tuning')
    unfold('ragdoll.tuning.body')
    const one = i18n.t('ragdoll.actor.changed', { count: 1 })
    expect(asideOf('ragdoll.tuning')).toBe(one)
    expect(asideOf('ragdoll.tuning.body')).toBe(one)
    // Each section's own button, named by its title: as many names as sections.
    expect(resetOf('ragdoll.tuning')).not.toBe(resetOf('ragdoll.tuning.body'))

    const reset = rowResetOf('ragdoll.tuning.body.reaction')
    expect(reset.getAttribute('aria-disabled')).toBeNull()
    fireEvent.click(reset)
    await waitFor(() =>
      expect(ragdollOf('guard')).toEqual({ tuning: { body: { wobble: 1 }, gone: { step: 1 } } }),
    )
    expect(ragdollOf('hero')).toEqual({})
  })

  // « Réglages fins » opened empty under its own title: the groups were filtered again by the
  // panel's words, which none of them holds — where a title that answers keeps its rows.
  it('mounts under a search the values whose names answer it, every group folded under a title that answered', async () => {
    selectActors(['hero'])
    render(<Details />)
    await settle()
    act(() => searchDetails({ text: 'wobble' }))
    await settle()
    expect(field('ragdoll.tuning.probe.wobble')).not.toBeNull()
    expect(tuningRows()).toBe(1)

    // The tuning's own title answers, then « Ragdoll » above it: every group is drawn as with no
    // search, folded, none of its rows mounted until it is opened.
    const groups = Object.keys(engineSchema()?.ragdoll.tuning ?? {})
    for (const text of [i18n.t('ragdoll.actor.tuning'), i18n.t('ragdoll.actor.title')]) {
      act(() => searchDetails({ text }))
      await settle()
      for (const group of groups)
        expect(section(`ragdoll.tuning.${group}`)?.getAttribute('aria-expanded')).toBe('false')
      expect(tuningRows()).toBe(0)
    }
    expect(field('ragdoll.on')).not.toBeNull()
    unfold('ragdoll.tuning.probe')
    expect(field('ragdoll.tuning.probe.wobble')).not.toBeNull()
    // It mounts every matching row of a whole model: about 3.6 s alone, more on a busy machine.
  }, 20_000)

  // Kept mounted when the title stopped answering, a group left folded by it stayed so: the value
  // the words then found was out of sight.
  it('opens a group on the words it answers once no title answers them', async () => {
    selectActors(['hero'])
    render(<Details />)
    await settle()
    act(() => searchDetails({ text: i18n.t('ragdoll.actor.tuning') }))
    await settle()
    expect(section('ragdoll.tuning.probe')?.getAttribute('aria-expanded')).toBe('false')

    act(() => searchDetails({ text: 'wobble' }))
    await settle()
    expect(section('ragdoll.tuning.probe')?.getAttribute('aria-expanded')).toBe('true')
    expect(field('ragdoll.tuning.probe.wobble')).not.toBeNull()
  })

  // The family's reset lit for a value the engine no longer lists, which no count shows, while its
  // tooltip said it stayed greyed until one was changed.
  it('says on the family’s reset that it takes back a value the engine no longer knows too', async () => {
    openLevel('Scenes/Main.scene.json', {
      ...emptyLevel('Main'),
      actors: [{ ...model('guard'), ragdoll: { tuning: { gone: { step: 1 } } } }, model('hero')],
    })
    selectActors(['guard'])
    render(<Details />)
    await settle()
    unfold('ragdoll.tuning')
    const reset = resetOf('ragdoll.tuning')
    expect(asideOf('ragdoll.tuning')).toBe('')
    expect(reset.getAttribute('aria-disabled')).toBeNull()
    expect(tipOf(reset)).toContain('ne connaît plus')
  })

  // One letter typed mounted every row that answered it: some 400 of the 514, each a field, a
  // slider, a clipboard and a tooltip, at a keystroke.
  it('mounts under a search only the rows of the groups the screen reaches, however many answer', async () => {
    // The panel's screen: a box is reached only once the test says so.
    const eager = globalThis.IntersectionObserver
    const { reveal } = installIntersectionObserver({ eager: false })
    onTestFinished(() => {
      globalThis.IntersectionObserver = eager
    })
    selectActors(['hero'])
    render(<Details />)
    await settle()
    // « t » answers neither « Ragdoll » nor « Réglages fins »: the groups open on the values whose
    // names hold it.
    act(() => searchDetails({ text: 't' }))
    await settle()
    const tuning = section('ragdoll.tuning')?.closest('section')
    const heads = tuning?.querySelectorAll('[data-sc^="section:ragdoll.tuning."]') ?? []
    expect(heads.length).toBeGreaterThan(1)
    expect(tuningRows()).toBe(0)

    // The screen reaches the first group drawn: its rows alone are mounted.
    const group = heads[0]?.closest('section')
    act(() => reveal(target => group?.contains(target) === true))
    const first = tuningRows()
    expect(first).toBeGreaterThan(0)
    expect(group?.querySelectorAll('[data-sc^="field:ragdoll.tuning."]').length).toBe(first)

    // Every group reached, every row that answers is: more than the screen held.
    act(() => reveal(target => tuning?.contains(target) === true))
    expect(tuningRows()).toBeGreaterThan(first)
  })
})

describe('what a search draws of the tuning', () => {
  const groups: Record<string, FieldSchema> = {
    body: {
      type: 'object',
      properties: { reaction: { type: 'number' }, ease: { type: 'number' } },
    },
    fall: { type: 'object', properties: { land: { type: 'number' } } },
  }
  const labels = { groupLabel: (group: string) => group, fieldLabel: (_: string, f: string) => f }

  it('draws a group whose name answers whole, and only the answering values of the others', () => {
    expect(shownGroups(groups, { words: ['body'], ...labels })).toEqual({
      body: groups.body?.properties,
    })
    expect(shownGroups(groups, { words: ['land'], ...labels })).toEqual({
      fall: { land: { type: 'number' } },
    })
  })

  it('draws in the favourites view the values it marks alone, whatever their group is called', () => {
    const favourite = (group: string, name: string) => group === 'body' && name === 'ease'
    expect(shownGroups(groups, { words: [], ...labels, favourite })).toEqual({
      body: { ease: { type: 'number' } },
    })
    expect(shownGroups(groups, { words: ['body'], ...labels, favourite })).toEqual({})
  })
})
