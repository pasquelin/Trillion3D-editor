// @vitest-environment jsdom
import { beforeAll, describe, expect, it } from 'vitest'
import { z } from 'zod'
import { actionNamed, runAction } from '@/core/actions/registry'
import { registerAllActions } from '@/core/actions/catalog'
import { creationOf, type CreatableKind } from '@/features/document/creatable'
import { i18n } from '@/i18n/i18n'
import {
  entriesOf,
  entryOf,
  essentialsOf,
  familiesOf,
  hasMore,
  libraryGroups,
  libraryKindsIn,
  searchLibrary,
  templateCount,
} from './libraryCatalog'
import { LIBRARY_ICONS } from './libraryIcons'
import { proposedName, sceneDropOf } from './libraryMaking'

const t = (key: string) => i18n.t(key)

/** Every kind the library holds: a project that switched no module off. */
const LIBRARY_KINDS = libraryKindsIn(undefined)

beforeAll(() => {
  registerAllActions()
})

describe('the library', () => {
  it.each(LIBRARY_KINDS.map(kind => [kind]))('%s opens on its essentials', kind => {
    expect(familiesOf(kind)[0]?.id).toBe('essentials')
    expect(essentialsOf(kind).length).toBeGreaterThan(0)
  })

  it.each(LIBRARY_KINDS.map(kind => [kind]))('%s lists each starting point once', kind => {
    const ids = entriesOf(kind).map(entry => entry.id)
    expect(new Set(ids).size).toBe(ids.length)
  })

  it.each(LIBRARY_KINDS.map(kind => [kind]))(
    '%s draws each starting point with its own glyph',
    kind => {
      for (const entry of entriesOf(kind))
        expect(LIBRARY_ICONS[kind][entry.id], entry.id).toBeTruthy()
    },
  )

  it.each(LIBRARY_KINDS.map(kind => [kind]))('%s explains each starting point', kind => {
    for (const entry of entriesOf(kind)) {
      expect(i18n.exists(entry.caption), entry.caption).toBe(true)
      expect(i18n.exists(entry.hint), entry.hint).toBe(true)
      // A tooltip that repeats the label is a defect (AGENTS.md).
      expect(t(entry.hint)).not.toBe(t(entry.caption))
    }
  })

  it.each(LIBRARY_KINDS.map(kind => [kind]))('%s makes every starting point it offers', kind => {
    const { action, field } = creationOf(kind)
    const input = actionNamed(action)?.input
    for (const entry of entriesOf(kind))
      // No name: the action names it after the starting point, for a tile as for an agent.
      expect(input?.safeParse({ [field]: entry.id }).success, entry.id).toBe(true)
  })

  it.each(LIBRARY_KINDS.map(kind => [kind]))('%s tells its starting points apart', kind => {
    for (const language of ['fr', 'en']) {
      const said = (key: 'caption' | 'hint') =>
        entriesOf(kind).map(entry => i18n.getFixedT(language)(entry[key]))
      expect(new Set(said('caption')).size, language).toBe(entriesOf(kind).length)
      expect(new Set(said('hint')).size, language).toBe(entriesOf(kind).length)
    }
  })

  it('names every family', () => {
    for (const kind of LIBRARY_KINDS)
      for (const family of familiesOf(kind))
        expect(i18n.exists(`library.families.${family.id}`), family.id).toBe(true)
  })

  it('holds more than the row shows, for particles above all', () => {
    expect(hasMore('particleSystem')).toBe(true)
  })

  it('counts a kind without building its rows', () => {
    for (const kind of LIBRARY_KINDS) expect(templateCount(kind)).toBe(entriesOf(kind).length)
  })
})

