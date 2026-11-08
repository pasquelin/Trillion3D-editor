import { mdiTableLarge } from '@mdi/js'
import { useEffect, useMemo, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { EmptyState } from '@/components/EmptyState'
import { FileEditor } from '@/components/FileEditor/FileEditor'
import { JsonSource } from '@/components/JsonSource'
import { documentId } from '@/features/shell/documents'
import { useFrontVerbs, type FrontVerbs } from '@/features/shell/frontVerbs'
import { useFileDocument } from '@/hooks/useFileDocument'
import { dataTableDocuments } from '../dataTableDocuments'
import { useRowClipboard } from '../dataTableEditor'
import { rowCommands } from '../rowCommands'
import { DataTableRows } from './DataTableRows'

type DataTableView = 'table' | 'json'

/** Read by the translation guard, which checks each view was given both its word and its line. */
export const DATA_TABLE_VIEWS: readonly DataTableView[] = ['table', 'json']

/**
 * A `.table.json` in the centre, on the shell every file edited as a form wears: the rows read in
 * one table, the text one view away. What is edited stands in Details (`DataTableDetails`), as a
 * particle system's does.
 */
export function DataTableDocument({ path }: { path: string }) {
  const { t } = useTranslation()
  const [view, setView] = useState<DataTableView>('table')
  // What a CSV was refused for, said above the table it did not change.
  const [refusal, setRefusal] = useState<string | null>(null)
  const file = useFileDocument({
    path,
    documents: dataTableDocuments,
    kind: 'dataTable',
    messages: {
      loadFailed: t('dataTable.document.loadFailed'),
      invalid: t('dataTable.document.invalid'),
      writeFailed: t('dataTable.document.writeFailed'),
    },
  })
  // Édition's Copier, Coller, Dupliquer and Supprimer on the picked row while this tab is in front;
  // Coller only once something is copied: its row is greyed before, saying so.
  const verbs = useMemo((): FrontVerbs => {
    const rows = rowCommands(path, 'menu')
    return {
      copy: rows.copy,
      paste: rows.paste,
      duplicate: rows.duplicate,
      delete: rows.remove,
      refuses: {
        paste: () =>
          useRowClipboard.getState().row === null ? t('dataTable.menu.nothingToPaste') : null,
      },
    }
  }, [path, t])
  useFrontVerbs(documentId('dataTable', path), verbs)
  const table = file.value
  // Said of the table as it stood, in that view: past either, it speaks of nothing on screen.
  useEffect(() => setRefusal(null), [table, view])
  if (!table)
    return (
      <EmptyState icon={mdiTableLarge} message={file.error ?? t('dataTable.document.loading')} />
    )
  return (
    <FileEditor
      description={t('dataTable.document.hint')}
      viewsLabel={t('dataTable.document.views')}
      views={DATA_TABLE_VIEWS.map(id => ({
        id,
        label: t(`dataTable.document.view.${id}`),
        hint: t(`dataTable.document.viewHint.${id}`),
      }))}
      view={view}
      onView={next => (next === 'json' || file.adopt() ? setView(next) : undefined)}
      error={file.error ?? refusal}
      scId="dataTable.view"
    >
      {view === 'table' ? (
        <DataTableRows path={path} table={table} onCsvRefused={setRefusal} />
      ) : (
        <JsonSource
          value={file.source}
          label={t('dataTable.document.jsonLabel')}
          scId="dataTable.source"
          onChange={file.changeSource}
        />
      )}
    </FileEditor>
  )
}
