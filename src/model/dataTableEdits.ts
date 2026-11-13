import type { AssetKind } from '@shared/domain/assetKind'
import {
  DataColumn,
  type DataColumnType,
  DataRow,
  FRESH_DEFAULT,
  NAME_COLUMN,
  type DataTable,
  type DataValue,
  typeProblem,
} from './dataTable'
import { uniqueName } from './factory'
import { assetKindOf } from './project'

/**
 * The edits of a data table, pure: each returns a new table or refuses with a sentence an agent can
 * act on. The actions (`features/dataTable/actions.ts`) make each one undoable step.
 */

function rowOf(table: DataTable, key: string): DataRow {
  const row = table.rows.find(one => one.name === key)
  if (!row)
    throw new Error(
      `No row "${key}": the table has ${table.rows.map(one => one.name).join(', ') || 'none'}`,
    )
  return row
}

function columnOf(table: DataTable, name: string): DataColumn {
  if (name === NAME_COLUMN)
    throw new Error(
      `${NAME_COLUMN} is the first column, the row's key: rename a row with dataTable.renameRow`,
    )
  const column = table.columns.find(one => one.name === name)
  if (!column)
    throw new Error(
      `No column "${name}": the table has ${table.columns.map(one => one.name).join(', ') || 'only Name'}`,
    )
  return column
}

/** Why `value` cannot stand in `column`: not of its type, or a file of a kind it does not take. */
export function valueProblem(column: DataColumn, value: unknown): string | null {
  const problem = typeProblem(column.type, value)
  if (problem) return problem
  if (column.type !== 'asset' || typeof value !== 'string' || column.accepts.length === 0)
    return null
  const kind = assetKindOf(value)
  return column.accepts.some(one => one === kind)
    ? null
    : `${value} is a ${kind}, and this column takes ${column.accepts.join(', ')}`
}

function checked(column: DataColumn, value: unknown): DataValue {
  const problem = valueProblem(column, value)
  if (problem) throw new Error(`${column.name}: ${problem}`)
  // `as`: `valueProblem` has just read it as a value of this column.
  return value as DataValue
}

function checkedName(name: string): string {
  const read = DataRow.shape.name.safeParse(name)
  if (!read.success) throw new Error(read.error.issues.map(issue => issue.message).join('; '))
  return read.data
}

/** The values given, each checked; one that names no column is refused rather than dropped. */
function checkedValues(table: DataTable, values: Record<string, unknown>) {
  return Object.fromEntries(
    Object.entries(values).map(([name, value]): [string, DataValue] => [
      name,
      checked(columnOf(table, name), value),
    ]),
  )
}

function refuseTakenRow(table: DataTable, name: string): void {
  if (table.rows.some(row => row.name === name)) throw new Error(`A row "${name}" exists already`)
}

/** Every column's value, in the columns' order: the default where `values` names none. */
function completeRow(table: DataTable, name: string, values: Record<string, DataValue>): DataRow {
  return {
    name,
    values: Object.fromEntries(
      table.columns.map((column): [string, DataValue] => [
        column.name,
        Object.hasOwn(values, column.name) ? (values[column.name] ?? null) : column.default,
      ]),
    ),
  }
}

/** A row added at `at`, or last; what it leaves out takes each column's default. */
export function addRow(
  table: DataTable,
  name: string,
  values: Record<string, unknown> = {},
  at: number = table.rows.length,
): DataTable {
  refuseTakenRow(table, checkedName(name))
  const row = completeRow(table, name, checkedValues(table, values))
  return { ...table, rows: [...table.rows.slice(0, at), row, ...table.rows.slice(at)] }
}

/** A copy of the row right after it, under a name of its own. */
export function duplicateRow(table: DataTable, key: string, name: string): DataTable {
  const source = rowOf(table, key)
  return addRow(table, name, source.values, table.rows.indexOf(source) + 1)
}

/** The name a new row takes: `stem`, then `stem 2`, while those are taken. */
export const freeRowName = (table: DataTable, stem: string): string =>
  uniqueName(
    stem,
    table.rows.map(row => row.name),
  )

/** The values of a row of another table that this one can hold, as a copy pasted keeps them. */
export function fittingValues(table: DataTable, values: Record<string, DataValue>) {
  return Object.fromEntries(
    table.columns.flatMap((column): [string, DataValue][] =>
      Object.hasOwn(values, column.name) && valueProblem(column, values[column.name]) === null
        ? [[column.name, values[column.name] ?? null]]
        : [],
    ),
  )
}

/** Values of the row replaced, column by column; the others stay. */
export function setRow(table: DataTable, key: string, values: Record<string, unknown>): DataTable {
  const held = rowOf(table, key)
  const next = { ...held, values: { ...held.values, ...checkedValues(table, values) } }
  return { ...table, rows: table.rows.map(row => (row === held ? next : row)) }
}

export function renameRow(table: DataTable, key: string, name: string): DataTable {
  const held = rowOf(table, key)
  if (name === key) return table
  refuseTakenRow(table, checkedName(name))
  return { ...table, rows: table.rows.map(row => (row === held ? { ...row, name } : row)) }
}

export function removeRow(table: DataTable, key: string): DataTable {
  const held = rowOf(table, key)
  return { ...table, rows: table.rows.filter(row => row !== held) }
}

