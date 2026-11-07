import { z } from 'zod'
import { UNNAMED } from '@/features/library/templateWords'
import { defineAction, type ActionDef } from '@/core/actions/registry'
import { fileFamily } from '@/features/document/fileDocumentFamily'
import {
  DATA_TABLE_EXTENSION,
  DataAssetKind,
  DataColumnType,
  DataTable,
  DataTableInput,
  DataValue,
  dataTableOf,
  NAME_COLUMN,
} from '@/model/dataTable'
import { importCsv, tableToCsv } from '@/model/dataTableCsv'
import {
  addColumn,
  addRow,
  duplicateRow,
  freeRowName,
  moveRow,
  newColumn,
  removeColumn,
  removeRow,
  renameRow,
  setColumn,
  setRow,
} from '@/model/dataTableEdits'
import { DATA_TABLE_TEMPLATES, DataTableTemplate } from '@/model/dataTableTemplates'
import { DATA_FOLDER } from '@/model/project'
import { noProject, projectFs } from '@/stores/project'
import { normalizePath, readText } from '@/vfs/types'
import { createDataTableFile } from './createDataTable'
import { dataTableDocuments } from './dataTableDocuments'
import { followRename, pickRow } from './dataTableEditor'

/**
 * The data table editor as agents drive it: rows and typed columns, each an undoable step of that
 * file, CSV both ways, saved by `dataTable.save`. Scripts read the tables with `game.data`.
 */

const FORMAT_HINT = `A data table is a ${DATA_TABLE_EXTENSION} (JSON) a script reads with game.data.table(name): { format: "trillion3d.table", version: 1, columns: [{ name, type: "text" | "number" | "boolean" | "color" | "asset", default, accepts? }], rows: [{ name, values: { <column>: value } }] }. ${NAME_COLUMN} is the first column, always there, never in columns: it holds each row's unique name, its key. A color is "#rrggbb"; an asset is a project path or null, and accepts lists the asset kinds its column takes (texture, model, audio, material…; empty: any file).`

const PATH = z
  .string()
  .optional()
  .describe(
    `The data table, a ${DATA_TABLE_EXTENSION} project path such as "Data/Items.table.json". Default: the table whose tab is in front.`,
  )
const KEY = z.string().min(1).describe(`The row, by its name (the ${NAME_COLUMN} column)`)
const COLUMN = z.string().min(1).describe('The column, by its name (dataTable.get lists them)')
const VALUES = z.record(z.string(), DataValue).describe('Column name → value of its type')

const family = fileFamily({
  kind: 'dataTable',
  documents: dataTableDocuments,
  schema: DataTable,
  extension: DATA_TABLE_EXTENSION,
  noun: 'data table',
})

const answer = (path: string) => ({ ...family.held(path), table: family.value(path) })

/** One checked, undoable step of the file, answered with the table as held. */
async function step(path: string | undefined, change: (table: DataTable) => DataTable) {
  return answer(await family.edit(path, table => family.checked(change(table))))
}

const READ_ACTIONS: ActionDef[] = [
  defineAction({
    name: 'dataTable.list',
    title: 'actions.dataTable.list',
    description: `Lists the data tables (${DATA_TABLE_EXTENSION}) of the project: path, column names and types, how many rows, whether a tab holds unsaved changes. Also the templates dataTable.create takes.`,
    input: z.object({}),
    risk: 'read',
    unavailable: noProject,
    run: async () => ({
      tables: await family.list(table => ({
        columns: table.columns.map(({ name, type }) => ({ name, type })),
        rows: table.rows.length,
      })),
      templates: DATA_TABLE_TEMPLATES,
    }),
  }),
  defineAction({
    name: 'dataTable.get',
    title: 'actions.dataTable.get',
    description: `Reads a data table as the editor holds it (unsaved edits included): the table, whether it is dirty, and the problem a save would report. ${FORMAT_HINT}`,
    input: z.object({ path: PATH }),
    risk: 'read',
    unavailable: noProject,
    run: async ({ path }) => answer(await family.target(path, false)),
  }),
]

