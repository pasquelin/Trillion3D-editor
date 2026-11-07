import { describe, expect, it, vi } from 'vitest'
import { emptyDataTable } from '@/model/dataTable'
import { dataTableTemplate } from '@/model/dataTableTemplates'
import type { DocumentSource } from './build'
import { createGameData, loadGameData } from './gameData'

const source = (files: Record<string, unknown>): DocumentSource => ({
  list: async () => Object.keys(files),
  read: async path => {
    if (path in files) return files[path]
    throw new Error(`no file ${path}`)
  },
})

const TABLES = {
  'Data/Items.table.json': dataTableTemplate('items'),
  'Other/Enemies.table.json': dataTableTemplate('enemies'),
}

const FILES = {
  'Data/config.json': { speed: 3, nested: { list: [1, 2] } },
  'Data/sub/levels.json': ['a', 'b'],
}

const load = async (warnings: string[] = []) =>
  createGameData(await loadGameData(source(TABLES), source(FILES), text => warnings.push(text)))

describe('game.data', () => {
  it('finds a table by its stem, whatever the case, its file name or its project path', async () => {
    const data = await load()
    expect(data.table('Items')?.keys()).toEqual(['Sword', 'Potion', 'Key'])
    expect(data.table('items')?.keys()).toEqual(['Sword', 'Potion', 'Key'])
    expect(data.table('Items.table.json')?.keys()).toEqual(['Sword', 'Potion', 'Key'])
    expect(data.table('Data/Items.table.json')?.keys()).toEqual(['Sword', 'Potion', 'Key'])
    expect(data.table('Other/Enemies.table.json')?.keys()).toEqual(['Slime', 'Goblin', 'Dragon'])
  })

  it('answers undefined for an unknown table, and for a row it does not hold', async () => {
    const data = await load()
    expect(data.table('Nope')).toBeUndefined()
    expect(data.table('Items')?.row('Nope')).toBeUndefined()
  })

  it('reads a row: its key under Name, then a typed field per column', async () => {
    const data = await load()
    const sword = data.table('Items')?.row('Sword')
    expect(sword).toEqual({
      Name: 'Sword',
      Description: 'A plain iron sword',
      Price: 120,
      Stackable: false,
      Tint: '#c8ccd4',
      Icon: null,
    })
    expect(data.table('Items')?.rows()[0]).toBe(sword)
    expect(
      data
        .table('Items')
        ?.rows()
        .map(row => row.Name),
    ).toEqual(['Sword', 'Potion', 'Key'])
  })

  it('lets a script change nothing', async () => {
    const data = await load()
    const table = data.table('Items')
    expect(Object.isFrozen(table?.rows())).toBe(true)
    expect(Object.isFrozen(table?.keys())).toBe(true)
    expect(Object.isFrozen(table?.row('Key'))).toBe(true)
    expect(Object.isFrozen(table)).toBe(true)
    expect(Object.isFrozen(data)).toBe(true)
    const json: unknown = data.json('config')
    expect(Object.isFrozen(json)).toBe(true)
    expect(() => {
      // @ts-expect-error what a script in plain JavaScript could try
      table.rows()[0].Price = 1
    }).toThrow()
    expect(table?.row('Sword')?.Price).toBe(120)
  })

  it('finds a plain JSON file by its stem or its project path, parsed', async () => {
    const data = await load()
    expect(data.json('config')).toEqual(FILES['Data/config.json'])
    expect(data.json('Config.json')).toEqual(FILES['Data/config.json'])
    expect(data.json('levels')).toEqual(['a', 'b'])
    expect(data.json('Data/sub/levels.json')).toEqual(['a', 'b'])
    expect(data.json('nope')).toBeUndefined()
  })

  it('takes the file in the data folder when two share a stem', async () => {
    const data = createGameData(
      await loadGameData(
        source({
          'Aside/Items.table.json': dataTableTemplate('enemies'),
          'Data/Items.table.json': dataTableTemplate('items'),
        }),
        source({ 'Aside/config.json': 1, 'Data/config.json': 2 }),
        () => undefined,
      ),
    )
    expect(data.table('Items')?.keys()).toContain('Sword')
    expect(data.json('config')).toBe(2)
  })

  it('says a file it cannot read and leaves it out, the others still there', async () => {
    const warnings: string[] = []
    const data = createGameData(
      await loadGameData(
        source({ 'Data/Bad.table.json': { format: 'x' }, ...TABLES }),
        {
          list: async () => ['Data/broken.json', ...Object.keys(FILES)],
          read: async path => {
            if (path === 'Data/broken.json') throw new Error('Unexpected token')
            return FILES[path as keyof typeof FILES]
          },
        },
        text => warnings.push(text),
      ),
    )
    expect(data.table('Bad')).toBeUndefined()
    expect(data.table('Items')).toBeDefined()
    expect(data.json('broken')).toBeUndefined()
    expect(data.json('config')).toBeDefined()
    expect(warnings).toEqual([
      expect.stringContaining('Data/Bad.table.json'),
      expect.stringContaining('Data/broken.json'),
    ])
  })

  it('finds nothing in a game that lists no data', async () => {
    const data = createGameData(await loadGameData(undefined, undefined, () => undefined))
    expect(data.table('Items')).toBeUndefined()
    expect(data.json('config')).toBeUndefined()
  })

  it.each(['constructor', 'toString', 'valueOf'])(
    'reads a column named %s from the file, a value given or left out',
    async name => {
      const text = JSON.stringify({
        ...emptyDataTable(
          [{ name, type: 'text', default: 'plain' }],
          [
            { name: 'given', values: { [name]: 'mine' } },
            { name: 'left', values: {} },
          ],
        ),
      })
      const warnings: string[] = []
      const data = createGameData(
        await loadGameData(
          source({ 'Data/Odd.table.json': JSON.parse(text) }),
          undefined,
          warning => warnings.push(warning),
        ),
      )
      expect(warnings).toEqual([])
      expect(Object.entries(data.table('Odd')?.row('given') ?? {})).toEqual([
        ['Name', 'given'],
        [name, 'mine'],
      ])
      expect(Object.entries(data.table('Odd')?.row('left') ?? {})).toEqual([
        ['Name', 'left'],
        [name, 'plain'],
      ])
    },
  )
})

