import { mdiFilterVariant, mdiPlus, mdiTrashCanOutline } from '@mdi/js'
import { useTranslation } from 'react-i18next'
import { MenuButton } from '@/components/MenuButton'
import { MenuRow } from '@/components/MenuRow'
import { PropertyRow } from '@/components/PropertyRow'
import { PropertySection } from '@/components/PropertySection'
import { QuietNote } from '@/components/QuietNote'
import { SelectField } from '@/components/SelectField'
import { ToolButton } from '@/components/ToolButton'
import { act, runAction } from '@/core/actions/registry'
import { KIND_ICON, KIND_INK } from '@/features/content/kindStyle'
import { HINT_LEFT, HINT_RIGHT, TIP_BOTTOM, TIP_LEFT } from '@/helpers/tooltip'
import {
  DATA_ASSET_KINDS,
  DATA_COLUMN_TYPES,
  FRESH_DEFAULT,
  type DataAssetKind,
  type DataColumn,
  type DataColumnType,
  type DataTable,
  type DataValue,
} from '@/model/dataTable'
import type { ColumnPatch } from '@/model/dataTableEdits'
import { uniqueName } from '@/model/factory'
import { DataNameField } from './DataNameField'
import { DataValueField } from './DataValueField'

/**
 * « Colonnes »: add, rename, type, default, remove, listed as a particle system's user parameters
 * are (`ParticleParameters`). The first column, `Name`, is the rows' key and is not listed.
 */
export function DataColumnsSection({ path, table }: { path: string; table: DataTable }) {
  const { t } = useTranslation()
  const add = (type: DataColumnType) => {
    // Without a space: a script reads it as a field, `row.Number2`.
    const name = uniqueName(
      t(`dataTable.columns.stems.${type}`),
      table.columns.map(column => column.name),
      { separator: '' },
    )
    act('dataTable.addColumn', { path, column: { name, type } }, 'ui')
  }
  return (
    <PropertySection
      title={t('dataTable.columns.title')}
      description={t('dataTable.columns.description')}
      scId="dataTable.columns"
      actions={
        <MenuButton
          icon={mdiPlus}
          label={t('dataTable.columns.add')}
          description={t('dataTable.columns.addHint')}
          tooltip={TIP_BOTTOM}
          variant="header"
          rowCount={DATA_COLUMN_TYPES.length}
          opensOnClick
          rows={close =>
            DATA_COLUMN_TYPES.map(type => (
              <MenuRow
                key={type}
                label={t(`dataTable.types.${type}`)}
                tip={HINT_RIGHT(t(`dataTable.typeHints.${type}`))}
                onSelect={() => {
                  add(type)
                  close()
                }}
              />
            ))
          }
        />
      }
    >
      {table.columns.length === 0 && <QuietNote>{t('dataTable.columns.empty')}</QuietNote>}
      {table.columns.map(column => (
        <ColumnLines key={column.name} path={path} column={column} />
      ))}
    </PropertySection>
  )
}

function ColumnLines({ path, column }: { path: string; column: DataColumn }) {
  const { t } = useTranslation()
  const set = (patch: ColumnPatch) =>
    act('dataTable.setColumn', { path, name: column.name, patch }, 'ui')
  const scId = `dataTable.columns.${column.name}`
  return (
    <>
      <DataNameField
        label={t('dataTable.columns.name')}
        hint={HINT_LEFT(t('dataTable.columns.nameHint'))}
        value={column.name}
        scId={`${scId}.name`}
        className="mt-1"
        onCommit={async name =>
          (await runAction('dataTable.setColumn', { path, name: column.name, patch: { name } })).ok
        }
        actions={
          <ToolButton
            icon={mdiTrashCanOutline}
            label={t('dataTable.columns.remove')}
            description={t('dataTable.columns.removeHint')}
            tooltip={TIP_LEFT}
            variant="row"
            onClick={() => act('dataTable.removeColumn', { path, name: column.name }, 'ui')}
          />
        }
      />
      <SelectField
        label={t('dataTable.columns.type')}
        hint={HINT_LEFT(
          `${t('dataTable.columns.typeHint')} ${t(`dataTable.typeHints.${column.type}`)}`,
        )}
        scId={`${scId}.type`}
        value={column.type}
        options={DATA_COLUMN_TYPES.map(type => ({
          value: type,
          label: t(`dataTable.types.${type}`),
        }))}
        onChange={type => set({ type })}
      />
      <DataValueField
        column={column}
        value={column.default}
        fallback={FRESH_DEFAULT[column.type]}
        label={t('dataTable.columns.default')}
        hint={t('dataTable.columns.defaultHint')}
        scId={`${scId}.default`}
        onChange={(value: DataValue) => set({ default: value })}
      />
      {column.type === 'asset' && (
        <AcceptedKinds accepts={column.accepts} onChange={accepts => set({ accepts })} />
      )}
    </>
  )
}

/** Which asset kinds the column takes, ticked in a menu; none ticked takes every file. */
function AcceptedKinds({
  accepts,
  onChange,
}: {
  accepts: readonly DataAssetKind[]
  onChange: (accepts: readonly DataAssetKind[]) => void
}) {
  const { t } = useTranslation()
  return (
    <PropertyRow
      label={t('dataTable.columns.accepts')}
      actions={
        <MenuButton
          icon={mdiFilterVariant}
          label={t('dataTable.columns.acceptsChoose')}
          description={t('dataTable.columns.acceptsHint')}
          tooltip={TIP_LEFT}
          variant="header"
          rowCount={DATA_ASSET_KINDS.length}
          opensOnClick
          rows={() =>
            DATA_ASSET_KINDS.map(kind => (
              <MenuRow
                key={kind}
                label={t(`content.kinds.${kind}`)}
                icon={KIND_ICON[kind]}
                ink={KIND_INK[kind]}
                checked={accepts.includes(kind)}
                tick="on-off"
                tip={HINT_RIGHT(t('dataTable.columns.acceptsRowHint'))}
                onSelect={() =>
                  onChange(
                    accepts.includes(kind)
                      ? accepts.filter(one => one !== kind)
                      : [...accepts, kind],
                  )
                }
              />
            ))
          }
        />
      }
    >
      {accepts.length > 0
        ? accepts.map(kind => t(`content.kinds.${kind}`)).join(', ')
        : t('dataTable.columns.acceptsAny')}
    </PropertyRow>
  )
}
