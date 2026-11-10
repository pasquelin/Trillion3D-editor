import { foldForSearch, searchWords } from '@shared/text'
import { splitName } from '@/features/content/fileOps'
import { documentFace } from '@/features/content/kindStyle'
import { compiledModelFolderOf } from '@/model/compiledModel'
import { assetKindOf, documentStemOf, type AssetKind } from '@/model/project'
import { basename, projectPathOf } from '@/vfs/types'

/**
 * One choice of an asset field: a project file, or a value of the host's own that is no file — a
 * model's own clip, a picture inside a model, a clip of the editor's library.
 */
export type AssetChoice = {
  /** What the field holds once it is picked: a project path, or the host's own value. */
  id: string
  name: string
  /** A project file: drawn by its picture, shown in the Content Browser, opened in its tab. */
  file: boolean
  /** The word a list of mixed sources files it under: « Model », « Project », « Library ». */
  group?: string
  /** The glyph of a choice that is no file: a file wears its kind's. */
  icon?: string
  /** What a choice that is no file is, for its tooltip: a file's is its path. */
  hint?: string
  /** A choice of no file that `files.open` opens all the same: a picture inside a model. */
  opens?: boolean
}

/** How the field shows what it holds: the file's picture, or its kind's glyph. */
export type AssetLook = 'preview' | 'icon'

/**
 * What an asset is called, as the Content Browser names it: a compiled model by its folder
 * (`Hero`, never its manifest), a document by its title (`HUD` for `GUI/HUD.ui.json`, `Player`
 * for `Scripts/Player.ts`), any other file by its file name.
 */
export function assetNameOf(path: string): string {
  // What a field holds may be no path of the project at all (above it, empty), named as written:
  // the field draws it missing rather than throwing.
  if (projectPathOf(path) === null) return path
  const model = compiledModelFolderOf(path)
  if (model !== null) return basename(model)
  // A script is named by its title too, though `.ts` is no document's extension.
  return documentFace(assetKindOf(path)) ? splitName(basename(path))[0] : documentStemOf(path)
}

/**
 * Where an asset is, as the Content Browser shows it: a compiled model is its folder, never the
 * manifest inside it that a scene names.
 */
export const shownPathOf = (path: string): string => compiledModelFolderOf(path) ?? path

/** A project file as a choice, named as the Content Browser names it. */
export const fileChoiceOf = (path: string): AssetChoice => ({
  id: path,
  name: assetNameOf(path),
  file: true,
})

/** The kinds the Content Browser draws a picture of, read once: an asset field shows those. */
const PICTURED_KINDS: ReadonlySet<AssetKind> = new Set<AssetKind>([
  'texture',
  'model',
  'material',
  'audio',
  'video',
  'foliageType',
  'particleSystem',
])

/**
 * How a field of these kinds shows what it holds, where its host does not say: by picture when a
 * kind it takes has one, by glyph when none does — a scene, a script, an interface.
 */
export const defaultLook = (accepts: readonly AssetKind[]): AssetLook =>
  accepts.some(kind => PICTURED_KINDS.has(kind)) ? 'preview' : 'icon'

/** A choice with what a search reads of it — its name and, for a file, its path — folded once. */
type SearchedChoice = { choice: AssetChoice; text: string }

/** The choices as a search reads them: the field's list and the picker window alike. */
export const searchable = (choices: readonly AssetChoice[]): SearchedChoice[] =>
  choices.map(choice => ({
    choice,
    text: foldForSearch(`${choice.name} ${choice.file ? shownPathOf(choice.id) : ''}`),
  }))

/**
 * Whether a search text (`searchable`) holds every word of `words` (`searchWords`). Not
 * `matchesWords`, which folds the text on every call: this one is folded once, not per keystroke.
 */
export const holdsWords = ({ text }: { text: string }, words: readonly string[]): boolean =>
  words.every(word => text.includes(word))

/** The choices holding every word typed, in their name or their path, accents aside. */
export function foundChoices(choices: readonly SearchedChoice[], query: string): AssetChoice[] {
  const words = searchWords(query)
  const found = words.length === 0 ? choices : choices.filter(one => holdsWords(one, words))
  return found.map(one => one.choice)
}

/** One row of the field's list: a choice, or the word over the choices below it. */
export type ListRow =
  | { kind: 'group'; key: string; label: string }
  | { kind: 'choice'; key: string; choice: AssetChoice }

/** What the list files the choices under, already translated. */
type ListWords = { used: string; recent: string; all: string }

const choiceRow = (choice: AssetChoice): ListRow => ({ kind: 'choice', key: choice.id, choice })

/**
 * The list a field opens on: the files the open scene already uses, then those picked lately,
 * then the rest under their own groups. A search lists what it found in the same order, the
 * groups kept: a file found twice would be one row too many to walk with the arrows.
 */
export function listRows(
  choices: readonly AssetChoice[],
  ranked: { used: ReadonlySet<string>; recent: readonly string[] },
  words: ListWords,
): ListRow[] {
  const byId = new Map(choices.map(choice => [choice.id, choice]))
  const used = choices.filter(choice => choice.file && ranked.used.has(choice.id))
  const usedIds = new Set(used.map(choice => choice.id))
  const recent = ranked.recent.flatMap(id => {
    const choice = byId.get(id)
    return choice && !usedIds.has(id) ? [choice] : []
  })
  const first = new Set([...usedIds, ...recent.map(choice => choice.id)])
  const rest = choices.filter(choice => !first.has(choice.id))
  const rows: ListRow[] = []
  const section = (key: string, label: string, run: readonly AssetChoice[]) => {
    if (run.length === 0) return
    rows.push({ kind: 'group', key: `group:${key}`, label }, ...run.map(choiceRow))
  }
  section('used', words.used, used)
  section('recent', words.recent, recent)
  // The rest under their own groups, or under one word once a section stands above them.
  const grouped = rest.some(choice => choice.group !== undefined)
  if (!grouped) {
    if (rows.length > 0) section('all', words.all, rest)
    else rows.push(...rest.map(choiceRow))
    return rows
  }
  let group: string | undefined
  for (const choice of rest) {
    if (choice.group !== group) {
      group = choice.group
      rows.push({ kind: 'group', key: `group:own:${group ?? ''}`, label: group ?? words.all })
    }
    rows.push(choiceRow(choice))
  }
  return rows
}