describe('what game.data pays for a read', () => {
  const MANY = Object.fromEntries(
    Array.from({ length: 200 }, (_, at) => [
      `Data/Table${at}.table.json`,
      dataTableTemplate('items'),
    ]),
  )

  /** How many times `method` of `host` runs during `read`. */
  const callsDuring = <T extends object>(host: T, method: keyof T & string, read: () => void) => {
    // `as`: spied by name whatever `T` is, the spy being read for its count alone.
    const spy = vi.spyOn(host, method as never)
    read()
    const calls = spy.mock.calls.length
    spy.mockRestore()
    return calls
  }

  it('finds a table by its name without walking the paths of every table', async () => {
    const data = createGameData(await loadGameData(source(MANY), undefined, () => undefined))
    const folded = callsDuring(String.prototype, 'toLowerCase', () => data.table('table199'))
    expect(folded).toBeLessThan(10)
    expect(data.table('table199')?.keys()).toEqual(['Sword', 'Potion', 'Key'])
  })

  it('finds a JSON file by its name without walking the paths of every file', async () => {
    const files = Object.fromEntries(
      Array.from({ length: 200 }, (_, at) => [`Data/File${at}.json`, { at }]),
    )
    const data = createGameData(await loadGameData(undefined, source(files), () => undefined))
    const folded = callsDuring(String.prototype, 'toLowerCase', () => data.json('file199'))
    expect(folded).toBeLessThan(10)
    expect(data.json('file199')).toEqual({ at: 199 })
  })

  it('reads a row by its key without walking the keys', async () => {
    const data = createGameData(await loadGameData(source(TABLES), undefined, () => undefined))
    const table = data.table('Items')
    const walked = callsDuring(Array.prototype, 'indexOf', () => table?.row('Key'))
    expect(walked).toBe(0)
    expect(table?.row('Key')?.Name).toBe('Key')
    expect(table?.row(' Key')).toBeUndefined()
  })

  it('takes the first listed when no file of that name is in the data folder', async () => {
    const data = createGameData(
      await loadGameData(
        undefined,
        source({ 'Other/Twin.json': 'first', 'Else/Twin.json': 'second' }),
        () => undefined,
      ),
    )
    expect(data.json('twin')).toBe('first')
  })

  it('takes the data folder’s, whichever is listed first', async () => {
    const data = createGameData(
      await loadGameData(
        undefined,
        source({
          'Other/Twin.json': 'other',
          'Data/Twin.json': 'data',
          'Data/sub/Twin.json': 'deeper',
        }),
        () => undefined,
      ),
    )
    expect(data.json('Twin')).toBe('data')
    expect(data.json('Other/Twin.json')).toBe('other')
  })

  it('answers a held path holding null with that null, and a folder it does not hold with nothing', async () => {
    const data = createGameData(
      await loadGameData(undefined, source({ 'Data/Empty.json': null }), () => undefined),
    )
    expect(data.json('Data/Empty.json')).toBeNull()
    expect(data.json('empty')).toBeNull()
    expect(data.json('Nowhere/Empty.json')).toBeUndefined()
    expect(data.json('data/empty.json')).toBeUndefined()
  })
})
