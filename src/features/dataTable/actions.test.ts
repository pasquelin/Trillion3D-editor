import { beforeAll, beforeEach, describe, expect, it } from 'vitest'
import { registerActions, runAction } from '@/core/actions/registry'
import { newEditGesture } from '@/core/gesture'
import { dataTableOf, emptyDataTable, type DataTable } from '@/model/dataTable'
import { useProjectStore } from '@/stores/project'
import { memoryFileSystem } from '@/testing/memoryFs-fixtures'
import { readJson, readText, type FileSystem } from '@/vfs/types'
import { DATA_TABLE_ACTIONS } from './actions'
import { dataTableDocuments } from './dataTableDocuments'
import { pickedRowOf } from './dataTableEditor'
import { templateStem } from '@/features/library/templateWords'

const PATH = 'Data/Items.table.json'
let fs: FileSystem

const ok = async (name: string, input: unknown) => {
  const result = await runAction(name, input)
  if (!result.ok) throw new Error(result.error)
  return result.data
}

const refusal = async (name: string, input: unknown) => {
  const result = await runAction(name, input)
  if (result.ok) throw new Error(`${name} was not refused`)
  return result.error
}

const held = (): DataTable => dataTableDocuments.held(PATH).value
const names = () => held().rows.map(row => row.name)

beforeAll(() => registerActions(DATA_TABLE_ACTIONS))

beforeEach(async () => {
  fs = memoryFileSystem({ 'Scenes/Main.scene.json': '{}' })
  useProjectStore.setState({ fs })
  dataTableDocuments.useEntries.setState({ entries: {} })
  await ok('dataTable.create', { template: 'items', name: 'Items', open: false })
})

