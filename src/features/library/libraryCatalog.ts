import { foldForSearch, searchWords } from '@shared/text'
import { KIND_ICON } from '@/features/content/kindStyle'
import type { ProjectModules } from '@/engine/projectModules'
import { creatablesFor, type CreatableKind } from '@/features/document/creatable'
import { ANIMATION_FAMILIES } from '@/features/animation/animationLibrary'
import { FOLIAGE_FAMILIES } from '@/features/foliage/foliageTemplates'
import { GUI_FAMILIES } from '@/features/gui/guiLibrary'
import { IMAGE_FAMILIES } from '@/features/image/imageTemplates'
import { INPUT_MAP_FAMILIES } from '@/features/input/inputLibrary'
import { MATERIAL_FAMILIES } from '@/features/material/materialTemplates'
import { SEQUENCE_FAMILIES } from '@/features/sequenceEditor/sequenceLibrary'
import { DATA_TABLE_TEMPLATES } from '@/model/dataTableTemplates'
import { HLOD_LAYER_TEMPLATES } from '@/model/hlodLayer'
import { PARTICLE_FAMILIES } from '@/model/particleTemplates'
import { i18n } from '@/i18n/i18n'
import type { TemplateFamily } from '@/model/templateFamily'
import { SCRIPT_FAMILIES } from '@/templates/scripts'
import { SCENE_FAMILIES } from '@/templates/templates'
import { LIBRARY_ICONS } from './libraryIcons'
import { TEMPLATE_WORDS } from './templateWords'

/** One starting point of the library: what `creationOf(kind)` is asked for by `id`. */
export type LibraryEntry = {
  kind: CreatableKind
  id: string
  family: string
  icon: string
  /** The i18n keys of its name and of the sentence that explains it. */
  caption: string
  hint: string
}

/** What each kind's starting points are, by family. */
const FAMILIES: Record<CreatableKind, readonly TemplateFamily[]> = {
  level: SCENE_FAMILIES,
  gui: GUI_FAMILIES,
  inputMap: INPUT_MAP_FAMILIES,
  animationGraph: ANIMATION_FAMILIES,
  levelSequence: SEQUENCE_FAMILIES,
  foliageType: FOLIAGE_FAMILIES,
  material: MATERIAL_FAMILIES,
  particleSystem: PARTICLE_FAMILIES,
  dataTable: [{ id: 'essentials', templates: DATA_TABLE_TEMPLATES }],
  hlodLayer: [{ id: 'essentials', templates: HLOD_LAYER_TEMPLATES }],
  // Made from nothing, as ADS's New window makes one: no starting point, so no shelf.
  skybox: [],
  avatar: [],
  texture: IMAGE_FAMILIES,
  script: SCRIPT_FAMILIES,
}

/** A kind with starting points to show: one made from nothing has no shelf. */
const shelved = (kind: CreatableKind): boolean => FAMILIES[kind].length > 0

/**
 * The kinds the library offers in a project of these `modules`, in the rail's order — the
 * window's own, so one word reads the same in both —: none of a module it switched off
 * (`creatablesFor`), whose starting points would make nothing.
 */
export const libraryKindsIn = (modules: ProjectModules): readonly CreatableKind[] =>
  creatablesFor(null, modules).filter(shelved)

export const familiesOf = (kind: CreatableKind): readonly TemplateFamily[] => FAMILIES[kind]

const BUILT = new Map<CreatableKind, readonly LibraryEntry[]>()

/**
 * Every starting point of a kind, family by family. One object per entry, built at the first read:
 * the list holds no less than what it stands for, and a tile picked is known by itself.
 */
export function entriesOf(kind: CreatableKind): readonly LibraryEntry[] {
  const known = BUILT.get(kind)
  if (known) return known
  const { caption, hint } = TEMPLATE_WORDS[kind]
  const entries = FAMILIES[kind].flatMap(family =>
    family.templates.map(id => ({
      kind,
      id,
      family: family.id,
      icon: LIBRARY_ICONS[kind][id] ?? KIND_ICON[kind],
      caption: caption(id),
      hint: hint(id),
    })),
  )
  BUILT.set(kind, entries)
  return entries
}

