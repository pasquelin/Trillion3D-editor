import { mdiTableLarge } from '@mdi/js'
import { useTranslation } from 'react-i18next'
import { EmptyState } from '@/components/EmptyState'
import { PANEL_SCROLL } from '@/components/panelStyles'
import { cn } from '@/helpers/cn'
import { dataTableDocuments } from '../dataTableDocuments'
import { usePickedRow } from '../dataTableEditor'
import { DataColumnsSection } from './DataColumnsSection'
import { DataRowSection } from './DataRowSection'

/** The Details panel on a data table: the picked row, then the columns, every change an action. */
export function DataTableDetails({ path }: { path: string }) {
  const { t } = useTranslation()
  const table = dataTableDocuments.useEntries(state => state.entries[path]?.value)
  const row = usePickedRow(path, table?.rows ?? [])
  if (!table) return <EmptyState icon={mdiTableLarge} message={t('dataTable.document.loading')} />
  return (
    <div className={cn(PANEL_SCROLL, 'overflow-x-hidden')}>
      <DataRowSection path={path} table={table} row={row} />
      <DataColumnsSection path={path} table={table} />
    </div>
  )
}
