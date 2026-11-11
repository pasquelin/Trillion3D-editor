import type { Fields } from 'trillion3d'
import { FILE_LIST } from '@/features/export/layout'
import { keptOnce, orElse } from '@shared/promises'

/** The engine's public browser module: typed from its declarations (`.engine-types/`, built by
 *  `scripts/engine.ts`), loaded at run time from `public/engine/` (`scripts/build-engine.ts`). */
export type Engine = typeof import('trillion3d')

/** A file the editor itself serves (`public/`), as a full URL, under the base it is served at. */
export const editorUrl = (path: string): string =>
  new URL(`${import.meta.env.BASE_URL}${path}`, location.href).href

const isText = (item: unknown): item is string => typeof item === 'string'

/**
 * The files a folder the editor serves lists in its `files.json` (`scripts/build-engine.ts`,
 * `build-player.ts`, `build-hero.ts`), the list itself left out. Refused when it lists none: the
 * answer the server gave is the reason.
 */
export async function servedFolder(dir: string): Promise<string[]> {
  const response = await fetch(editorUrl(`${dir}/${FILE_LIST}`))
  // The dev server rebuilds a stale player first and says why it could not (`fresh-player.ts`).
  if (response.status >= 500) throw new Error(await response.text())
  if (!response.ok) throw new Error(`${dir}/${FILE_LIST}: HTTP ${response.status}`)
  const listed: unknown = await orElse(response.json(), null)
  if (!Array.isArray(listed) || !listed.every(isText))
    throw new Error(`${dir}/${FILE_LIST} is not a list of files`)
  return listed.filter(name => name !== FILE_LIST)
}

let byName: Fields | null = null
let loaded = false
/** The address the next load reads: the last one asked until one has loaded. */
let asked = ''
let load: (() => Promise<Engine>) | null = null

/**
 * One engine per page, fetched on first use with its fields by name (`fields()`, held for
 * `fieldsByName`): the editor's, or an exported game's beside it — once one has loaded, every call
 * answers it. The family loads with the engine: a scene built without it would draw its saved
 * fields wrong until each actor is edited. A load that failed, either part, is tried again by the
 * next call, at the address that call asks for.
 */
export function loadEngine(url = editorUrl('engine/engine.js')): Promise<Engine> {
  if (!loaded) asked = url
  load ??= keptOnce(async () => {
    const engine: Engine = await import(/* @vite-ignore */ asked)
    byName = await engine.fields()
    loaded = true
    return engine
  })
  return load()
}

/**
 * The engine's fields by name, loaded with it: how a field a form, a file or an agent names is
 * written on a material, a light or a mesh — checked, a colour set in place, refused by name
 * before anything is written.
 */
export function fieldsByName(): Fields {
  if (!byName) throw new Error('The engine is not loaded: its fields by name are not either')
  return byName
}
