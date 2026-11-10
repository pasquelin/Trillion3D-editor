import { z } from 'zod'
import { Color } from './level'

/**
 * A data table: a project file of named rows and typed columns, which the game reads with
 * `game.data.table`. The first column, `Name`, is always there and holds each row's unique key: it
 * is the row's `name`, never one of `columns`. Every other column has a name, a type and a default.
 * The pure edits are in `dataTableEdits.ts`, CSV in `dataTableCsv.ts`.
 */

export const DATA_TABLE_EXTENSION = '.table.json'
const FORMAT = 'trillion3d.table'

/** The first column's name, in the file, in a CSV and in what a script reads. */
export const NAME_COLUMN = 'Name'

/** The asset kinds an asset column can take; none listed takes every file (`project.ts`). */
export const DataAssetKind = z.enum([
  'level',
  'script',
  'texture',
  'model',
  'audio',
  'video',
  'data',
  'text',
  'gui',
  'inputMap',
  'animationGraph',
  'levelSequence',
  'foliageType',
  'material',
  'particleSystem',
  'dataTable',
  'skybox',
  'hlodLayer',
  'physicsAsset',
  'pawn',
  'other',
])
export type DataAssetKind = z.infer<typeof DataAssetKind>
export const DATA_ASSET_KINDS = DataAssetKind.options

/** What a cell holds; an asset column's is a project path, or null for none. */
export const DataValue = z.union([z.string(), z.number(), z.boolean(), z.null()])
export type DataValue = z.infer<typeof DataValue>

/** No space at its ends and no line break, so it reads the same in a table, a CSV and a script. */
const TIDY_NAME = /^\S(.*\S)?$/
const TIDY_WORDS = 'is not empty, has no space at its ends and no line break'

const RowName = z.string().regex(TIDY_NAME, `a row name ${TIDY_WORDS}`)

const ColumnName = z
  .string()
  .regex(TIDY_NAME, `a column name ${TIDY_WORDS}`)
  // A row is read as an object keyed by its columns: this key would be its prototype instead.
  .refine(name => name !== '__proto__', 'a column cannot be named __proto__')
  .refine(
    name => name !== NAME_COLUMN,
    `${NAME_COLUMN} is the first column, always there: another column takes another name`,
  )

const AssetValue = z.string().min(1).nullable()

export const DataColumnType = z.enum(['text', 'number', 'boolean', 'color', 'asset'])
export type DataColumnType = z.infer<typeof DataColumnType>
export const DATA_COLUMN_TYPES = DataColumnType.options

/** A column: the values its rows may hold, and what a new row starts with. */
export const DataColumn = z.discriminatedUnion('type', [
  z.object({ name: ColumnName, type: z.literal('text'), default: z.string() }),
  z.object({ name: ColumnName, type: z.literal('number'), default: z.number() }),
  z.object({ name: ColumnName, type: z.literal('boolean'), default: z.boolean() }),
  z.object({ name: ColumnName, type: z.literal('color'), default: Color }),
  z.object({
    name: ColumnName,
    type: z.literal('asset'),
    default: AssetValue,
    accepts: z.array(DataAssetKind).default([]),
  }),
])
export type DataColumn = z.infer<typeof DataColumn>

/** A row: its key, and its value for each column. */
export const DataRow = z.object({
  name: RowName,
  values: z.record(z.string(), DataValue),
})
export type DataRow = z.infer<typeof DataRow>

/** What each type holds, the one check a value of a column goes through. */
const VALUE_OF: Record<DataColumnType, z.ZodType<DataValue>> = {
  text: z.string(),
  number: z.number(),
  boolean: z.boolean(),
  color: Color,
  asset: AssetValue,
}

/** What a column of each type starts with when nobody says. */
export const FRESH_DEFAULT: Record<DataColumnType, DataValue> = {
  text: '',
  number: 0,
  boolean: false,
  color: '#ffffff',
  asset: null,
}

/** Why `value` cannot stand in a column of `type`, or null when it can. */
export const typeProblem = (type: DataColumnType, value: unknown): string | null =>
  VALUE_OF[type].safeParse(value).success ? null : `${JSON.stringify(value)} is not a ${type}`

/** Where the same name stands twice, said once. */
function doubled(names: readonly string[]): string[] {
  return [...new Set(names.filter((name, at) => names.indexOf(name) !== at))]
}

/** The file's shape, every row's values left open: what an agent hands and `dataTableOf` reads. */
export const DataTableInput = z.object({
  format: z.literal(FORMAT),
  version: z.literal(1),
  columns: z.array(DataColumn),
  rows: z.array(DataRow),
})

/** A whole table: every name once, every row holding exactly its columns, each of its type. */
export const DataTable = DataTableInput.superRefine((table, context) => {
  const issue = (message: string) => context.addIssue({ code: 'custom', message })
  for (const name of doubled(table.columns.map(column => column.name)))
    issue(`Two columns are named "${name}"`)
  for (const name of doubled(table.rows.map(row => row.name))) issue(`Two rows are named "${name}"`)
  const types = new Map(table.columns.map(column => [column.name, column.type]))
  for (const row of table.rows) {
    for (const column of table.columns) {
      if (!Object.hasOwn(row.values, column.name))
        issue(`Row "${row.name}" has no value for ${column.name}`)
      else {
        const problem = typeProblem(column.type, row.values[column.name])
        if (problem) issue(`Row "${row.name}", column ${column.name}: ${problem}`)
      }
    }
    for (const name of Object.keys(row.values))
      if (!types.has(name)) issue(`Row "${row.name}" has a value for no column: ${name}`)
  }
})
export type DataTable = z.infer<typeof DataTable>

export const emptyDataTable = (columns: DataColumn[] = [], rows: DataRow[] = []): DataTable => ({
  format: FORMAT,
  version: 1,
  columns,
  rows,
})

/** A row's values in the order of the columns: a column it does not name takes the default. */
function withDefaults(columns: readonly DataColumn[], row: DataRow): DataRow {
  const own = columns.map(column => column.name)
  const rest = Object.keys(row.values).filter(name => !own.includes(name))
  const values = Object.fromEntries([
    ...columns.map((column): [string, DataValue] => [
      column.name,
      Object.hasOwn(row.values, column.name) ? (row.values[column.name] ?? null) : column.default,
    ]),
    ...rest.map((name): [string, DataValue] => [name, row.values[name] ?? null]),
  ])
  return { ...row, values }
}

/**
 * A file's contents, or what an agent hands, read as a table: a value left out takes its column's
 * default, and anything else off is refused with the format's own words.
 */
export function dataTableOf(value: unknown): DataTable {
  const shape = DataTableInput.safeParse(value)
  if (!shape.success) throw new Error(z.prettifyError(shape.error))
  const read = DataTable.safeParse({
    ...shape.data,
    rows: shape.data.rows.map(row => withDefaults(shape.data.columns, row)),
  })
  if (!read.success) throw new Error(z.prettifyError(read.error))
  return read.data
}

/** A row as a script reads it: its key under `Name`, then a field per column. */
export const rowRecord = (row: DataRow): Record<string, DataValue> & { Name: string } =>
  // `as`: no column is named `Name` (`ColumnName`), so the spread leaves the key standing.
  ({ [NAME_COLUMN]: row.name, ...row.values }) as Record<string, DataValue> & { Name: string }
