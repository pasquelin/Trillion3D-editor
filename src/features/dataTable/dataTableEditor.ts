import { create } from 'zustand'
import type { DataRow, DataTable } from '@/model/dataTable'

/** Which row of each open table Details edits, by path: the one picked in its table. */
const usePickedRows = create<Record<string, string>>(() => ({}))

export function pickRow(path: string, key: string): void {
  usePickedRows.setState({ [path]: key })
}

/** A row renamed stays picked; another one's rename leaves the pick where it is. */
export function followRename(path: string, from: string, to: string): void {
  if (usePickedRows.getState()[path] === from) pickRow(path, to)
}

const pickedOf = (rows: readonly DataRow[], picked: string | undefined): DataRow | null =>
  rows.find(row => row.name === picked) ?? rows[0] ?? null

/** The row Details edits: the one picked while it still exists, else the first. */
export const pickedRowOf = (path: string, table: DataTable): DataRow | null =>
  pickedOf(table.rows, usePickedRows.getState()[path])

/** The row a click picked, while it still exists: no fallback, for what destroys or copies a row. */
export const chosenRowOf = (path: string, table: DataTable): DataRow | null =>
  table.rows.find(row => row.name === usePickedRows.getState()[path]) ?? null

/** `chosenRowOf`, for a view: redrawn when the pick changes. */
export function useChosenRow(path: string, rows: readonly DataRow[]): DataRow | null {
  const picked = usePickedRows(state => state[path])
  return rows.find(row => row.name === picked) ?? null
}

export function usePickedRow(path: string, rows: readonly DataRow[]): DataRow | null {
  return pickedOf(
    rows,
    usePickedRows(state => state[path]),
  )
}

/** A row copied, keeping its values by column name: pasted into any table, what fits is kept. */
export const useRowClipboard = create<{ row: DataRow | null }>(() => ({ row: null }))
