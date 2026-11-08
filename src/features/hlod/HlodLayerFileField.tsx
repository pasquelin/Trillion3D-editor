import { mdiOpenInNew, mdiPlus } from '@mdi/js'
import { useMemo } from 'react'
import { useTranslation } from 'react-i18next'
import type { AssetType } from '@shared/domain/asset'
import { LinkFieldSlot } from '@/components/LinkField/LinkFieldSlot'
import { MenuButton } from '@/components/MenuButton'
import { MenuRow } from '@/components/MenuRow'
import { ResetButton } from '@/components/ResetButton'
import { SelectField } from '@/components/SelectField'
import { ToolButton } from '@/components/ToolButton'
import { act, runAction } from '@/core/actions/registry'
import { fileChoice } from '@/features/content/FilePicture'
import { KIND_ICON } from '@/features/content/kindStyle'
import { HINT_LEFT, HINT_RIGHT, TIP_LEFT } from '@/helpers/tooltip'
import { useProjectAssets } from '@/hooks/useProjectAssets'
import {
  HLOD_LAYER_EXTENSION,
  HLOD_LAYER_TEMPLATES,
  type HlodLayerTemplate,
} from '@/model/hlodLayer'
import { isRecord } from '@shared/guards'
import { basename } from '@/vfs/types'

/** What « none » is called, since a select needs a value for it. */
const NONE = ' '
const LAYERS: readonly AssetType[] = ['hlodLayer']

/** A layer file's name as a list shows it: its file name without the extension. */
export const layerTitle = (path: string) => basename(path).slice(0, -HLOD_LAYER_EXTENSION.length)

type HlodLayerFileFieldProps = {
  label: string
  hint: string
  /** The layer file held; null for none. */
  value: string | null
  /** What « none » means here: the engine's default chain, the scene's layer, or a chain's end. */
  noneLabel: string
  /** Whether the elements edited together disagree: « Multiple Values ». */
  mixed?: boolean
  disabled?: boolean
  scId: string
  onChange: (path: string | null) => void
  /** Leaving out a layer file it must not name: itself, as the parent of a layer. */
  except?: string
  /** Whether « + » also offers a whole chain, which the scene then takes as its default. */
  chain?: boolean
}

/**
 * An HLOD layer file picked as a material file is: the project's layers in a list, a layer dropped
 * from the Content Browser, a double-click or « open » to its tab, and « + » to make one and pick
 * it at once (`hlodLayer.create`), so nobody has to leave the panel to start.
 */
export function HlodLayerFileField({
  label,
  hint,
  value,
  noneLabel,
  mixed = false,
  disabled = false,
  scId,
  onChange,
  except,
  chain = false,
}: HlodLayerFileFieldProps) {
  const { t } = useTranslation()
  const layers = useProjectAssets('hlodLayer')
  // « Multiple Values » names no one layer to open.
  const open = value && !mixed ? () => act('files.open', { path: value }, 'ui') : undefined
  const options = useMemo(
    () => [
      { value: NONE, label: noneLabel },
      ...layers.filter(path => path !== except).map(path => fileChoice(path, layerTitle(path))),
      ...(value === null || layers.includes(value)
        ? []
        : [{ value, label: t('compile.hlodFile.missing', { name: basename(value) }) }]),
    ],
    [except, layers, noneLabel, t, value],
  )
  // Made, picked here and opened in its tab, so its recipe is seen at once.
  const create = async (template: HlodLayerTemplate) => {
    const made = await runAction('hlodLayer.create', { template }, 'ui')
    if (made.ok && isRecord(made.data) && typeof made.data.path === 'string')
      onChange(made.data.path)
  }
  const rows = (close: () => void) => [
    ...(chain
      ? [
          <MenuRow
            key="chain"
            label={t('compile.hlodFile.chain')}
            icon={KIND_ICON.hlodLayer}
            tip={HINT_RIGHT(t('compile.hlodFile.chainHint'))}
            onSelect={() => {
              act('hlodLayer.createChain', {}, 'ui')
              close()
            }}
          />,
        ]
      : []),
    ...HLOD_LAYER_TEMPLATES.map(template => (
      <MenuRow
        key={template}
        label={t(`documents.hlodLayerTemplates.${template}`)}
        icon={KIND_ICON.hlodLayer}
        tip={HINT_RIGHT(t(`documents.hlodLayerTemplateHints.${template}`))}
        onSelect={() => {
          void create(template)
          close()
        }}
      />
    )),
  ]

  return (
    <LinkFieldSlot
      accepts={LAYERS}
      onDrop={asset => {
        if (!disabled && asset.id !== except) onChange(asset.id)
      }}
      onDoubleClick={open}
    >
      <SelectField<string>
        label={label}
        value={mixed ? null : (value ?? NONE)}
        unnamedLabel={t('details.multipleValues')}
        options={options}
        hint={HINT_LEFT(hint)}
        scId={scId}
        disabled={disabled}
        onChange={path => onChange(path === NONE ? null : path)}
        actions={
          <>
            <ResetButton onReset={value === null && !mixed ? undefined : () => onChange(null)} />
            {open && (
              <ToolButton
                icon={mdiOpenInNew}
                label={t('compile.hlodFile.open')}
                description={t('compile.hlodFile.openHint')}
                tooltip={TIP_LEFT}
                variant="header"
                onClick={open}
              />
            )}
            {!disabled && (
              <MenuButton
                icon={mdiPlus}
                label={t('compile.hlodFile.create')}
                description={t('compile.hlodFile.createHint')}
                tooltip={TIP_LEFT}
                variant="header"
                acts
                rowCount={HLOD_LAYER_TEMPLATES.length + (chain ? 1 : 0)}
                opensOnClick
                rows={rows}
              />
            )}
          </>
        }
      />
    </LinkFieldSlot>
  )
}
