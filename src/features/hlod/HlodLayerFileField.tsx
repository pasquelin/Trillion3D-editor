import { useContext } from 'react'
import { useTranslation } from 'react-i18next'
import type { AssetType } from '@shared/domain/asset'
import { isRecord } from '@shared/guards'
import { DropAimContext } from '@/components/AssetDropTarget'
import { AssetField } from '@/components/AssetField/AssetField'
import { landMade } from '@/components/AssetField/assetLanding'
import { KIND_ICON } from '@/features/content/kindStyle'
import { entriesOf } from '@/features/library/libraryCatalog'
import { HINT_LEFT } from '@/helpers/tooltip'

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
  /** Greyed, `hint` then saying what to do first (rule 9). */
  disabled?: boolean
  scId: string
  onChange: (path: string | null) => void
  /**
   * The layer files it must not name: a layer itself, and those whose chain comes back to it,
   * as its parent.
   */
  except?: readonly string[]
  /** Whether a new layer may also be a whole chain, whose first layer this field then picks. */
  chain?: boolean
}

/**
 * An HLOD layer file, on the editor's one asset field: the project's layers, a layer dropped from
 * the Content Browser, and at the foot of the list a new layer from each of the library's starting
 * points (`hlodLayer.create`) or a whole chain (`hlodLayer.createChain`), made and picked at once
 * so nobody has to leave the panel to start.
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
  // Made, picked here as a drop on this field lands, and opened in its tab: its recipe in sight.
  const aimAt = useContext(DropAimContext)
  const create = (template: string) => landMade(aimAt, 'hlodLayer.create', { template }, onChange)
  // The chain's nearest layer, picked here as one layer is: this field's own, scene's or actor's.
  const createChain = () =>
    landMade(aimAt, 'hlodLayer.createChain', { take: false }, onChange, data => {
      const head = isRecord(data) && Array.isArray(data.paths) ? data.paths[0] : null
      return typeof head === 'string' ? head : null
    })

  return (
    <AssetField
      label={label}
      value={mixed ? null : value}
      unnamedLabel={mixed ? t('details.multipleValues') : undefined}
      accepts={LAYERS}
      without={except}
      emptyLabel={noneLabel}
      hint={HINT_LEFT(hint)}
      waiting={disabled ? hint : undefined}
      scId={scId}
      onChange={onChange}
      // A layer whose chain comes back here is refused, dropped as picked.
      onDropAsset={asset => !except.includes(asset.id) && onChange(asset.id)}
      resettable
      onReset={value === null && !mixed ? undefined : () => onChange(null)}
      create={[
        ...(chain
          ? [
              {
                label: t('compile.hlodFile.chain'),
                hint: t('compile.hlodFile.chainHint'),
                icon: KIND_ICON.hlodLayer,
                run: () => void createChain(),
              },
            ]
          : []),
        // The starting points as the library shows them: the same words and pictures.
        ...TEMPLATES.map(entry => ({
          label: t(entry.caption),
          hint: t(entry.hint),
          icon: entry.icon,
          run: () => void create(entry.id),
        })),
      ]}
    />
  )
}
