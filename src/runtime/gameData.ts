import type { DataTableHandle, GameData } from '@game'
import { DATA_TABLE_EXTENSION, dataTableOf, rowRecord } from '@/model/dataTable'
import { assetKindOf, DATA_FOLDER } from '@/model/project'
import { isUnder } from '@shared/domain/folder'
import { folderForRole, type RoleFolders } from '@shared/domain/folderRole'
import { messageOf } from '@shared/guards'
import { basename, normalizePath } from '@/vfs/types'
import type { DocumentSource } from './build'

/**
 * `game.data`: what a game's data tables and plain JSON files hold, read once before its scripts
 * start and answered synchronously from then on. Frozen all the way down: a script reads them, and
 * a value it changed would still be changed on the level's next run.
 */

/** A plain JSON file a game reads with `game.data.json`: in the folder of the `data` role. */
export const isGameDataFile = (path: string, roles: RoleFolders): boolean =>
  assetKindOf(path) === 'data' && isUnder(path, folderForRole('data', roles))

type LoadedData = {
  tables: ReadonlyMap<string, DataTableHandle>
  files: ReadonlyMap<string, unknown>
}

function frozen<T>(value: T): T {
  if (typeof value !== 'object' || value === null || Object.isFrozen(value)) return value
  for (const inner of Object.values(value)) frozen(inner)
  return Object.freeze(value)
}

function handleOf(value: unknown): DataTableHandle {
  const table = dataTableOf(value)
  const rows = frozen(table.rows.map(rowRecord))
  const keys = frozen(table.rows.map(row => row.name))
  // Built once: a script reads a row each frame.
  const byKey = new Map(rows.map(row => [row.Name, row]))
  return frozen({
    rows: () => rows,
    row: key => byKey.get(String(key)),
    keys: () => keys,
  })
}

/** Each file `source` lists, as `read` makes it; one that fails is said and left out. */
async function readAll<T>(
  source: DocumentSource | undefined,
  noun: string,
  read: (value: unknown) => T,
  warn: (text: string) => void,
): Promise<ReadonlyMap<string, T>> {
  if (!source) return new Map()
  const paths = await source.list().catch(error => {
    warn(`The ${noun}s could not be listed: ${messageOf(error)}`)
    return []
  })
  const entries = await Promise.all(
    paths.map(async (path): Promise<[string, T][]> => {
      try {
        return [[path, read(await source.read(path))]]
      } catch (error) {
        warn(`${path} is not a ${noun} the game can read: ${messageOf(error)}`)
        return []
      }
    }),
  )
  return new Map(entries.flat())
}

/** Every data table and plain JSON file of the game, read before its scripts start. */
export async function loadGameData(
  tables: DocumentSource | undefined,
  files: DocumentSource | undefined,
  warn: (text: string) => void,
): Promise<LoadedData> {
  const [readTables, readFiles] = await Promise.all([
    readAll(tables, 'data table', handleOf, warn),
    readAll(files, 'JSON file', frozen, warn),
  ])
  return { tables: readTables, files: readFiles }
}

/**
 * A name, a file name or a project path, to what it means: the data folder's first (`game.ui`).
 * The names are indexed once, a script asking each frame.
 */
function finder<T>(held: ReadonlyMap<string, T>, extension: string) {
  const stem = (folded: string) =>
    folded.endsWith(extension) ? folded.slice(0, -extension.length) : folded
  const inData = (path: string) => path.startsWith(`${DATA_FOLDER}/`)
  const named = new Map<string, string>()
  for (const path of held.keys()) {
    const name = stem(basename(path).toLowerCase())
    const first = named.get(name)
    if (first === undefined || (inData(path) && !inData(first))) named.set(name, path)
  }
  return (name: string): T | undefined => {
    const clean = normalizePath(String(name))
    if (held.has(clean)) return held.get(clean)
    const path = named.get(stem(clean.toLowerCase()))
    return path === undefined ? undefined : held.get(path)
  }
}

/** What a game holds before its data is read, and what one with none holds for good. */
export const NO_GAME_DATA: GameData = { table: () => undefined, json: () => undefined }

export function createGameData({ tables, files }: LoadedData): GameData {
  return frozen({
    table: finder(tables, DATA_TABLE_EXTENSION),
    json: finder(files, '.json'),
  })
}
