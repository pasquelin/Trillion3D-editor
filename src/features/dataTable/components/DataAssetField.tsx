import { useTranslation } from 'react-i18next'
import { LinkFieldActions } from '@/components/LinkField/LinkFieldActions'
import { LinkFieldSlot } from '@/components/LinkField/LinkFieldSlot'
import { SelectField } from '@/components/SelectField'
import { fileChoice } from '@/features/content/FilePicture'
import { openFile } from '@/features/document/documentKinds'
import { mountedAssetPicker } from '@/features/shell/assetPicker'
import { HINT_LEFT } from '@/helpers/tooltip'
import { useProjectAssets } from '@/hooks/useProjectAssets'
import { DATA_ASSET_KINDS, type DataAssetKind } from '@/model/dataTable'

type DataAssetFieldProps = {
  label: string
  /** What the slot does, in one sentence: the tooltip on its name. */
  hint: string
  /** The project path it holds, or null. */
  value: string | null
  onChange: (path: string | null) => void
  /** The kinds it takes; none listed takes every file. */
  accepts: readonly DataAssetKind[]
  scId?: string
}

/**
 * A project file picked from the kinds an asset column takes, built as a material slot is
 * (`MaterialFileField`): the list, the picker window, a drop from the Content Browser, a
 * double-click that opens the file. Two buttons, the most a line's end column holds.
 */
export function DataAssetField({
  label,
  hint,
  value,
  onChange,
  accepts,
  scId,
}: DataAssetFieldProps) {
  const { t } = useTranslation()
  const kinds = accepts.length > 0 ? accepts : DATA_ASSET_KINDS
  const paths = useProjectAssets(...kinds)
  const open = value ? () => void openFile(value) : undefined
  const noneLabel = t('dataTable.asset.none')

  const browse = (): void => {
    const picker = mountedAssetPicker()
    if (!picker) return
    void picker({ accepts: kinds, label }).then(path => {
      if (path !== null) onChange(path)
    })
  }

  return (
    <LinkFieldSlot accepts={kinds} onDrop={asset => onChange(asset.id)} onDoubleClick={open}>
      <SelectField
        label={label}
        scId={scId}
        hint={HINT_LEFT(hint)}
        value={value ?? ''}
        options={[
          { value: '', label: noneLabel },
          ...(value !== null && !paths.includes(value)
            ? [{ value, label: t('dataTable.asset.missing'), disabled: true }]
            : []),
          ...paths.map(path => fileChoice(path)),
        ]}
        onChange={path => onChange(path === '' ? null : path)}
        actions={
          <LinkFieldActions
            browse={{
              label: t('dataTable.asset.browse'),
              hint: t('dataTable.asset.browseHint'),
              run: browse,
            }}
            clearLabel={t('dataTable.asset.clear')}
            emptyLabel={noneLabel}
            value={value}
            onClear={() => onChange(null)}
          />
        }
      />
    </LinkFieldSlot>
  )
}
