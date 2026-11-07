import { DataRow, NAME_COLUMN, type DataColumn, type DataTable, type DataValue } from './dataTable'
import { valueProblem } from './dataTableEdits'

/**
 * A data table as CSV, both ways: the first line holds the column names, the `Name` column the
 * keys. An import never guesses: a column it does not know or does not find is reported by name,
 * and a cell that does not read by its line and column.
 */

type CsvRecord = { line: number; cells: string[] }

/**
 * The records of a CSV (RFC 4180), each with the line it starts on: quoted cells may hold commas,
 * line breaks and doubled quotes. A line with nothing on it is no record.
 */
export function parseCsv(text: string): CsvRecord[] {
  const records: CsvRecord[] = []
  // A spreadsheet's export starts with a byte order mark, which would stick to the first name.
  const input = text.startsWith('﻿') ? text.slice(1) : text
  let cell = ''
  let cells: string[] = []
  let line = 1
  let start = 1
  let quoted = false
  let closed = false
  const endCell = () => {
    cells.push(cell)
    cell = ''
    closed = false
  }
  const endRecord = () => {
    endCell()
    if (cells.length > 1 || cells[0] !== '') records.push({ line: start, cells })
    cells = []
  }
  for (let at = 0; at < input.length; at++) {
    const char = input[at]
    if (quoted) {
      if (char === '"' && input[at + 1] === '"') {
        cell += '"'
        at++
      } else if (char === '"') {
        quoted = false
        closed = true
      } else {
        if (char === '\n') line++
        cell += char
      }
      continue
    }
    if (char === ',') endCell()
    else if (char === '\n' || (char === '\r' && input[at + 1] === '\n')) {
      if (char === '\r') at++
      endRecord()
      line++
      start = line
    } else if (char === '"' && cell === '' && !closed) quoted = true
    else if (closed) throw new Error(`Line ${line}: text follows a closing quote`)
    else cell += char
  }
  if (quoted) throw new Error(`Line ${start}: a quote is never closed`)
  endRecord()
  return records
}

const quotedCell = (cell: string): string =>
  /[",\r\n]|^\s|\s$/.test(cell) ? `"${cell.replaceAll('"', '""')}"` : cell

const cellOf = (value: DataValue): string => (value === null ? '' : String(value))

/** The table as CSV text, `Name` first, then the columns in their order. */
export function tableToCsv(table: DataTable): string {
  const names = table.columns.map(column => column.name)
  const lines = [
    [NAME_COLUMN, ...names],
    ...table.rows.map(row => [row.name, ...names.map(name => cellOf(row.values[name] ?? null))]),
  ]
  return `${lines.map(cells => cells.map(quotedCell).join(',')).join('\n')}\n`
}

/** Refused, saying which, unless the header names exactly `Name` and the table's columns. */
function checkHeader(table: DataTable, header: readonly string[]): void {
  const twice = header.filter((name, at) => header.indexOf(name) !== at)
  if (twice.length) throw new Error(`The CSV names ${[...new Set(twice)].join(', ')} twice`)
  const known = [NAME_COLUMN, ...table.columns.map(column => column.name)]
  const unknown = header.filter(name => !known.includes(name))
  const missing = known.filter(name => !header.includes(name))
  if (!unknown.length && !missing.length) return
  const said = [
    ...(unknown.length ? [`unknown columns: ${unknown.join(', ')}`] : []),
    ...(missing.length ? [`missing columns: ${missing.join(', ')}`] : []),
  ]
  throw new Error(`The CSV does not match the table: ${said.join('; ')}. Nothing was imported.`)
}

/**
 * A cell as its column reads it. An empty cell is an empty text and no asset, which is what an
 * export wrote for them, and elsewhere the column's default.
 */
function cellValue(column: DataColumn, cell: string): unknown {
  if (column.type === 'text') return cell
  if (cell === '') return column.type === 'asset' ? null : column.default
  if (column.type === 'number') {
    const read = cell.trim() === '' ? NaN : Number(cell)
    return Number.isFinite(read) ? read : cell
  }
  if (column.type === 'boolean') {
    const word = cell.toLowerCase()
    return word === 'true' ? true : word === 'false' ? false : cell
  }
  return cell
}

/** The rows a CSV holds for this table, or the first thing wrong with it. */
function rowsFromCsv(table: DataTable, text: string): DataRow[] {
  const [head, ...records] = parseCsv(text)
  if (!head) throw new Error('The CSV is empty: its first line holds the column names')
  checkHeader(table, head.cells)
  const keyAt = head.cells.indexOf(NAME_COLUMN)
  const seen = new Map<string, number>()
  return records.map(({ line, cells }) => {
    if (cells.length !== head.cells.length)
      throw new Error(`Line ${line} has ${cells.length} cells, the header ${head.cells.length}`)
    const name = cells[keyAt] ?? ''
    const read = DataRow.shape.name.safeParse(name)
    if (!read.success)
      throw new Error(`Line ${line}, ${NAME_COLUMN}: ${read.error.issues[0]?.message}`)
    const first = seen.get(name)
    if (first !== undefined)
      throw new Error(`Line ${line}: a row "${name}" stands on line ${first} already`)
    seen.set(name, line)
    const values = table.columns.map((column): [string, DataValue] => {
      const cell = cells[head.cells.indexOf(column.name)] ?? ''
      const value = cellValue(column, cell)
      const problem = valueProblem(column, value)
      if (problem) throw new Error(`Line ${line}, column ${column.name}: ${problem}`)
      // `as`: `valueProblem` has just read it as a value of this column.
      return [column.name, value as DataValue]
    })
    return { name, values: Object.fromEntries(values) }
  })
}

/** The table's rows replaced by the CSV's, its columns untouched. */
export function importCsv(table: DataTable, text: string): DataTable {
  return { ...table, rows: rowsFromCsv(table, text) }
}
