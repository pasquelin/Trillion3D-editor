import { FILE_LIST } from '@/features/export/layout'
import { orElse } from '@shared/promises'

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

let loading: Promise<Engine> | null = null

/** One engine per page, fetched on first use: the editor's, or an exported game's beside it. */
export function loadEngine(url = editorUrl('engine/engine.js')): Promise<Engine> {
  loading ??= import(/* @vite-ignore */ url)
  return loading
}
