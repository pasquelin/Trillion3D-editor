import { useTranslation } from 'react-i18next'
import { AssetField } from '@/components/AssetField/AssetField'
import { ColorField } from '@/components/ColorField'
import { NumberField } from '@/components/NumberField'
import { TextField } from '@/components/TextField'
import { ToggleField } from '@/components/ToggleField'
import { EDIT_GESTURE } from '@/core/gesture'
import { resetTo } from '@/helpers/resetTo'
import { HINT_LEFT } from '@/helpers/tooltip'
import { AssetKind } from '@shared/domain/assetKind'
import type { DataColumn, DataValue } from '@/model/dataTable'

/** One value of a column's type, drawn by the property control of that type. */
export function DataValueField({
  column,
  value,
  label,
  hint,
  fallback,
  scId,
  onChange,
}: {
  column: DataColumn
  value: DataValue | undefined
  label: string
  /** What the field does, in one sentence: its tooltip, never a copy of its label. */
  hint: string
  /** What its reset puts back. */
  fallback?: DataValue
  scId: string
  onChange: (value: DataValue) => void
}) {
  const { t } = useTranslation()
  const tip = HINT_LEFT(hint)
  const shared = { label, hint: tip, scId }
  if (column.type === 'number') {
    const held = typeof value === 'number' ? value : column.default
    return (
      <NumberField
        {...EDIT_GESTURE}
        {...shared}
        value={held}
        onReset={resetTo<DataValue>(held, fallback, onChange)}
        onChange={onChange}
      />
    )
  }
  if (column.type === 'boolean') {
    const held = typeof value === 'boolean' ? value : column.default
    return (
      <ToggleField
        {...shared}
        value={held}
        onReset={resetTo<DataValue>(held, fallback, onChange)}
        onChange={onChange}
      />
    )
  }
  if (column.type === 'color') {
    const held = typeof value === 'string' ? value : column.default
    return (
      <ColorField
        {...EDIT_GESTURE}
        {...shared}
        value={held}
        onReset={resetTo<DataValue>(held, fallback, onChange)}
        onChange={onChange}
      />
    )
  }
  if (column.type === 'asset')
    return (
      <AssetField
        label={label}
        hint={tip}
        scId={scId}
        value={typeof value === 'string' ? value : null}
        // None named takes every file a column can hold.
        accepts={column.accepts.length > 0 ? column.accepts : AssetKind.options}
        emptyLabel={t('dataTable.asset.none')}
        onChange={onChange}
      />
    )
  const held = typeof value === 'string' ? value : column.default
  return (
    <TextField
      {...EDIT_GESTURE}
      {...shared}
      value={held}
      onReset={resetTo<DataValue>(held, fallback, onChange)}
      onChange={onChange}
    />
  )
}