describe('asked by an agent', () => {
  const Answer = z.array(
    z.object({
      kind: z.string(),
      families: z.array(z.object({ id: z.string(), count: z.number() })).optional(),
      templates: z
        .array(z.object({ id: z.string(), name: z.string(), description: z.string().optional() }))
        .optional(),
    }),
  )
  const asked = async (input: Record<string, string>) => {
    const result = await runAction('library.list', input)
    if (!result.ok) throw new Error(result.error)
    return Answer.parse(result.data)
  }

  it('says only what there is when asked nothing: 1,400 rows would fill its context', async () => {
    const answer = await asked({})
    expect(answer.map(one => one.kind)).toEqual(LIBRARY_KINDS)
    expect(answer.every(one => one.templates === undefined)).toBe(true)
    expect(answer[0]?.families?.[0]?.count).toBeGreaterThan(0)
  })

  it('names every template of a kind, without the sentences', async () => {
    const [one] = await asked({ kind: 'particleSystem' })
    expect(one?.templates).toHaveLength(entriesOf('particleSystem').length)
    expect(one?.templates?.[0]?.description).toBeUndefined()
  })

  it('answers in English, and searches English, whatever the interface says', async () => {
    const [one] = await asked({ search: 'pistol muzzle flash' })
    const row = one?.templates?.find(template => template.id === 'muzzlePistol')
    expect(row?.name).toBe(i18n.t('documents.particleTemplates.muzzlePistol', { lng: 'en' }))
    expect(row?.description).toBe(
      i18n.t('documents.particleTemplateHints.muzzlePistol', { lng: 'en' }),
    )
  })
})

describe('what a tile does', () => {
  const entry = (kind: CreatableKind, id: string) => {
    const found = entryOf(kind, id)
    if (!found) throw new Error(`${kind} ${id}`)
    return found
  }

  it('wears what has a surface, and offers no drag for what has none', () => {
    expect(sceneDropOf(entry('particleSystem', 'fire'))).toBe('place')
    expect(sceneDropOf(entry('material', 'metal'))).toBe('wear')
    expect(sceneDropOf(entry('material', 'postProcess'))).toBeNull()
    expect(sceneDropOf(entry('material', 'lightFunction'))).toBeNull()
    expect(sceneDropOf(entry('material', 'function'))).toBeNull()
    expect(sceneDropOf(entry('material', 'instance'))).toBeNull()
    expect(sceneDropOf(entry('gui', entriesOf('gui')[0]?.id ?? ''))).toBeNull()
  })

  it('names a control map after what the game reads it as, whatever the language', () => {
    expect(proposedName(entry('inputMap', 'character'))).toBe('character')
  })
})

describe('browsing it', () => {
  const kinds = LIBRARY_KINDS

  it('shows the kind in front, family by family', () => {
    const groups = libraryGroups({ kinds, kind: 'particleSystem', family: null, search: '' }, t)
    expect(groups.map(group => group.id)).toEqual(
      familiesOf('particleSystem').map(family => `particleSystem/${family.id}`),
    )
  })

  it('narrows to the family picked', () => {
    const groups = libraryGroups(
      { kinds, kind: 'particleSystem', family: 'explosions', search: '' },
      t,
    )
    expect(groups.map(group => group.id)).toEqual(['particleSystem/explosions'])
  })

  it('searches across the kinds and says where each found one came from', () => {
    const groups = libraryGroups(
      { kinds, kind: 'material', family: null, search: 'explosionMedium' },
      t,
    )
    expect(groups).toHaveLength(1)
    expect(groups[0]?.entries[0]?.kind).toBe('particleSystem')
    expect(groups[0]?.title).toContain('›')
  })

  it('searches by the id too, whatever the language', () => {
    expect(searchLibrary(kinds, 'muzzlePistol').map(entry => entry.id)).toEqual(['muzzlePistol'])
  })
})

describe('the library of a project that switched the particles off', () => {
  // Its effects would make files nothing plays: their shelf goes, every other one stays.
  it('offers no particle effect, every other kind in its order, all back with them', () => {
    expect(libraryKindsIn({ particles: false })).toEqual(
      LIBRARY_KINDS.filter(kind => kind !== 'particleSystem'),
    )
    expect(LIBRARY_KINDS).toContain('particleSystem')
  })
})
