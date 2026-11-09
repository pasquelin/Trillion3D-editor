import { mdiOpenInNew, mdiPlus } from '@mdi/js'
import { useContext, useMemo } from 'react'
import { useTranslation } from 'react-i18next'
import type { AssetType } from '@shared/domain/asset'
import { DropAimContext } from '@/components/AssetDropTarget'
import { landMade } from '@/components/LinkField/fileSlot'
import { LinkFieldSlot } from '@/components/LinkField/LinkFieldSlot'
import { MenuButton } from '@/components/MenuButton'
import { MenuRow } from '@/components/MenuRow'
import { choiceOf, chosen, DEFAULT_CHOICE } from '@/components/selectChoice'
import { SelectField } from '@/components/SelectField'
import { ToolButton } from '@/components/ToolButton'
import { act } from '@/core/actions/registry'
import { isRecord } from '@shared/guards'
import { fileChoice } from '@/features/content/FilePicture'
import { KIND_ICON } from '@/features/content/kindStyle'
import { entriesOf } from '@/features/library/libraryCatalog'
import { HINT_LEFT, HINT_RIGHT, TIP_LEFT } from '@/helpers/tooltip'
import { useProjectAssets } from '@/hooks/useProjectAssets'
import { documentStemOf } from '@/model/project'
import { layerNameOf } from './layerFamily'

const LAYERS: readonly AssetType[] = ['hlodLayer']
const TEMPLATES = entriesOf('hlodLayer')
const NONE: readonly string[] = []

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
  /**
   * The layer files it must not name: a layer itself, and those whose chain comes back to it,
   * as its parent.
   */
  except?: readonly string[]
  /** Whether « + » also offers a whole chain, whose first layer this field then picks. */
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
  except = NONE,
  chain = false,
}: HlodLayerFileFieldProps) {
  const { t } = useTranslation()
  const layers = useProjectAssets('hlodLayer')
  // « Multiple Values » names no one layer to open.
  const open = value && !mixed ? () => act('files.open', { path: value }, 'ui') : undefined
  const options = useMemo(
    () => [
      { value: DEFAULT_CHOICE, label: noneLabel },
      // The one held stays listed even where it may not be picked: what is to change is seen.
      ...layers
        .filter(path => path === value || !except.includes(path))
        .map(path => ({ ...fileChoice(path, documentStemOf(path)), value: choiceOf(path) })),
      ...(value === null || layers.includes(value)
        ? []
        : // A layer the list names but no file holds stays seen, to be kept or put right.
          [
            {
              value: choiceOf(value),
              label: t('compile.hlodFile.missing', { name: layerNameOf(value) }),
            },
          ]),
    ],
    [except, layers, noneLabel, t, value],
  )
  // Made, picked here as a drop on this field lands, and opened in its tab: its recipe in sight.
  const aimAt = useContext(DropAimContext)
  const create = (template: string) => landMade(aimAt, 'hlodLayer.create', { template }, onChange)
  // The chain's nearest layer, picked here as one layer is: this field's own, scene's or actor's.
  const createChain = () =>
    landMade(aimAt, 'hlodLayer.createChain', { take: false }, onChange, data => {
      const head = isRecord(data) && Array.isArray(data.paths) ? data.paths[0] : null
      return typeof head === 'string' ? head : null
    })
  const rows = (close: () => void) => [
    ...(chain
      ? [
          <MenuRow
            key="chain"
            label={t('compile.hlodFile.chain')}
            icon={KIND_ICON.hlodLayer}
            tip={HINT_RIGHT(t('compile.hlodFile.chainHint'))}
            onSelect={() => {
              void createChain()
              close()
            }}
          />,
        ]
      : []),
    // The starting points as the library shows them: the same words and pictures.
    ...TEMPLATES.map(entry => (
      <MenuRow
        key={entry.id}
        label={t(entry.caption)}
        icon={entry.icon}
        tip={HINT_RIGHT(t(entry.hint))}
        onSelect={() => {
          void create(entry.id)
          close()
        }}
      />
    )),
  ]

  return (
    <LinkFieldSlot
      accepts={LAYERS}
      onDrop={asset => {
        if (!disabled && !except.includes(asset.id)) onChange(asset.id)
      }}
      onDoubleClick={open}
    >
      <SelectField<string>
        label={label}
        value={mixed ? null : choiceOf(value)}
        unnamedLabel={t('details.multipleValues')}
        options={options}
        hint={HINT_LEFT(hint)}
        scId={scId}
        disabled={disabled}
        onChange={path => onChange(chosen(path))}
        resettable
        onReset={value === null && !mixed ? undefined : () => onChange(null)}
        actions={
          <>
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
                label={t('documents.newByKind.hlodLayer')}
                description={t('compile.hlodFile.createHint')}
                tooltip={TIP_LEFT}
                variant="header"
                acts
                rowCount={TEMPLATES.length + (chain ? 1 : 0)}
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