/** The row moved so it stands at `index`, counted once it has left its place. */
export function moveRow(table: DataTable, key: string, index: number): DataTable {
  const held = rowOf(table, key)
  const rest = table.rows.filter(row => row !== held)
  if (index < 0 || index > rest.length)
    throw new Error(`A row of this table moves to 0 to ${rest.length}: ${index} is out of it`)
  return { ...table, rows: [...rest.slice(0, index), held, ...rest.slice(index)] }
}

/** What a value of another type becomes in a column of `type`; undefined when nothing fits. */
function converted(value: DataValue, type: DataColumnType): DataValue | undefined {
  if (type === 'text') return value === null ? '' : String(value)
  if (type === 'number') {
    if (typeof value === 'number') return value
    if (typeof value === 'boolean') return value ? 1 : 0
    const read = typeof value === 'string' && value.trim() !== '' ? Number(value) : NaN
    return Number.isFinite(read) ? read : undefined
  }
  if (type === 'boolean') {
    if (typeof value === 'boolean') return value
    if (typeof value === 'number') return value !== 0
    if (value === 'true') return true
    return value === 'false' ? false : undefined
  }
  if (type === 'asset') {
    if (value === null || value === '') return null
    return typeof value === 'string' ? value : undefined
  }
  return typeProblem(type, value) === null ? value : undefined
}

/** A column as `DataColumn` reads it, refused in its words. */
function readColumn(fields: { name: string; type: DataColumnType; default: unknown }): DataColumn {
  const wrong = typeProblem(fields.type, fields.default)
  if (wrong) throw new Error(`${fields.name}: its default ${wrong}`)
  const read = DataColumn.safeParse(fields)
  if (!read.success) throw new Error(read.error.issues.map(issue => issue.message).join('; '))
  const problem = valueProblem(read.data, read.data.default)
  if (problem) throw new Error(`${fields.name}: its default ${problem}`)
  return read.data
}

/** A column from what an agent says of it: without a default, its type's own. */
export function newColumn(fields: {
  name: string
  type: DataColumnType
  default?: DataValue
  accepts?: readonly AssetKind[]
}): DataColumn {
  const start = fields.default === undefined ? FRESH_DEFAULT[fields.type] : fields.default
  return readColumn({ ...fields, default: start })
}

/** A column added at the end, every row taking its default. */
export function addColumn(table: DataTable, column: DataColumn): DataTable {
  const read = readColumn(column)
  if (table.columns.some(one => one.name === read.name))
    throw new Error(`A column "${read.name}" exists already`)
  return {
    ...table,
    columns: [...table.columns, read],
    rows: table.rows.map(row => ({
      ...row,
      values: { ...row.values, [read.name]: read.default },
    })),
  }
}

/** What `setColumn` changes; the rest of the column stays. */
export type ColumnPatch = {
  name?: string
  type?: DataColumnType
  default?: DataValue
  accepts?: readonly AssetKind[]
}

/**
 * The column after `patch`. Its default is the one given, refused if it does not fit; else the one
 * it held, converted, or the type's own where that no longer fits.
 */
function patchedColumn(held: DataColumn, patch: ColumnPatch): DataColumn {
  const type = patch.type ?? held.type
  if (patch.accepts && type !== 'asset')
    throw new Error(`${held.name} is a ${type} column: only an asset column accepts asset kinds`)
  const fields = {
    name: patch.name ?? held.name,
    type,
    ...(type === 'asset'
      ? { accepts: patch.accepts ?? (held.type === 'asset' ? held.accepts : []) }
      : {}),
  }
  if (patch.default !== undefined) return readColumn({ ...fields, default: patch.default })
  try {
    return readColumn({ ...fields, default: converted(held.default, type) ?? FRESH_DEFAULT[type] })
  } catch {
    return readColumn({ ...fields, default: FRESH_DEFAULT[type] })
  }
}

/**
 * A column renamed, retyped, given another default or other asset kinds, the rows following: a
 * renamed column keeps its values, a retyped one converts what it can and takes its default for
 * the rest, and an asset column drops the files of a kind it no longer takes.
 */
export function setColumn(table: DataTable, name: string, patch: ColumnPatch): DataTable {
  const held = columnOf(table, name)
  const column = patchedColumn(held, patch)
  if (column.name !== name && table.columns.some(one => one.name === column.name))
    throw new Error(`A column "${column.name}" exists already`)
  const fitted = (value: DataValue): DataValue => {
    const next = converted(value, column.type)
    return next === undefined || valueProblem(column, next) ? column.default : next
  }
  return {
    ...table,
    columns: table.columns.map(one => (one === held ? column : one)),
    rows: table.rows.map(row => ({
      ...row,
      values: Object.fromEntries(
        table.columns.map((one): [string, DataValue] =>
          one === held
            ? [column.name, fitted(row.values[name] ?? null)]
            : [one.name, row.values[one.name] ?? null],
        ),
      ),
    })),
  }
}

/** A column gone, and its value from every row. */
export function removeColumn(table: DataTable, name: string): DataTable {
  if (name === NAME_COLUMN)
    throw new Error(`${NAME_COLUMN} is the first column, the row's key: it cannot be removed`)
  const held = columnOf(table, name)
  return {
    ...table,
    columns: table.columns.filter(column => column !== held),
    rows: table.rows.map(row => ({
      ...row,
      values: Object.fromEntries(Object.entries(row.values).filter(([key]) => key !== name)),
    })),
  }
}