/** How many starting points a kind holds, for the rail: nothing built to read a number. */
export const templateCount = (kind: CreatableKind): number =>
  familiesOf(kind).reduce((sum, family) => sum + family.templates.length, 0)

/** What the « Nouveau document » window's row shows: the first family. */
export function essentialsOf(kind: CreatableKind): readonly LibraryEntry[] {
  const first = familiesOf(kind)[0]?.id
  return entriesOf(kind).filter(entry => entry.family === first)
}

export const entryOf = (kind: CreatableKind, id: string): LibraryEntry | null =>
  entriesOf(kind).find(entry => entry.id === id) ?? null

/** Whether the library holds more of this kind than the row shows: another family. */
export const hasMore = (kind: CreatableKind): boolean => familiesOf(kind).length > 1

export const familyKey = (family: string): string => `library.families.${family}`

type LibraryGroup = { id: string; title: string; entries: LibraryEntry[] }

type Translate = (key: string) => string

type SearchRow = { entry: LibraryEntry; text: string }

const INDEXES = new Map<string, readonly SearchRow[]>()

/**
 * What a search reads of each entry of a kind: its words, its family's, its kind's. Built at the
 * first search of a kind in a language, since nobody browsing needs it.
 */
function indexOf(kind: CreatableKind, language: string): readonly SearchRow[] {
  const key = `${language}/${kind}`
  const known = INDEXES.get(key)
  if (known) return known
  const t: Translate = word => i18n.t(word, { lng: language })
  const kindWord = t(`documents.kinds.${kind}`)
  const index = entriesOf(kind).map(entry => ({
    entry,
    text: foldForSearch(
      `${t(entry.caption)} ${t(entry.hint)} ${t(familyKey(entry.family))} ${kindWord} ${entry.id}`,
    ),
  }))
  INDEXES.set(key, index)
  return index
}

/** Entries that hold every word searched, in the library's order; nothing to search for, all. */
export function searchLibrary(
  kinds: readonly CreatableKind[],
  search: string,
  language: string = i18n.language,
): LibraryEntry[] {
  const words = searchWords(search)
  // `includes` and not `matchesWords`, which folds again what the index holds folded, per key typed.
  return kinds
    .flatMap(kind => indexOf(kind, language))
    .filter(row => words.every(word => row.text.includes(word)))
    .map(row => row.entry)
}

function grouped(
  entries: readonly LibraryEntry[],
  titleOf: (entry: LibraryEntry) => string,
): LibraryGroup[] {
  const groups = new Map<string, LibraryGroup>()
  for (const entry of entries) {
    const id = `${entry.kind}/${entry.family}`
    const held = groups.get(id)
    if (held) held.entries.push(entry)
    else groups.set(id, { id, title: titleOf(entry), entries: [entry] })
  }
  return [...groups.values()]
}

/**
 * The tiles to show: a search looks through every kind offered and says where each came from;
 * otherwise the kind in front, in its families or in the one picked.
 */
export function libraryGroups(
  options: {
    kinds: readonly CreatableKind[]
    kind: CreatableKind
    family: string | null
    search: string
  },
  t: Translate,
): LibraryGroup[] {
  const { kinds, kind, family, search } = options
  const familyName = (entry: LibraryEntry) => t(familyKey(entry.family))
  if (search.trim() === '')
    return grouped(
      entriesOf(kind).filter(entry => family === null || entry.family === family),
      familyName,
    )
  return grouped(searchLibrary(kinds, search), entry =>
    kinds.length > 1
      ? `${t(`documents.kinds.${entry.kind}`)} › ${familyName(entry)}`
      : familyName(entry),
  )
}
