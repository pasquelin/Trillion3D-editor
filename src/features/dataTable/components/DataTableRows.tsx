import {
  mdiArrowDown,
  mdiArrowUp,
  mdiClipboardOutline,
  mdiContentCopy,
  mdiContentPaste,
  mdiExport,
  mdiImport,
  mdiPlus,
  mdiTableLarge,
  mdiTrashCanOutline,
} from '@mdi/js'
import { memo, useCallback, useMemo, useRef, useState, type MouseEvent } from 'react'
import { useTranslation } from 'react-i18next'
import { CollectionBar } from '@/components/CollectionBar/CollectionBar'
import { ContextMenu } from '@/components/ContextMenu'
import { EmptyState } from '@/components/EmptyState'
import { renderMenuRows, type MenuRowSpec } from '@/components/menuRows'
import { PANEL_INSET, PANEL_SCROLL } from '@/components/panelStyles'
import { Table } from '@/components/Table/Table'
import { TableCell } from '@/components/Table/TableCell'
import { TableHeadCell } from '@/components/Table/TableHeadCell'
import { TableRow } from '@/components/Table/TableRow'
import { ToolButton } from '@/components/ToolButton'
import { runAction } from '@/core/actions/registry'
import { downloadBytes } from '@/features/content/bytes'
import { cn } from '@/helpers/cn'
import { LIST_ONLY } from '@/helpers/collectionState'
import { formatDecimal } from '@/helpers/format'
import { HINT_RIGHT, TIP_BOTTOM } from '@/helpers/tooltip'
import { useContextMenu } from '@/hooks/useContextMenu'
import { useLatest } from '@/hooks/useLatest'
import {
  DATA_TABLE_EXTENSION,
  NAME_COLUMN,
  type DataColumn,
  type DataRow,
  type DataTable,
  type DataValue,
} from '@/model/dataTable'
import { isRecord } from '@shared/guards'
import { matchesWords, searchWords } from '@shared/text'
import { basename, encoder } from '@/vfs/types'
import { pickRow, useChosenRow, usePickedRow, useRowClipboard } from '../dataTableEditor'
import { rowCommands } from '../rowCommands'

const cellText = (value: DataValue | undefined): string =>
  value === null || value === undefined ? '' : String(value)

/** A number as Details writes it, in the language spoken; any other value as a script reads it. */
const cellOf = (value: DataValue | undefined, language: string): string =>
  typeof value === 'number'
    ? formatDecimal(value, language, { digits: 20, grouped: false })
    : cellText(value)

/** Whether the words typed are in the row's name or one of its values. */
const answersSearch = (row: DataRow, words: readonly string[]): boolean =>
  words.length === 0 ||
  matchesWords([row.name, ...Object.values(row.values).map(cellText)].join(' '), words)

/**
 * One row of the table. Memoised: a click or a letter typed redraws the two rows that changed, not
 * the 5 000 rows by ten columns a long table holds.
 */
const DataRowView = memo(function DataRowView({
  row,
  columns,
  selected,
  language,
  onPick,
  onMenu,
}: {
  row: DataRow
  columns: readonly DataColumn[]
  selected: boolean
  language: string
  onPick: (row: DataRow) => void
  onMenu: (event: MouseEvent, row: DataRow) => void
}) {
  return (
    <TableRow
      selected={selected}
      onClick={() => onPick(row)}
      onContextMenu={event => onMenu(event, row)}
    >
      <TableCell>{row.name}</TableCell>
      {columns.map(column => (
        <TableCell key={column.name} numeric={column.type === 'number'}>
          {cellOf(row.values[column.name], language)}
        </TableCell>
      ))}
    </TableRow>
  )
})

/**
 * The Table view: a bar, and one read-only table, the Name column first. A click picks a row, and
 * the row is edited in Details: nothing is edited in place.
 */
