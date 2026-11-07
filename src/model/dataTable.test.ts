import { describe, expect, it } from 'vitest'
import { KIND_ICON } from '@/features/content/kindStyle'
import {
  DATA_ASSET_KINDS,
  DataTable,
  dataTableOf,
  emptyDataTable,
  rowRecord,
  type DataColumn,
} from './dataTable'
import {
  addColumn,
  addRow,
  duplicateRow,
  fittingValues,
  moveRow,
  removeColumn,
  removeRow,
  renameRow,
  setColumn,
  setRow,
} from './dataTableEdits'
import { assetKindOf } from './project'
import { dataTableTemplate, DATA_TABLE_TEMPLATES } from './dataTableTemplates'

const COLUMNS: DataColumn[] = [
  { name: 'Label', type: 'text', default: 'none' },
  { name: 'Price', type: 'number', default: 5 },
  { name: 'Rare', type: 'boolean', default: false },
  { name: 'Tint', type: 'color', default: '#112233' },
  { name: 'Icon', type: 'asset', default: null, accepts: ['texture'] },
]

const table = (): DataTable =>
  addRow(addRow(emptyDataTable(COLUMNS), 'Sword', { Price: 10, Rare: true }), 'Key')

const values = (from: DataTable, key: string) => from.rows.find(row => row.name === key)?.values

describe('a data table file', () => {
  it('is a .table.json, of its own kind, and a plain .json stays data', () => {
    expect(assetKindOf('Data/Items.table.json')).toBe('dataTable')
    expect(assetKindOf('Data/Items.json')).toBe('data')
  })

  it('accepts exactly the asset kinds a project file can be', () => {
    expect([...DATA_ASSET_KINDS].sort()).toEqual(Object.keys(KIND_ICON).sort())
  })

  it('fills a value a file leaves out with its column’s default', () => {
    const read = dataTableOf({ ...emptyDataTable(COLUMNS), rows: [{ name: 'A', values: {} }] })
    expect(read.rows[0]?.values).toEqual({
      Label: 'none',
      Price: 5,
      Rare: false,
      Tint: '#112233',
      Icon: null,
    })
  })

  it.each([
    ['two rows of one name', { rows: [row('A'), row('A')] }, /Two rows are named "A"/],
    [
      'two columns of one name',
      {
        columns: [
          { name: 'X', type: 'number', default: 0 },
          { name: 'X', type: 'text', default: '' },
        ],
      },
      /Two columns are named "X"/,
    ],
    ['a column named Name', { columns: [{ name: 'Name', type: 'text', default: '' }] }, /Name/],
    [
      'a value of the wrong type',
      {
        columns: [{ name: 'X', type: 'number', default: 0 }],
        rows: [{ name: 'A', values: { X: 'ten' } }],
      },
      /"ten" is not a number/,
    ],
    ['a value of no column', { rows: [{ name: 'A', values: { Y: 1 } }] }, /no column: Y/],
    ['a default of the wrong type', { columns: [badDefault()] }, /default/],
    ['another format', { format: 'x' }, /format/],
  ])('refuses %s', (_case, patch, reason) => {
    expect(() => dataTableOf({ ...emptyDataTable(), ...patch })).toThrow(reason)
  })

  it('reads a row for a script: its key under Name, then a field per column', () => {
    expect(rowRecord({ name: 'A', values: { X: 1 } })).toEqual({ Name: 'A', X: 1 })
  })

  it.each(DATA_TABLE_TEMPLATES)('template %s reads, and shares nothing with the next', name => {
    const first = dataTableTemplate(name)
    expect(dataTableOf(first)).toEqual(first)
    expect(dataTableTemplate(name)).not.toBe(first)
  })
})

function row(name: string) {
  return { name, values: {} }
}

function badDefault() {
  return { name: 'X', type: 'number', default: 'ten' }
}