describe('data table actions', () => {
  it('writes a template into the data folder and lists it', async () => {
    expect(dataTableOf(await readJson(fs, PATH)).rows.map(row => row.name)).toEqual([
      'Sword',
      'Potion',
      'Key',
    ])
    expect(await ok('dataTable.list', {})).toMatchObject({
      tables: [{ path: PATH, rows: 3, dirty: false }],
      templates: ['empty', 'items', 'enemies'],
    })
  })

  it('names a table after its template, then takes the next free name, and reads what it holds', async () => {
    // The template's words in the editor's language, as a tile of the library names it.
    const stem = templateStem('dataTable', 'enemies')
    expect(await ok('dataTable.create', { template: 'enemies', open: false })).toEqual(
      expect.objectContaining({ path: `Data/${stem}.table.json` }),
    )
    expect(await ok('dataTable.create', { template: 'enemies', open: false })).toEqual(
      expect.objectContaining({ path: `Data/${stem}-2.table.json` }),
    )
    await ok('dataTable.setRow', { path: PATH, key: 'Key', values: { Price: 3 } })
    expect(await ok('dataTable.get', { path: PATH })).toMatchObject({
      path: PATH,
      dirty: true,
      table: { rows: expect.arrayContaining([expect.objectContaining({ name: 'Key' })]) },
    })
  })

  it('gives every edit one undoable step, in order', async () => {
    await ok('dataTable.addRow', { path: PATH, name: 'Gem', values: { Price: 9 } })
    await ok('dataTable.renameRow', { path: PATH, key: 'Gem', name: 'Ruby' })
    await ok('dataTable.setRow', { path: PATH, key: 'Ruby', values: { Price: 10 } })
    await ok('dataTable.moveRow', { path: PATH, key: 'Ruby', index: 0 })
    await ok('dataTable.addColumn', { path: PATH, column: { name: 'Weight', type: 'number' } })
    await ok('dataTable.setColumn', { path: PATH, name: 'Weight', patch: { name: 'Mass' } })
    await ok('dataTable.removeColumn', { path: PATH, name: 'Mass' })
    await ok('dataTable.removeRow', { path: PATH, key: 'Ruby' })
    expect(names()).toEqual(['Sword', 'Potion', 'Key'])

    await ok('dataTable.undo', { path: PATH })
    expect(names()[0]).toBe('Ruby')
    await ok('dataTable.undo', { path: PATH })
    expect(held().columns.at(-1)?.name).toBe('Mass')
    await ok('dataTable.undo', { path: PATH })
    expect(held().columns.at(-1)?.name).toBe('Weight')
    await ok('dataTable.undo', { path: PATH })
    expect(held().columns.at(-1)?.name).toBe('Icon')
    await ok('dataTable.undo', { path: PATH })
    expect(names().at(-1)).toBe('Ruby')
    await ok('dataTable.undo', { path: PATH })
    expect(held().rows.at(-1)?.values.Price).toBe(9)
    await ok('dataTable.undo', { path: PATH })
    expect(names().at(-1)).toBe('Gem')
    await ok('dataTable.undo', { path: PATH })
    expect(names()).toEqual(['Sword', 'Potion', 'Key'])
    await ok('dataTable.redo', { path: PATH })
    expect(names().at(-1)).toBe('Gem')
  })

  it('merges the steps of one field gesture into one undo', async () => {
    const gesture = newEditGesture()
    for (const Price of [1, 12, 123])
      await runAction(
        'dataTable.setRow',
        { path: PATH, key: 'Key', values: { Price } },
        'ui',
        gesture,
      )
    expect(held().rows[2]?.values.Price).toBe(123)
    await ok('dataTable.undo', { path: PATH })
    expect(held().rows[2]?.values.Price).toBe(0)
  })

  it('names a new row itself, duplicates beside the source, and picks what it added', async () => {
    await ok('dataTable.addRow', { path: PATH })
    expect(names().at(-1)).toBe('Row')
    expect(pickedRowOf(PATH, held())?.name).toBe('Row')
    await ok('dataTable.addRow', { path: PATH })
    expect(names().at(-1)).toBe('Row 2')
    await ok('dataTable.addRow', { path: PATH, copyOf: 'Sword' })
    expect(names()[1]).toBe('Sword 2')
    expect(held().rows[1]?.values).toEqual(held().rows[0]?.values)
    expect(pickedRowOf(PATH, held())?.name).toBe('Sword 2')
  })

  it('keeps a row picked through its rename', async () => {
    await ok('dataTable.addRow', { path: PATH, name: 'Gem' })
    await ok('dataTable.renameRow', { path: PATH, key: 'Gem', name: 'Ruby' })
    expect(pickedRowOf(PATH, held())?.name).toBe('Ruby')
  })

  it.each([
    ['dataTable.addRow', { name: 'Key' }, /A row "Key" exists already/],
    ['dataTable.renameRow', { key: 'Key', name: 'Sword' }, /A row "Sword" exists already/],
    ['dataTable.setRow', { key: 'Key', values: { Price: 'free' } }, /"free" is not a number/],
    ['dataTable.setRow', { key: 'Key', values: { Tint: 'red' } }, /"red" is not a color/],
    [
      'dataTable.addColumn',
      { column: { name: 'Price', type: 'text' } },
      /A column "Price" exists already/,
    ],
    ['dataTable.setColumn', { name: 'Price', patch: { name: 'Tint' } }, /A column "Tint"/],
    ['dataTable.removeColumn', { name: 'Name' }, /Name is the first column.*cannot be removed/],
    ['dataTable.setColumn', { name: 'Name', patch: { type: 'number' } }, /Name is the first/],
    [
      'dataTable.addColumn',
      { column: { name: 'X', type: 'number', default: 'a' } },
      /not a number/,
    ],
    ['dataTable.removeRow', { key: 'Gone' }, /No row "Gone"/],
  ])('%s refuses %o, the table left as it was', async (name, input, reason) => {
    const before = held()
    expect(await refusal(name, { path: PATH, ...input })).toMatch(reason)
    expect(held()).toBe(before)
    expect(dataTableDocuments.isDirty(dataTableDocuments.held(PATH))).toBe(false)
  })

  it('renames a column with its values, in one step', async () => {
    await ok('dataTable.setColumn', { path: PATH, name: 'Price', patch: { name: 'Cost' } })
    expect(held().rows[0]?.values.Cost).toBe(120)
    await ok('dataTable.undo', { path: PATH })
    expect(held().rows[0]?.values.Price).toBe(120)
    expect(held().rows[0]?.values).not.toHaveProperty('Cost')
  })

  it('saves what it holds to the file', async () => {
    await ok('dataTable.setRow', { path: PATH, key: 'Key', values: { Price: 3 } })
    await ok('dataTable.save', { path: PATH })
    expect(dataTableOf(await readJson(fs, PATH)).rows[2]?.values.Price).toBe(3)
    expect(dataTableDocuments.isDirty(dataTableDocuments.held(PATH))).toBe(false)
  })

  it('replaces a table whole, its values left out taking their defaults', async () => {
    const next = {
      ...emptyDataTable([{ name: 'Hp', type: 'number', default: 7 }]),
      rows: [{ name: 'A', values: {} }],
    }
    await ok('dataTable.set', { path: PATH, table: next })
    expect(held().rows[0]?.values).toEqual({ Hp: 7 })
    await ok('dataTable.undo', { path: PATH })
    expect(names()).toEqual(['Sword', 'Potion', 'Key'])
    expect(
      await refusal('dataTable.set', {
        path: PATH,
        table: { ...next, rows: [next.rows[0], next.rows[0]] },
      }),
    ).toMatch(/Two rows are named "A"/)
  })

  describe('CSV', () => {
    const CSV = 'Name,Description,Price,Stackable,Tint,Icon\nGem,Shiny,50,true,#ff00ff,\n'

    it('imports text in one step', async () => {
      await ok('dataTable.importCsv', { path: PATH, csv: CSV })
      expect(names()).toEqual(['Gem'])
      expect(held().rows[0]?.values).toMatchObject({ Price: 50, Stackable: true })
      await ok('dataTable.undo', { path: PATH })
      expect(names()).toEqual(['Sword', 'Potion', 'Key'])
    })

    it('imports a file of the project', async () => {
      await fs.write('Data/in.csv', CSV)
      await ok('dataTable.importCsv', { path: PATH, from: 'Data/in.csv' })
      expect(names()).toEqual(['Gem'])
    })

    it('reports the columns it does not know or does not find, importing nothing', async () => {
      const before = held()
      expect(
        await refusal('dataTable.importCsv', {
          path: PATH,
          csv: 'Name,Description,Cost,Stackable,Tint\nGem,a,1,true,#000000\n',
        }),
      ).toMatch('unknown columns: Cost; missing columns: Price, Icon')
      expect(held()).toBe(before)
    })

    it('takes csv or from, never both or neither', async () => {
      expect(await refusal('dataTable.importCsv', { path: PATH })).toMatch(/csv or from/)
      expect(await refusal('dataTable.importCsv', { path: PATH, csv: CSV, from: 'a.csv' })).toMatch(
        /csv or from/,
      )
    })

    it('exports as text, and to a new file of the project', async () => {
      const answer = await ok('dataTable.exportCsv', { path: PATH })
      expect(answer).toMatchObject({ path: PATH })
      expect(JSON.stringify(answer)).toContain('Name,Description,Price,Stackable,Tint,Icon')
      await ok('dataTable.exportCsv', { path: PATH, to: 'Data/out.csv' })
      expect(await readText(fs, 'Data/out.csv')).toContain('Sword,A plain iron sword,120,false')
      expect(await refusal('dataTable.exportCsv', { path: PATH, to: 'Data/out.csv' })).toMatch(
        /exists already/,
      )
      expect(await refusal('dataTable.exportCsv', { path: PATH, to: 'Data/out.txt' })).toMatch(
        /\.csv/,
      )
    })
  })

  describe('edited in Details with its JSON view open', () => {
    /** Text typed in the JSON view and not read back: the table with its first row renamed. */
    const typeJson = () => {
      const typed = structuredClone(held())
      const first = typed.rows[0]
      if (first) first.name = 'Typed'
      dataTableDocuments.changeSource(PATH, JSON.stringify(typed, null, 2))
    }

    it('keeps the text typed, and lands the edit over it, each its own step', async () => {
      typeJson()
      await ok('dataTable.setRow', { path: PATH, key: 'Key', values: { Price: 3 } })
      expect(names()[0]).toBe('Typed')
      expect(held().rows[2]?.values.Price).toBe(3)
      expect(dataTableDocuments.held(PATH).source).toContain('Typed')
      expect(dataTableDocuments.held(PATH).ahead).toBe(false)
      // Undoing the edit gives the text back, not the file as it was.
      await ok('dataTable.undo', { path: PATH })
      expect(names()[0]).toBe('Typed')
      expect(held().rows[2]?.values.Price).toBe(0)
      await ok('dataTable.undo', { path: PATH })
      expect(names()[0]).toBe('Sword')
    })

    it.each([
      ['dataTable.addRow', { name: 'Gem' }],
      ['dataTable.setRow', { key: 'Key', values: { Price: 3 } }],
      ['dataTable.renameRow', { key: 'Key', name: 'Latch' }],
      ['dataTable.removeRow', { key: 'Key' }],
      ['dataTable.moveRow', { key: 'Key', index: 0 }],
      ['dataTable.addColumn', { column: { name: 'Weight', type: 'number' } }],
      ['dataTable.setColumn', { name: 'Price', patch: { name: 'Cost' } }],
      ['dataTable.removeColumn', { name: 'Price' }],
      [
        'dataTable.importCsv',
        { csv: 'Name,Description,Price,Stackable,Tint,Icon\nTyped,,1,true,#000000,\n' },
      ],
    ])('%s loses no text typed', async (name, input) => {
      typeJson()
      await ok(name, { path: PATH, ...input })
      expect(names()).toContain('Typed')
      await ok('dataTable.undo', { path: PATH })
      expect(names()[0]).toBe('Typed')
      expect(dataTableDocuments.held(PATH).ahead).toBe(false)
    })

    it('acts on a row that stands only in the text typed', async () => {
      typeJson()
      await ok('dataTable.renameRow', { path: PATH, key: 'Typed', name: 'Blade' })
      expect(names()[0]).toBe('Blade')
    })

    it('names a new row against the text typed', async () => {
      const typed = structuredClone(held())
      typed.rows.push({
        ...structuredClone(typed.rows[0] ?? { name: '', values: {} }),
        name: 'Row',
      })
      dataTableDocuments.changeSource(PATH, JSON.stringify(typed, null, 2))
      await ok('dataTable.addRow', { path: PATH })
      expect(names().slice(-2)).toEqual(['Row', 'Row 2'])
    })

    it('refuses the edit over a text that does not read, the text left as typed', async () => {
      const before = held()
      dataTableDocuments.changeSource(PATH, '{ "format": ')
      for (const [name, input] of [
        ['dataTable.setRow', { key: 'Key', values: { Price: 3 } }],
        ['dataTable.addRow', { name: 'Gem' }],
        ['dataTable.renameRow', { key: 'Key', name: 'Latch' }],
      ] satisfies [string, object][])
        expect(await refusal(name, { path: PATH, ...input })).toMatch(/does not read/)
      expect(dataTableDocuments.held(PATH).source).toBe('{ "format": ')
      expect(dataTableDocuments.held(PATH).ahead).toBe(true)
      expect(held()).toBe(before)
    })

    it('refuses too a text that reads as JSON and breaks the format', async () => {
      const typed = structuredClone(held())
      const first = typed.rows[0]
      if (first) first.name = 'Key'
      const text = JSON.stringify(typed, null, 2)
      dataTableDocuments.changeSource(PATH, text)
      expect(
        await refusal('dataTable.setRow', { path: PATH, key: 'Key', values: { Price: 3 } }),
      ).toMatch(/Two rows are named "Key"/)
      expect(dataTableDocuments.held(PATH).source).toBe(text)
    })

    it('replaced whole by an agent, keeps the text typed one undo away', async () => {
      typeJson()
      await ok('dataTable.set', { path: PATH, table: emptyDataTable() })
      expect(names()).toEqual([])
      await ok('dataTable.undo', { path: PATH })
      expect(names()[0]).toBe('Typed')
    })

    it('saves the text typed', async () => {
      typeJson()
      await ok('dataTable.save', { path: PATH })
      expect(dataTableOf(await readJson(fs, PATH)).rows[0]?.name).toBe('Typed')
    })

    it('follows an edit in the text when nothing was typed', async () => {
      await ok('dataTable.setRow', { path: PATH, key: 'Key', values: { Price: 3 } })
      expect(dataTableDocuments.held(PATH).source).toContain('"Price": 3')
      expect(dataTableDocuments.held(PATH).ahead).toBe(false)
    })
  })
})
