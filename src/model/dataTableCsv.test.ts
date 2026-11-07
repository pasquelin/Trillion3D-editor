import { describe, expect, it } from 'vitest'
import { dataTableOf, emptyDataTable, type DataColumn, type DataTable } from './dataTable'
import { importCsv, parseCsv, tableToCsv } from './dataTableCsv'

const COLUMNS: DataColumn[] = [
  { name: 'Label', type: 'text', default: 'none' },
  { name: 'Price', type: 'number', default: 5 },
  { name: 'Rare', type: 'boolean', default: true },
  { name: 'Tint', type: 'color', default: '#112233' },
  { name: 'Icon', type: 'asset', default: null, accepts: ['texture'] },
]

const empty = (): DataTable => emptyDataTable(COLUMNS)
const HEAD = 'Name,Label,Price,Rare,Tint,Icon'

describe('CSV text', () => {
  it('reads commas, doubled quotes and line breaks inside quotes, and any line end', () => {
    expect(parseCsv('a,"b,""c""\nd"\r\ne,\n\n').map(record => record.cells)).toEqual([
      ['a', 'b,"c"\nd'],
      ['e', ''],
    ])
  })

  it('says on which line each record starts', () => {
    const records = parseCsv('a,"x\ny"\nb,c\n')
    expect(records.map(record => record.line)).toEqual([1, 3])
  })

  it('takes off a spreadsheet’s byte order mark', () => {
    expect(parseCsv('﻿Name\n')[0]?.cells).toEqual(['Name'])
  })

  it('refuses a quote never closed and text after a closing one', () => {
    expect(() => parseCsv('a\n"b\nc')).toThrow(/Line 2: a quote is never closed/)
    expect(() => parseCsv('"a"b')).toThrow(/Line 1: text follows a closing quote/)
  })
})

describe('a table to CSV and back', () => {
  it('writes the column names first and the keys under Name', () => {
    const table = dataTableOf({
      ...empty(),
      rows: [{ name: 'Sword', values: { Label: 'Sharp', Price: 10 } }],
    })
    expect(tableToCsv(table)).toBe(`${HEAD}\nSword,Sharp,10,true,#112233,\n`)
  })

  it('gives back the same rows, whatever a cell holds', () => {
    const table = dataTableOf({
      ...empty(),
      rows: [
        {
          name: 'Key, "gold"',
          values: {
            Label: 'two\nlines, "quoted" ',
            Price: -1.5,
            Rare: false,
            Tint: '#abcdef',
            Icon: 'Images/Key.png',
          },
        },
        { name: 'Blank', values: { Label: '' } },
      ],
    })
    expect(importCsv(empty(), tableToCsv(table))).toEqual(table)
  })
})

describe('a CSV into a table', () => {
  it('replaces the rows and leaves the columns, in any column order', () => {
    const next = importCsv(empty(), 'Price,Name,Icon,Rare,Tint,Label\n7,A,,TRUE,#000000,x\n')
    expect(next.columns).toEqual(COLUMNS)
    expect(next.rows).toEqual([
      { name: 'A', values: { Label: 'x', Price: 7, Rare: true, Tint: '#000000', Icon: null } },
    ])
  })

  it('gives an empty cell its column’s default, but an empty text stays empty', () => {
    const next = importCsv(empty(), `${HEAD}\nA,,,,,\n`)
    expect(next.rows[0]?.values).toEqual({
      Label: '',
      Price: 5,
      Rare: true,
      Tint: '#112233',
      Icon: null,
    })
  })

  it('reports the unknown and the missing columns by name, importing nothing', () => {
    expect(() => importCsv(empty(), 'Name,Label,Cost,Weight,Tint,Icon\nA,,,,,\n')).toThrow(
      'unknown columns: Cost, Weight; missing columns: Price, Rare. Nothing was imported.',
    )
  })

  it('reports a missing Name as any other column', () => {
    expect(() => importCsv(empty(), 'Label,Price,Rare,Tint,Icon\n')).toThrow(
      'missing columns: Name',
    )
  })

  it.each([
    ['nothing', '', /The CSV is empty/],
    ['a column named twice', `${HEAD},Price\n`, /The CSV names Price twice/],
    ['a line of another length', `${HEAD}\nA,x\n`, /Line 2 has 2 cells, the header 6/],
    ['no key', `${HEAD}\n,x,1,true,#000000,\n`, /Line 2, Name: a row name/],
    ['a key twice', `${HEAD}\nA,,,,,\nA,,,,,\n`, /Line 3: a row "A" stands on line 2/],
    ['a number that is not', `${HEAD}\nA,,ten,,,\n`, /Line 2, column Price: "ten" is not a number/],
    ['a boolean that is not', `${HEAD}\nA,,,yes,,\n`, /column Rare: "yes" is not a boolean/],
    ['a colour that is not', `${HEAD}\nA,,,,red,\n`, /column Tint: "red" is not a color/],
    ['a file of the wrong kind', `${HEAD}\nA,,,,,a.wav\n`, /column Icon: a.wav is a audio/],
  ])('refuses %s', (_case, csv, reason) => {
    expect(() => importCsv(empty(), csv)).toThrow(reason)
  })
})
