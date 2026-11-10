import { useTranslation } from 'react-i18next'
import { PropertySection } from '@/components/PropertySection'
import { QuietNote } from '@/components/QuietNote'
import { act, runAction } from '@/core/actions/registry'
import { HINT_LEFT } from '@/helpers/tooltip'
import { NAME_COLUMN, type DataRow, type DataTable } from '@/model/dataTable'
import { DraftNameField } from '@/components/DraftNameField'
import { DataValueField } from './DataValueField'

/** « Ligne »: the picked row's name, then one line per column. */
export function DataRowSection({
  path,
  table,
  row,
}: {
  path: string
  table: DataTable
  row: DataRow | null
}) {
  const { t } = useTranslation()
  return (
    <PropertySection
      title={t('dataTable.row.title')}
      description={t('dataTable.row.description')}
      scId="dataTable.row"
    >
      {row ? (
        <>
          <DraftNameField
            key={row.name}
            label={NAME_COLUMN}
            hint={HINT_LEFT(t('dataTable.row.nameHint'))}
            value={row.name}
            scId="dataTable.row.name"
            onCommit={async name => {
              const renamed = { path, key: row.name, name }
              return (await runAction('dataTable.renameRow', renamed, 'ui')).ok
            }}
          />
          {table.columns.map(column => (
            <DataValueField
              key={`${row.name}.${column.name}`}
              column={column}
              value={row.values[column.name]}
              fallback={column.default}
              label={column.name}
              // A file's line ends on browse and remove: no button there gives the default back.
              hint={t(
                column.type === 'asset'
                  ? 'dataTable.row.assetValueHint'
                  : 'dataTable.row.valueHint',
              )}
              scId={`dataTable.row.${column.name}`}
              onChange={value =>
                act(
                  'dataTable.setRow',
                  { path, key: row.name, values: { [column.name]: value } },
                  'ui',
                )
              }
            />
          ))}
        </>
      ) : (
        <QuietNote>{t('dataTable.row.none')}</QuietNote>
      )}
    </PropertySection>
  )
}
