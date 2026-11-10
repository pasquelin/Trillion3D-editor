import { useEffect, useMemo } from 'react'
import { create } from 'zustand'
import { useShallow } from 'zustand/react/shallow'
import { orElse } from '@shared/promises'
import { useProjectAssets } from '@/hooks/useProjectAssets'
import type { MaterialAsset } from '@/model/materialAsset'
import { fileRevision, onFileChange, onProjectChange, readStart } from '@/stores/project'
import { materialDocuments } from './materialDocuments'

/** What a `.mtlx` holds: a material, an instance of one, or a function a graph calls. */
export type MaterialType = MaterialAsset['type']

/** What a mesh wears, a post-process draws and an instance derives from: never a function. */
export const WEARABLE: readonly MaterialType[] = ['material', 'instance']

/** What a `functionCall` node calls. */
export const CALLABLE: readonly MaterialType[] = ['function']

const NONE: readonly string[] = []

/** A file at its revision: one written since is another question. */
const keyOf = (path: string): string => `${path}|${fileRevision(path)}`

/** The files that did not read as a material, by `keyOf`: answered, with no type to offer. */
const useUnread = create<Readonly<Record<string, true>>>(() => ({}))

type Types = Readonly<Record<string, MaterialType>>

const typesOf = (entries: Readonly<Record<string, { value: MaterialAsset }>>): Types =>
  Object.fromEntries(Object.entries(entries).map(([path, entry]) => [path, entry.value.type]))

/**
 * The type of every material file held, kept by one subscription for every slot: an edit that
 * leaves a file's type as it was redraws none of them, and each slot reads its own files alone.
 */
const useTypes = create<Types>(() => typesOf(materialDocuments.useEntries.getState().entries))

/** How many slots show each file: one written, or let go unsaved, is asked again for them. */
const shown = new Map<string, number>()

/**
 * Reads the file into the material documents, as `material.list` does (`family.target`): its
 * type is then the one every `material.*` action checks, unsaved edits included, and a file
 * written from outside is read again there (`documentKinds.ts`). A held file is not read again,
 * nor one that did not read at this revision; two asks at once are one read (`ensure`).
 */
function ask(path: string): void {
  const key = keyOf(path)
  if (materialDocuments.entryOf(path) || useUnread.getState()[key]) return
  const { sameProject } = readStart(path)
  void orElse(materialDocuments.ensure(path), null).then(entry => {
    if (!entry && sameProject()) useUnread.setState({ [key]: true })
  })
}

// Another project's paths name other files: what did not read of them says nothing here.
onProjectChange(() => useUnread.setState({}, true))

materialDocuments.useEntries.subscribe(({ entries }, previous) => {
  const next = typesOf(entries)
  const types = useTypes.getState()
  const paths = Object.keys(next)
  if (paths.length !== Object.keys(types).length || paths.some(path => types[path] !== next[path]))
    useTypes.setState(next, true)
  // Let go unsaved — a tab closed on « Don’t save » forgets what it held: asked again for a slot.
  for (const path of Object.keys(previous.entries)) if (!entries[path] && shown.has(path)) ask(path)
})

// Written, a file that did not read may read now.
onFileChange(change => {
  if (change.kind === 'write' && shown.has(change.path)) ask(change.path)
})

/** Files a slot shows, read now and asked again while shown; the answer stops showing them. */
function show(paths: readonly string[]): () => void {
  for (const path of paths) {
    shown.set(path, (shown.get(path) ?? 0) + 1)
    ask(path)
  }
  return () => {
    for (const path of paths) {
      const count = (shown.get(path) ?? 1) - 1
      if (count > 0) shown.set(path, count)
      else shown.delete(path)
    }
  }
}

/** The type of the material file at `path`, read if it is not held yet; null when it does not read. */
export async function materialTypeAt(path: string): Promise<MaterialType | null> {
  return (await orElse(materialDocuments.ensure(path), null))?.value.type ?? null
}

/**
 * The options whose file holds one of `types`, every option when `types` is unsaid — and whether
 * a file is still being read, so a slot does not say « none » of what is on its way. Each file is
 * read once, into the documents the actions read (`ask`), never on a render; each slot reads its
 * files' types from the one shared map (`useTypes`).
 */
function useOfMaterialTypes<T extends { id: string }>(
  options: readonly T[],
  types?: readonly MaterialType[],
): { kept: readonly T[]; reading: boolean } {
  const paths = useMemo(() => (types ? options.map(option => option.id) : NONE), [options, types])

  useEffect(() => show(paths), [paths])

  const held = useTypes(useShallow(state => paths.map(path => state[path])))
  const unread = useUnread(useShallow(state => paths.map(path => state[keyOf(path)] === true)))

  return useMemo(() => {
    if (!types) return { kept: options, reading: false }
    return {
      kept: options.filter((_, at) => {
        const type = held[at]
        return type !== undefined && types.includes(type)
      }),
      reading: paths.some((_, at) => held[at] === undefined && !unread[at]),
    }
  }, [options, types, paths, held, unread])
}

type MaterialFiles = {
  /** The files offered, in the project's order. */
  files: readonly string[]
  /** Every file is read and none but `without` holds what is taken: a slot says so. */
  none: boolean
}

/**
 * The project's material files holding one of `takes` (`useOfMaterialTypes`) — what a slot lists,
 * offers in the picker window and lets its action take — `without` left out, and the file `held`
 * kept whatever it holds: « not found » of a file that is there would be false.
 */
export function useMaterialFiles(
  takes: readonly MaterialType[],
  { without, held = null }: { without?: string; held?: string | null } = {},
): MaterialFiles {
  const listed = useProjectAssets('material')
  const options = useMemo(() => listed.map(id => ({ id })), [listed])
  const { kept, reading } = useOfMaterialTypes(options, takes)
  // Kept while the list and the value hold: Details redraws on every frame a drag emits.
  return useMemo(() => {
    const taken = new Set(kept.map(option => option.id))
    return {
      files: listed.filter(path => path === held || (path !== without && taken.has(path))),
      none: !reading && [...taken].every(path => path === without),
    }
  }, [held, kept, listed, reading, without])
}