describe('a column named as what every object inherits', () => {
  const INHERITED = ['constructor', 'toString', 'valueOf', 'hasOwnProperty']
  const textColumn = (name: string): DataColumn => ({ name, type: 'text', default: 'plain' })
  const withColumn = (name: string, rows: DataTable['rows'] = []) =>
    emptyDataTable([textColumn(name)], rows)

  it.each(INHERITED)('%s takes its default in a row of a file that leaves it out', name => {
    const read = dataTableOf(withColumn(name, [{ name: 'a', values: {} }]))
    expect(read.rows[0]?.values).toEqual({ [name]: 'plain' })
    expect(Object.hasOwn(read.rows[0]?.values ?? {}, name)).toBe(true)
  })

  it.each(INHERITED)('%s keeps the value a file gives it', name => {
    const read = dataTableOf(withColumn(name, [{ name: 'a', values: { [name]: 'mine' } }]))
    expect(read.rows.map(rowRecord)[0]?.[name]).toBe('mine')
  })

  it.each(INHERITED)('%s is refused missing from a whole table, as any column is', name => {
    const read = DataTable.safeParse(withColumn(name, [{ name: 'a', values: {} }]))
    expect(read.success).toBe(false)
    expect(read.error?.issues[0]?.message).toContain(`has no value for ${name}`)
  })

  it.each(INHERITED)('%s takes its default in a new row', name => {
    const table = addRow(withColumn(name), 'a')
    expect(table.rows[0]?.values).toEqual({ [name]: 'plain' })
  })

  it.each(INHERITED)('%s is left out of a pasted row that does not hold it', name => {
    expect(fittingValues(withColumn(name), {})).toEqual({})
    expect(fittingValues(withColumn(name), { [name]: 'mine' })).toEqual({ [name]: 'mine' })
  })

  it.each(INHERITED)('%s is added, set, renamed and removed like any column', name => {
    const added = addColumn(emptyDataTable([], [{ name: 'a', values: {} }]), textColumn(name))
    expect(added.rows[0]?.values).toEqual({ [name]: 'plain' })
    const set = setRow(added, 'a', { [name]: 'mine' })
    expect(set.rows[0]?.values).toEqual({ [name]: 'mine' })
    const renamed = setColumn(set, name, { name: 'Other' })
    expect(renamed.rows[0]?.values).toEqual({ Other: 'mine' })
    expect(removeColumn(set, name).rows[0]?.values).toEqual({})
  })

  it('still refuses __proto__', () => {
    expect(() => addColumn(emptyDataTable(), textColumn('__proto__'))).toThrow('__proto__')
  })
})

describe('the rows of a table', () => {
  it('adds one with its column defaults, last or where asked', () => {
    const next = addRow(table(), 'Potion', { Price: 2 }, 0)
    expect(next.rows.map(one => one.name)).toEqual(['Potion', 'Sword', 'Key'])
    expect(values(next, 'Potion')).toMatchObject({ Price: 2, Label: 'none', Tint: '#112233' })
  })

  it.each([
    ['a taken name', (held: DataTable) => addRow(held, 'Sword'), /A row "Sword" exists already/],
    ['an empty name', (held: DataTable) => addRow(held, ''), /a row name/],
    ['a name with spaces round it', (held: DataTable) => addRow(held, ' A '), /a row name/],
    [
      'a value of the wrong type',
      (held: DataTable) => addRow(held, 'A', { Price: 'free' }),
      /Price: "free" is not a number/,
    ],
    ['a column that is not there', (held: DataTable) => addRow(held, 'A', { Y: 1 }), /No column/],
    [
      'a colour that is not one',
      (held: DataTable) => setRow(held, 'Key', { Tint: 'red' }),
      /Tint: "red" is not a color/,
    ],
    [
      'a file of a kind its column does not take',
      (held: DataTable) => setRow(held, 'Key', { Icon: 'Audio/Boom.wav' }),
      /Audio\/Boom.wav is a audio, and this column takes texture/,
    ],
    ['a row that is not there', (held: DataTable) => setRow(held, 'Gem', {}), /No row "Gem"/],
    [
      'a rename onto another row',
      (held: DataTable) => renameRow(held, 'Key', 'Sword'),
      /A row "Sword" exists already/,
    ],
    ['a move out of the table', (held: DataTable) => moveRow(held, 'Key', 2), /out of it/],
  ])('refuses %s', (_case, edit, reason) => {
    expect(() => edit(table())).toThrow(reason)
  })

  it('sets a value and leaves the others', () => {
    const next = setRow(table(), 'Key', { Label: 'Opens a door', Icon: 'Images/Key.png' })
    expect(values(next, 'Key')).toMatchObject({
      Label: 'Opens a door',
      Icon: 'Images/Key.png',
      Price: 5,
    })
  })

  it('renames, duplicates beside the source, moves and removes', () => {
    const renamed = renameRow(table(), 'Key', 'Gold key')
    expect(renamed.rows[1]?.name).toBe('Gold key')
    const copied = duplicateRow(renamed, 'Sword', 'Sword 2')
    expect(copied.rows.map(one => one.name)).toEqual(['Sword', 'Sword 2', 'Gold key'])
    expect(values(copied, 'Sword 2')).toEqual(values(copied, 'Sword'))
    const moved = moveRow(copied, 'Gold key', 0)
    expect(moved.rows[0]?.name).toBe('Gold key')
    expect(removeRow(moved, 'Sword').rows.map(one => one.name)).toEqual(['Gold key', 'Sword 2'])
  })

  it('keeps of another table’s row only what this one can hold', () => {
    expect(fittingValues(table(), { Price: 3, Rare: 'yes', Gone: 1 })).toEqual({ Price: 3 })
  })
})

