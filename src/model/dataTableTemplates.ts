import { z } from 'zod'
import { emptyDataTable, type DataColumn, type DataTable, type DataValue } from './dataTable'

/** What a new data table opens on, from the « Nouveau… » window or `dataTable.create`. */
export const DataTableTemplate = z.enum(['empty', 'items', 'enemies'])
export type DataTableTemplate = z.infer<typeof DataTableTemplate>
export const DATA_TABLE_TEMPLATES: readonly DataTableTemplate[] = DataTableTemplate.options

/** A table from its columns and, per row, its name and a value per column in their order. */
function table(columns: DataColumn[], rows: [string, ...DataValue[]][]): DataTable {
  return emptyDataTable(
    columns,
    rows.map(([name, ...cells]) => ({
      name,
      values: Object.fromEntries(columns.map((column, at) => [column.name, cells[at] ?? null])),
    })),
  )
}

const ITEMS: DataColumn[] = [
  { name: 'Description', type: 'text', default: '' },
  { name: 'Price', type: 'number', default: 0 },
  { name: 'Stackable', type: 'boolean', default: false },
  { name: 'Tint', type: 'color', default: '#ffffff' },
  { name: 'Icon', type: 'asset', default: null, accepts: ['texture'] },
]

const ENEMIES: DataColumn[] = [
  { name: 'Health', type: 'number', default: 100 },
  { name: 'Speed', type: 'number', default: 1 },
  { name: 'Damage', type: 'number', default: 10 },
  { name: 'Boss', type: 'boolean', default: false },
  { name: 'Tint', type: 'color', default: '#ffffff' },
  { name: 'Model', type: 'asset', default: null, accepts: ['model'] },
]

const TEMPLATES: Record<DataTableTemplate, DataTable> = {
  empty: emptyDataTable(),
  items: table(ITEMS, [
    ['Sword', 'A plain iron sword', 120, false, '#c8ccd4', null],
    ['Potion', 'Gives back a little health', 25, true, '#e0483e', null],
    ['Key', 'Opens one door', 0, false, '#e8c547', null],
  ]),
  enemies: table(ENEMIES, [
    ['Slime', 30, 0.8, 5, false, '#6fce6f', null],
    ['Goblin', 80, 1.6, 12, false, '#8aa04a', null],
    ['Dragon', 1200, 2.4, 60, true, '#c8402a', null],
  ]),
}

/** A fresh copy of the template's table: nothing shared with the next one made. */
export const dataTableTemplate = (template: DataTableTemplate): DataTable =>
  structuredClone(TEMPLATES[template])
