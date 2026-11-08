import {
  mdiContentCut,
  mdiInvertColors,
  mdiSelectionDrag,
  mdiSquare,
  mdiSquareOutline,
  mdiTrashCanOutline,
} from '@mdi/js'
import { useSyncExternalStore } from 'react'
import { useTranslation } from 'react-i18next'
import { FIELD_CONTROLS } from '@/components/fieldDisabled'
import { PropertyRow } from '@/components/PropertyRow'
import { PropertySection } from '@/components/PropertySection'
import { fieldHandle } from '@/components/scHandle'
import { ToolButton } from '@/components/ToolButton'
import { act } from '@/core/actions/registry'
import { holdsPixels, type Layer } from '@/engines/canvas/canvasState'
import { ToggleRow } from '@/features/details/fields'
import { TIP_LEFT } from '@/helpers/tooltip'
import { canvasViewOf, toolOf, useCanvasViews } from '@/stores/canvasViews'
import { onPictureChange, refusalAt } from '../imageMenus'
import { pictureOperation, type PictureOperationId } from '../layerRules'
import { MASK_WORDS, type MaskWord } from './layerWords'

type MaskSectionProps = { path: string; layer: Layer }

type MaskOperation = Extract<
  PictureOperationId,
  'addMask' | 'addMaskFromSelection' | 'invertMask' | 'applyMask' | 'deleteMask'
>

/** One button of the section: its words, and the operation of the stack it runs. */
type Operation = {
  key: MaskWord
  icon: string
  operation: MaskOperation
  input?: Readonly<Record<string, unknown>>
}

/** Why `operation` waits on the picture at `path`, followed as the picture changes. */
const useRefusal = (path: string, operation: MaskOperation): string | null =>
  useSyncExternalStore(onPictureChange, () => refusalAt(path, operation))

/**
 * The armed layer's mask: given showing or hiding everything, or the selection; then switched off,
 * unlinked, painted, shown alone, inverted, applied or deleted — each the `image.*` action an agent
 * calls. A layer with no surface of its own to mask (a group, an adjustment) shows none of it.
 */
export function LayerMaskSection({ path, layer }: MaskSectionProps) {
  const { t } = useTranslation()
  const paintsMask = useCanvasViews(state => toolOf(state, path).paintsMask)
  const maskAlone = useCanvasViews(state => canvasViewOf(state, path).maskAlone)
  const refusals: Record<MaskOperation, string | null> = {
    addMask: useRefusal(path, 'addMask'),
    addMaskFromSelection: useRefusal(path, 'addMaskFromSelection'),
    invertMask: useRefusal(path, 'invertMask'),
    applyMask: useRefusal(path, 'applyMask'),
    deleteMask: useRefusal(path, 'deleteMask'),
  }
  if (!holdsPixels(layer)) return null

  const on = { path, layerId: layer.id }
  const button = ({ key, icon, operation, input }: Operation) => {
    const refusal = refusals[operation]
    const { action, input: always } = pictureOperation(operation)
    return (
      <ToolButton
        key={key}
        icon={icon}
        label={t(MASK_WORDS[key].label)}
        description={refusal ?? t(MASK_WORDS[key].hint)}
        tooltip={TIP_LEFT}
        acts
        disabled={refusal !== null}
        data-sc={fieldHandle(`image.mask.${key}`)}
        onClick={() => act(action, { ...on, ...always, ...input }, 'ui')}
      />
    )
  }

  const mask = layer.mask
  if (!mask)
    return (
      <PropertySection title={t('imageDetails.mask')} scId="image.mask">
        <PropertyRow label={t('imageDetails.maskAdd')}>
          <div className={FIELD_CONTROLS}>
            {(
              [
                { key: 'reveal', icon: mdiSquareOutline, operation: 'addMask' },
                { key: 'hide', icon: mdiSquare, operation: 'addMask', input: { fill: 'hide' } },
                { key: 'selection', icon: mdiSelectionDrag, operation: 'addMaskFromSelection' },
              ] satisfies Operation[]
            ).map(button)}
          </div>
        </PropertyRow>
      </PropertySection>
    )

  return (
    <PropertySection title={t('imageDetails.mask')} scId="image.mask">
      <ToggleRow
        label={t('imageDetails.maskEnabled')}
        hint={t('imageDetails.maskEnabledHint')}
        value={mask.enabled}
        scId="image.mask.enabled"
        onChange={enabled => act('image.setMask', { ...on, enabled }, 'ui')}
      />
      <ToggleRow
        label={t('imageDetails.maskLinked')}
        hint={t('imageDetails.maskLinkedHint')}
        value={mask.linked}
        scId="image.mask.linked"
        onChange={linked => act('image.setMask', { ...on, linked }, 'ui')}
      />
      <ToggleRow
        label={t('imageDetails.maskPaint')}
        hint={t('imageDetails.maskPaintHint')}
        value={paintsMask}
        scId="image.mask.paint"
        onChange={mask => act('image.setTool', { path, mask }, 'ui')}
      />
      <ToggleRow
        label={t('imageDetails.maskAlone')}
        hint={t('imageDetails.maskAloneHint')}
        value={maskAlone}
        scId="image.mask.alone"
        onChange={alone => act('image.setView', { path, maskAlone: alone }, 'ui')}
      />
      <PropertyRow label={t('imageDetails.maskOperations')}>
        <div className={FIELD_CONTROLS}>
          {(
            [
              { key: 'invert', icon: mdiInvertColors, operation: 'invertMask' },
              { key: 'apply', icon: mdiContentCut, operation: 'applyMask' },
              { key: 'delete', icon: mdiTrashCanOutline, operation: 'deleteMask' },
            ] satisfies Operation[]
          ).map(button)}
        </div>
      </PropertyRow>
    </PropertySection>
  )
}
