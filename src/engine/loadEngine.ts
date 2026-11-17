import type { FilmCamera, Fields } from 'trillion3d'
import { FILE_LIST } from '@/features/export/layout'
import { listeners } from '@/helpers/listeners'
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

/** The engine and its fields by name, once loaded. */
let loaded: { engine: Engine; byName: Fields } | null = null
/** A film camera at the engine's defaults, once fetched (`loadFilmCamera`). */
let cine: FilmCamera | null = null
/** The address the next load reads: the last one asked, the editor's own unless one was given. */
let asked = ''

/** The load: one at a time, the address asked last tried after one that failed meanwhile. */
const load = keptOnce(async (): Promise<Engine> => {
  for (;;) {
    const tried = asked
    try {
      const engine: Engine = await import(/* @vite-ignore */ tried)
      loaded = { engine, byName: await engine.fields() }
      return engine
    } catch (error) {
      // Another address asked while this one was read: that one is tried before saying so.
      if (asked === tried) throw error
    }
  }
})

/**
 * One engine per page, fetched on first use with its fields by name (`fields()`, held for
 * `fieldsByName`): the editor's, or an exported game's beside it — once one has loaded, every call
 * answers it. The family loads with the engine: a scene built without it would draw its saved
 * fields wrong until each actor is edited. Its film camera is fetched apart (`loadFilmCamera`). A
 * load that failed, any part, is tried again by the next call, at the address asked last.
 */
export function loadEngine(url?: string): Promise<Engine> {
  if (loaded) return Promise.resolve(loaded.engine)
  // An address given wins over the editor's own, worked out only when none was ever asked: a
  // page that has its engine may have no address of its own (a test).
  if (url) asked = url
  else asked ||= editorUrl('engine/engine.js')
  return load()
}

/** The engine, loaded (`loadEngine`): what a write that needs one of its objects made afresh
 *  reads, after the load. */
export function loadedEngine(): Engine {
  if (!loaded) throw new Error('The engine is not loaded')
  return loaded.engine
}

/** The engine once loaded (`loadEngine`), else null: what waits on it only once it is in. */
export const engineIfLoaded = (): Engine | null => loaded?.engine ?? null

/**
 * The engine's fields by name, loaded with it: how a field a form, a file or an agent names is
 * written on a material, a light, a mesh or an effect pass — checked, a colour set in place,
 * refused by name before anything is written.
 */
export function fieldsByName(): Fields {
  if (!loaded) throw new Error('The engine is not loaded: its fields by name are not either')
  return loaded.byName
}

/** The fetch of the film camera under way or done; none before the first, or after one failed. */
let fetchingCine: Promise<void> | null = null
/** Who reads a lens and waits for the film camera, told once it is in. */
const cineArrival = listeners()

/**
 * Fetches `engine`'s film camera at its defaults (`camera.cine`), once — tried again after a
 * fetch that failed —: what a camera's lens is drawn and read through (`filmCamera`). The engine's
 * animation module holds its code, and the engine cannot refuse it by a world's word: it is asked
 * only for a project that leaves the animation on (`filmCameraFor`) — the editor's open project
 * (`filmCameraAsked`), an exported game's own —, whose export carries that code.
 */
export function loadFilmCamera(engine: Engine): Promise<void> {
  // Rejected, never thrown at the call: an engine without its camera family is a fetch that failed.
  fetchingCine ??= (async () => {
    cine = await engine.camera.cine()
    cineArrival.emit()
  })().catch((error: unknown) => {
    fetchingCine = null
    throw error
  })
  return fetchingCine
}

/**
 * A film camera of the engine's (`camera.cine`) at its defaults, made at once: the engine makes
 * one only asynchronously, its family fetched on first use, and a camera a cut or the game puts on
 * air is never a frame late. One is fetched once (`loadFilmCamera`); each is a copy of it.
 */
export function filmCamera(): FilmCamera {
  if (!cine) throw new Error('The film camera is not loaded: the animation is off, or on its way')
  return cine.clone(false)
}

/** Whether the film camera is in (`loadFilmCamera`): what reads a lens on paper waits for it. */
export const cineLoaded = (): boolean => cine !== null

/** Hears the film camera come in (`cineLoaded` true from then on): what read a lens before it,
 *  without it, reads it again — a panel through `useSyncExternalStore`. */
export const onCineLoaded = cineArrival.on