describe('the columns of a table', () => {
  it('adds one: every row takes its default', () => {
    const next = addColumn(table(), { name: 'Weight', type: 'number', default: 7 })
    expect(values(next, 'Sword')).toMatchObject({ Weight: 7 })
  })

  it.each([
    ['a taken name', { name: 'Price', type: 'text', default: '' }, /A column "Price"/],
    ['the name of the first column', { name: 'Name', type: 'text', default: '' }, /Name/],
    ['an empty name', { name: '', type: 'text', default: '' }, /a column name/],
  ] satisfies [string, DataColumn, RegExp][])('refuses %s', (_case, column, reason) => {
    expect(() => addColumn(table(), column)).toThrow(reason)
  })

  it('renames one and its rows keep their values', () => {
    const next = setColumn(table(), 'Price', { name: 'Cost' })
    expect(values(next, 'Sword')).toMatchObject({ Cost: 10 })
    expect(values(next, 'Sword')).not.toHaveProperty('Price')
    expect(next.columns.map(one => one.name)).toEqual(['Label', 'Cost', 'Rare', 'Tint', 'Icon'])
  })

  it('refuses a rename onto another column, and any change of Name', () => {
    expect(() => setColumn(table(), 'Price', { name: 'Rare' })).toThrow(/A column "Rare"/)
    expect(() => setColumn(table(), 'Name', { type: 'number' })).toThrow(/Name is the first column/)
  })

  it('retypes one: what converts is kept, the rest takes the default', () => {
    const text = setRow(table(), 'Key', { Label: '12' })
    const next = setColumn(text, 'Label', { type: 'number', default: -1 })
    expect(values(next, 'Key')?.Label).toBe(12)
    expect(values(next, 'Sword')?.Label).toBe(-1)
    expect(setColumn(table(), 'Price', { type: 'text' }).columns[1]?.default).toBe('5')
  })

  it('refuses a default of the wrong type', () => {
    expect(() => setColumn(table(), 'Price', { default: 'free' })).toThrow(/Price/)
    expect(() => setColumn(table(), 'Icon', { default: 'Audio/Boom.wav' })).toThrow(/its default/)
  })

  it('drops the files of a kind an asset column no longer takes', () => {
    const held = setRow(table(), 'Key', { Icon: 'Images/Key.png' })
    const next = setColumn(held, 'Icon', { accepts: ['model'] })
    expect(values(next, 'Key')?.Icon).toBeNull()
    expect(values(setColumn(held, 'Icon', { accepts: [] }), 'Key')?.Icon).toBe('Images/Key.png')
    expect(() => setColumn(held, 'Price', { accepts: ['model'] })).toThrow(/only an asset column/)
  })

  it('removes one from every row, and never Name', () => {
    const next = removeColumn(table(), 'Price')
    expect(values(next, 'Sword')).not.toHaveProperty('Price')
    expect(() => removeColumn(table(), 'Name')).toThrow(/cannot be removed/)
    expect(() => removeColumn(table(), 'Gone')).toThrow(/No column "Gone"/)
  })
})
