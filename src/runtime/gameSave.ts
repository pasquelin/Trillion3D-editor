import type { SavedData } from '@game'
import { z } from 'zod'
import { withoutKey } from '@shared/collections'
import { parsedJson } from '@shared/text'
import { readStoredJson, writeStored } from '@/helpers/storage'
import { JsonValue } from '@/model/level'

/**
 * What a game keeps between its scenes and its visits (`game.saved`): the scripts' values, and,
 * in an exported game, the scene the player stands in and the start they came in by, which the
 * next visit resumes on. Kept in the page's `localStorage`, one entry per project and per host —
 * the editor's Play apart from the exported game, so testing a game in the editor never touches
 * a player's progress, whatever the origin they share.
 */

/** The `localStorage` key of a project's saved game in the editor's Play or the game exported. */
export const gameSaveKey = (projectId: string, host: 'play' | 'game'): string =>
  `trillion3d.save.${host}.${projectId}`

/** The scene a game was in, and the Player Start label it came in by. */
const SavedScene = z.object({ path: z.string().min(1), start: z.string().optional() })
export type SavedScene = z.infer<typeof SavedScene>

const SaveFile = z.object({
  version: z.literal(1),
  values: z.record(z.string(), JsonValue),
  scene: SavedScene.optional(),
})
type SaveFile = z.infer<typeof SaveFile>

const EMPTY: SaveFile = { version: 1, values: {} }

/** A value as JSON keeps it — a copy, so a later change of the script's object is not saved. */
function asJson(value: unknown): JsonValue | undefined {
  try {
    const text = JSON.stringify(value)
    // A JSON text read back is a JSON value.
    return text === undefined ? undefined : (parsedJson(text) as JsonValue)
  } catch {
    // A cycle, a BigInt: nothing JSON keeps.
    return undefined
  }
}

/**
 * The save under `key` as the page holds it, read and checked once — before the game is made, so
 * the scene a visit begins on comes from it (`savedSceneOf`) — and handed to the game, whose save
 * starts from it (`createGameSave`). `unreadable`: something is stored there no save reads.
 */
export type StoredSave = {
  key: string
  file: SaveFile | null
  /** The text stored, as the save would write it: a write of the same is skipped. */
  written: string | null
  unreadable: boolean
}

export function readGameSave(key: string): StoredSave {
  const stored = readStoredJson(key)
  const read = stored === undefined ? null : SaveFile.safeParse(stored)
  return {
    key,
    file: read?.success ? read.data : null,
    written: stored === undefined ? null : JSON.stringify(stored),
    unreadable: read !== null && !read.success,
  }
}

/** The scene the last visit was in, and the start it came in by. */
export const savedSceneOf = (save: StoredSave): SavedScene | null => save.file?.scene ?? null

/**
 * The game's save, from what `stored` read. A change marks it to write; `flush` writes it — at
 * most once a second while a scene plays, and at once on a change of scene, a Stop or the page
 * left (`game.ts`) — and only when its text changed; a write the browser refused stays to write.
 * Without a stored save the values live as long as the game; one the page refuses to write (full,
 * blocked) is said and kept in memory, so the game goes on.
 */
export function createGameSave(stored: StoredSave | null, warn: (text: string) => void) {
  if (stored?.unreadable) warn('The saved game could not be read: it starts again empty')
  const key = stored?.key ?? null
  let file: SaveFile = stored?.file ?? EMPTY
  let written = stored?.written ?? null
  let dirty = false

  const keep = (next: SaveFile) => {
    file = next
    dirty = key !== null
  }

  /** Said once while the browser refuses, again once a write has gone through. */
  let refused = false

  const flush = () => {
    if (!dirty || key === null) return
    const text = file === EMPTY ? null : JSON.stringify(file)
    // Refused, it stays to write: the next flush tries again — a tick, a Stop, a page left.
    if (text !== written && !writeStored(key, text)) {
      if (!refused) warn('The game could not be saved: the browser refused to store it')
      refused = true
      return
    }
    written = text
    dirty = false
    refused = false
  }

  const data: SavedData = {
    get(name) {
      const value = file.values[String(name)]
      return value === undefined ? undefined : structuredClone(value)
    },
    set(name, value) {
      const json = asJson(value)
      if (json === undefined)
        return warn(
          `game.saved.set('${String(name)}'): only JSON values are saved (numbers, text, lists…)`,
        )
      keep({ ...file, values: { ...file.values, [String(name)]: json } })
    },
    delete: name => keep({ ...file, values: withoutKey(file.values, String(name)) }),
    keys: () => Object.keys(file.values),
    clear: () => keep(EMPTY),
  }

  return {
    data,
    setScene: (scene: SavedScene) => keep({ ...file, scene: { ...scene } }),
    /** Forgets everything, and answers how to give it back (`game.newGame()` that fails). */
    forget: () => {
      const before = file
      keep(EMPTY)
      return () => keep(before)
    },
    flush,
  }
}

/** Forgets a project's saved game in the editor's Play (`play.clearSave`). */
export const clearPlaySave = (projectId: string): void =>
  void writeStored(gameSaveKey(projectId, 'play'), null)