export function DataTableRows({
  path,
  table,
  onCsvRefused,
}: {
  path: string
  table: DataTable
  onCsvRefused: (reason: string | null) => void
}) {
  const { t, i18n } = useTranslation()
  const [search, setSearch] = useState('')
  const picked = usePickedRow(path, table.rows)
  // Worked out once per table and per search, not once per click on a row.
  const shown = useMemo(() => {
    const words = searchWords(search)
    return table.rows.filter(row => answersSearch(row, words))
  }, [table.rows, search])
  // What Remove and Duplicate act on: a row picked AND shown, never one the search hides.
  const chosen = useChosenRow(path, table.rows)
  const actsOnChosen = chosen !== null && shown.includes(chosen)
  const rows = rowCommands(path)
  const copied = useRowClipboard(state => state.row !== null)
  const menu = useContextMenu()
  const chooser = useRef<HTMLInputElement>(null)

  const importFile = async (file: File) => {
    const result = await runAction('dataTable.importCsv', { path, csv: await file.text() })
    onCsvRefused(result.ok ? null : result.error)
  }
  const exportFile = async () => {
    const result = await runAction('dataTable.exportCsv', { path })
    const csv = result.ok && isRecord(result.data) ? result.data.csv : null
    if (typeof csv === 'string')
      downloadBytes(
        encoder.encode(csv),
        `${basename(path).slice(0, -DATA_TABLE_EXTENSION.length)}.csv`,
        'text/csv',
      )
  }
  // Stable, for the memoised rows: the path is read when the row is touched.
  const latest = useLatest({ path, open: menu.open })
  const onPick = useCallback((row: DataRow) => pickRow(latest.current.path, row.name), [latest])
  const openMenu = useCallback(
    (event: MouseEvent, row: DataRow) => {
      pickRow(latest.current.path, row.name)
      latest.current.open(event)
    },
    [latest],
  )
  const tool = (icon: string, name: string, onClick: () => void, disabled = false) => (
    <ToolButton
      icon={icon}
      label={t(`dataTable.bar.${name}`)}
      description={disabled ? t('dataTable.bar.pickRowFirst') : t(`dataTable.bar.${name}Hint`)}
      tooltip={TIP_BOTTOM}
      variant="header"
      disabled={disabled}
      onClick={onClick}
    />
  )
  const menuRow = (icon: string, name: string, run: () => void, disabled = false): MenuRowSpec => ({
    key: name,
    icon,
    label: t(`dataTable.menu.${name}`),
    tip: HINT_RIGHT(t(`dataTable.menu.${name}Hint`)),
    disabled,
    onSelect: close => {
      run()
      close()
    },
  })

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <CollectionBar
        scId="dataTable.rows"
        state={{ ...LIST_ONLY, search }}
        onChange={next => setSearch(next.search)}
        layout="inline"
        growSearch
        display={false}
        leading={
          <>
            {tool(mdiPlus, 'add', rows.add)}
            {tool(mdiContentCopy, 'duplicate', rows.duplicate, !actsOnChosen)}
            {tool(mdiTrashCanOutline, 'remove', rows.remove, !actsOnChosen)}
            {tool(mdiImport, 'importCsv', () => chooser.current?.click())}
            {tool(mdiExport, 'exportCsv', () => void exportFile())}
            <input
              ref={chooser}
              type="file"
              accept=".csv,text/csv"
              className="hidden"
              onChange={event => {
                const file = event.target.files?.[0]
                if (file) void importFile(file)
                event.target.value = ''
              }}
            />
          </>
        }
      />
      {shown.length === 0 ? (
        table.rows.length === 0 ? (
          <EmptyState
            icon={mdiTableLarge}
            message={t('dataTable.table.empty')}
            action={{
              label: t('dataTable.bar.add'),
              hint: t('dataTable.bar.addHint'),
              onClick: rows.add,
            }}
          />
        ) : (
          <EmptyState icon={mdiTableLarge} message={t('dataTable.table.noMatch')} />
        )
      ) : (
        <div className={cn(PANEL_SCROLL, PANEL_INSET, 'overflow-x-auto')}>
          <Table
            head={
              <>
                <TableHeadCell label={NAME_COLUMN} hint={t('dataTable.table.nameHint')} />
                {table.columns.map(column => (
                  <TableHeadCell
                    key={column.name}
                    label={column.name}
                    numeric={column.type === 'number'}
                    hint={t(`dataTable.typeHints.${column.type}`)}
                  />
                ))}
              </>
            }
          >
            {shown.map(row => (
              <DataRowView
                key={row.name}
                row={row}
                columns={table.columns}
                selected={row === picked}
                language={i18n.language}
                onPick={onPick}
                onMenu={openMenu}
              />
            ))}
          </Table>
        </div>
      )}
      {menu.at && (
        <ContextMenu at={menu.at} onClose={menu.close}>
          {renderMenuRows(
            [
              menuRow(mdiContentCopy, 'duplicate', rows.duplicate),
              menuRow(mdiArrowUp, 'moveUp', rows.moveUp),
              menuRow(mdiArrowDown, 'moveDown', rows.moveDown),
              menuRow(mdiClipboardOutline, 'copy', rows.copy),
              menuRow(mdiContentPaste, 'paste', rows.paste, !copied),
              menuRow(mdiTrashCanOutline, 'remove', rows.remove),
            ],
            menu.close,
          )}
        </ContextMenu>
      )}
    </div>
  )
}