const EDIT_ACTIONS: ActionDef[] = [
  defineAction({
    name: 'dataTable.create',
    title: 'actions.dataTable.create',
    description: `Creates a data table from a template in <name>${DATA_TABLE_EXTENSION} of the data role's folder (${DATA_FOLDER} by default, found by its role marker, laid down if missing) or of folder, opens it and returns its path and table. Templates: empty (no column, no row), items (Description, Price, Stackable, Tint, Icon; three rows), enemies (Health, Speed, Damage, Boss, Tint, Model; three rows). ${FORMAT_HINT}`,
    input: z.object({
      template: DataTableTemplate.default('empty'),
      name: z
        .string()
        .min(1)
        .optional()
        .describe(`File name without extension, e.g. "Items". ${UNNAMED}`),
      folder: z.string().optional().describe(`Project folder; default "${DATA_FOLDER}"`),
      open: z.boolean().default(true),
    }),
    risk: 'files',
    unavailable: noProject,
    run: async ({ template, name, folder, open }) => {
      const { path, table } = await createDataTableFile({ template, name, folder })
      if (open) family.open(path)
      return { path, table }
    },
  }),
  defineAction({
    name: 'dataTable.set',
    title: 'actions.dataTable.set',
    description: `Replaces a data table whole with the one given (one undoable step; save with dataTable.save). A value a row leaves out takes its column's default. Refused when a name stands twice, when a value is not of its column's type or names no column. A file that did not parse is written at once instead. ${FORMAT_HINT}`,
    input: z.object({ path: z.string().min(1), table: DataTableInput }),
    risk: 'edit',
    unavailable: noProject,
    run: async ({ path, table }) => {
      const whole = dataTableOf(table)
      return { ...(await family.replace(path, whole)), table: whole }
    },
  }),
  defineAction({
    name: 'dataTable.addRow',
    title: 'actions.dataTable.addRow',
    description: `Adds a row to a data table and picks it: a copy of the row copyOf right after it, or a new one, last unless at says where, its values starting from each column's default. Without name it takes a free one. Refused when the name is taken or a value is not of its column's type. Returns the table. One undoable step.`,
    input: z.object({
      path: PATH,
      name: z.string().min(1).optional().describe(`Its key, unique in the ${NAME_COLUMN} column`),
      values: VALUES.optional(),
      copyOf: z.string().min(1).optional().describe('The row to duplicate, by its name'),
      at: z.number().int().min(0).optional().describe('Its 0-based place among the rows'),
    }),
    risk: 'edit',
    unavailable: noProject,
    run: async ({ path, name, values, copyOf, at }) => {
      let row = name ?? ''
      // Named inside the step: `family.edit` reads back the text typed first, which may hold a row.
      const done = await step(path, table => {
        row = name ?? freeRowName(table, copyOf ?? 'Row')
        if (!copyOf) return addRow(table, row, values, at)
        const copied = duplicateRow(table, copyOf, row)
        return values ? setRow(copied, row, values) : copied
      })
      pickRow(done.path, row)
      return { ...done, row }
    },
  }),
  defineAction({
    name: 'dataTable.setRow',
    title: 'actions.dataTable.setRow',
    description: `Sets values of a row, column by column; the others stay. Refused when a value is not of its column's type or names no column (the row's key changes with dataTable.renameRow). One undoable step.`,
    input: z.object({ path: PATH, key: KEY, values: VALUES }),
    risk: 'edit',
    unavailable: noProject,
    run: async ({ path, key, values }) => step(path, table => setRow(table, key, values)),
  }),
  defineAction({
    name: 'dataTable.renameRow',
    title: 'actions.dataTable.renameRow',
    description: `Renames a row, its key in the ${NAME_COLUMN} column. Refused when the new name is taken or empty. One undoable step.`,
    input: z.object({ path: PATH, key: KEY, name: z.string() }),
    risk: 'edit',
    unavailable: noProject,
    run: async ({ path, key, name }) => {
      const done = await step(path, table => renameRow(table, key, name))
      followRename(done.path, key, name)
      return done
    },
  }),
  defineAction({
    name: 'dataTable.removeRow',
    title: 'actions.dataTable.removeRow',
    description: 'Removes a row of a data table. One undoable step.',
    input: z.object({ path: PATH, key: KEY }),
    risk: 'edit',
    unavailable: noProject,
    run: async ({ path, key }) => step(path, table => removeRow(table, key)),
  }),
  defineAction({
    name: 'dataTable.moveRow',
    title: 'actions.dataTable.moveRow',
    description:
      'Moves a row so it stands at index among the others, 0 first: the order rows() and keys() read. Refused past the last place. One undoable step.',
    input: z.object({ path: PATH, key: KEY, index: z.number().int().min(0) }),
    risk: 'edit',
    unavailable: noProject,
    run: async ({ path, key, index }) => step(path, table => moveRow(table, key, index)),
  }),
  defineAction({
    name: 'dataTable.addColumn',
    title: 'actions.dataTable.addColumn',
    description: `Adds a column at the end of a data table: every row takes its default (the type's own when none is given: "", 0, false, "#ffffff", null). Refused when the name is taken or is ${NAME_COLUMN}, or when the default is not of its type. One undoable step. ${FORMAT_HINT}`,
    input: z.object({
      path: PATH,
      column: z.object({
        name: z.string(),
        type: DataColumnType,
        default: DataValue.optional(),
        accepts: z.array(DataAssetKind).optional().describe('Asset column: the kinds it takes'),
      }),
    }),
    risk: 'edit',
    unavailable: noProject,
    run: async ({ path, column }) => step(path, table => addColumn(table, newColumn(column))),
  }),
  defineAction({
    name: 'dataTable.setColumn',
    title: 'actions.dataTable.setColumn',
    description: `Changes a column: patch names any of name, type, default, accepts. Renamed, the rows keep their values. Retyped, the rows keep what converts (text "12" to number 12) and take the default for the rest, and the default follows unless a new one is given. An asset column given other kinds drops the files of a kind it no longer takes. Refused for ${NAME_COLUMN}, for a name taken, and for a default not of the type. One undoable step.`,
    input: z.object({
      path: PATH,
      name: COLUMN,
      patch: z.object({
        name: z.string().optional(),
        type: DataColumnType.optional(),
        default: DataValue.optional(),
        accepts: z.array(DataAssetKind).optional(),
      }),
    }),
    risk: 'edit',
    unavailable: noProject,
    run: async ({ path, name, patch }) => step(path, table => setColumn(table, name, patch)),
  }),
  defineAction({
    name: 'dataTable.removeColumn',
    title: 'actions.dataTable.removeColumn',
    description: `Removes a column and its value from every row. Refused for ${NAME_COLUMN}, which every table keeps. One undoable step.`,
    input: z.object({ path: PATH, name: COLUMN }),
    risk: 'edit',
    unavailable: noProject,
    run: async ({ path, name }) => step(path, table => removeColumn(table, name)),
  }),
  defineAction({
    name: 'dataTable.importCsv',
    title: 'actions.dataTable.importCsv',
    description: `Replaces the rows of a data table with those of a CSV, given as text (csv) or as a project file (from); its columns do not change. The first line holds the column names, in any order, ${NAME_COLUMN} among them. An empty cell is an empty text or no asset, and elsewhere the column's default. Refused, nothing imported, with an unknown or a missing column (it says which, without guessing), a key doubled or empty, a line of another length, or a cell not of its column's type (it says which line and column). One undoable step.`,
    input: z.object({
      path: PATH,
      csv: z.string().optional().describe('The CSV text'),
      from: z.string().min(1).optional().describe('A project file, such as "Data/Items.csv"'),
    }),
    risk: 'edit',
    unavailable: noProject,
    run: async ({ path, csv, from }) => {
      if ((csv === undefined) === (from === undefined))
        throw new Error('Give the CSV as csv or from, one of them')
      const text = csv ?? (await readText(projectFs(), normalizePath(from ?? '')))
      return step(path, table => importCsv(table, text))
    },
  }),
  defineAction({
    name: 'dataTable.exportCsv',
    title: 'actions.dataTable.exportCsv',
    description: `Answers a data table as CSV text, unsaved edits included: the first line holds ${NAME_COLUMN} and the column names, ${NAME_COLUMN} holds the keys, an asset with none is an empty cell. With to, also writes it to that new project file; refused when to is not a .csv or already exists, since nothing here overwrites a file.`,
    input: z.object({
      path: PATH,
      to: z.string().min(1).optional().describe('A new project file, such as "Data/Items.csv"'),
    }),
    risk: 'files',
    unavailable: noProject,
    run: async ({ path, to }) => {
      const at = await family.target(path, false)
      const csv = tableToCsv(family.value(at))
      if (to === undefined) return { path: at, csv }
      const target = normalizePath(to)
      if (!target.toLowerCase().endsWith('.csv')) throw new Error(`${target} is not a .csv file`)
      if (await projectFs().stat(target)) throw new Error(`${target} exists already`)
      await projectFs().write(target, csv)
      return { path: at, csv, written: target }
    },
  }),
  ...family.historyActions({
    path: PATH,
    save: `Writes a data table to its ${DATA_TABLE_EXTENSION}. Refused, with the reason, when the table (or the JSON typed in its tab) does not pass the format.`,
    undo: 'Undoes the last edit of a data table (its own history, apart from the scene).',
    redo: 'Redoes the last undone edit of a data table.',
  }),
]

export const DATA_TABLE_ACTIONS: ActionDef[] = [...READ_ACTIONS, ...EDIT_ACTIONS]
