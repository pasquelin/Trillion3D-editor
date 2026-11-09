import { useMemo } from 'react'
import { useTranslation } from 'react-i18next'
import { BLEND_MODES, type BlendMode } from '@shared/domain/canvasBlend'
import { snap } from '@shared/numeric'
import { TO_DEGREES } from '@shared/vec3'
import { PropertyRow } from '@/components/PropertyRow'
import { PropertySection } from '@/components/PropertySection'
import { SelectField } from '@/components/SelectField'
import { SliderField } from '@/components/SliderField'
import { act } from '@/core/actions/registry'
import { EDIT_GESTURE } from '@/core/gesture'
import {
  IDENTITY,
  isGroup,
  layerBelow,
  layerById,
  LOCK_KEYS,
  type Layer,
} from '@/engines/canvas/canvasState'
import { NumberRow, ToggleRow, Vec2Field } from '@/features/details/fields'
import { resetTo } from '@/helpers/resetTo'
import { HINT_LEFT } from '@/helpers/tooltip'
import { blendRefusal, refusalWords } from '../layerRules'
import { AdjustmentSettings } from './AdjustmentSettings'
import { usePickedLayers, type PictureStack } from './frontPicture'
import { LayerMaskSection } from './LayerMaskSection'
import { LayerShapeSection } from './LayerShapeSection'
import { BLEND_NAMES, KIND_NAMES, LOCK_WORDS } from './layerWords'

type LayerDetailsProps = { path: string; state: PictureStack; layer: Layer }

/** An opacity nobody has touched. */
const FULL = 1

/** Degrees as a field shows them: the radians the layer stores, without their float dust. */
const degreesOf = (radians: number): number => snap(radians * TO_DEGREES, 1e-4)

/** Whether the layers picked differ on a field: Details then says « Multiple Values ». */
const differ = <K extends keyof Layer>(layers: readonly Layer[], key: K): boolean =>
  layers.some(one => one[key] !== layers[0]?.[key])

/**
 * The armed layer, read out and edited — AI Desktop Studio's `LayerInspector`, through
 * `image.setLayer`. No word of a caption here: its text and type are the Text panel's, and one
 * control in two places is one too many. With several layers picked, the blend and the opacities
 * are set on all of them, as Details sets a field on several actors.
 */
export function LayerDetails({ path, state, layer }: LayerDetailsProps) {
  const { t } = useTranslation()
  const pickedIds = usePickedLayers(path, state)
  const picked = useMemo(
    () => pickedIds.flatMap(id => layerById(state, id) ?? []),
    [pickedIds, state],
  )
  const several = picked.length > 1
  const set = (fields: Record<string, unknown>) =>
    act('image.setLayer', { path, layerId: layer.id, ...fields }, 'ui')
  const setAll = (fields: Record<string, unknown>) =>
    several ? act('image.setLayer', { path, layerIds: pickedIds, ...fields }, 'ui') : set(fields)
  // Clipping cuts a layer by the one under it: with none, the switch has nothing to act on.
  const nothingBelow = layerBelow(state.layers, layer.id) === null && !layer.clipped
  const mixedBlend = differ(picked, 'blend')
  const mixedOpacity = differ(picked, 'opacity')
  const mixedFill = differ(picked, 'fillOpacity')

  return (
    <>
      <PropertySection title={t('imageDetails.layer')} scId="image.layer">
        <PropertyRow label={t('imageDetails.name')}>{layer.name}</PropertyRow>
        <PropertyRow label={t('imageDetails.kind')}>{t(KIND_NAMES[layer.kind])}</PropertyRow>
        {several && (
          <PropertyRow label={t('imageDetails.picked')}>
            <span {...HINT_LEFT(t('imageDetails.pickedHint'))}>
              {t('imageDetails.pickedCount', { count: picked.length })}
            </span>
          </PropertyRow>
        )}
      </PropertySection>

      <PropertySection title={t('imageDetails.compositing')} scId="image.compositing">
        <SelectField<BlendMode>
          label={t('imageDetails.blend')}
          hint={HINT_LEFT(
            [t('imageDetails.blendHint'), state.depth && refusalWords('floatBlend')]
              .filter(Boolean)
              .join(' '),
          )}
          value={mixedBlend ? null : layer.blend}
          unnamedLabel={t('details.multipleValues')}
          // On a float picture, the blends that read tones under 1 greyed, saying why (rule 9).
          options={BLEND_MODES.map(mode => {
            const refused = blendRefusal(state, mode)
            return {
              value: mode,
              label: t(BLEND_NAMES[mode]),
              ...(refused ? { disabled: true, tip: refusalWords(refused) } : {}),
            }
          })}
          scId="image.blend"
          onChange={blend => setAll({ blend })}
        />
        <SliderField
          {...EDIT_GESTURE}
          label={t('imageDetails.opacity')}
          hint={HINT_LEFT(t('imageDetails.opacityHint'))}
          value={layer.opacity}
          mixed={mixedOpacity}
          min={0}
          max={1}
          step={0.01}
          scId="image.opacity"
          onChange={opacity => setAll({ opacity })}
          // Mixed, a reset is live: it brings them all back to full.
          onReset={resetTo(mixedOpacity ? null : layer.opacity, FULL, opacity =>
            setAll({ opacity }),
          )}
        />
        <SliderField
          {...EDIT_GESTURE}
          label={t('imageDetails.fillOpacity')}
          hint={HINT_LEFT(t('imageDetails.fillOpacityHint'))}
          value={layer.fillOpacity}
          mixed={mixedFill}
          min={0}
          max={1}
          step={0.01}
          scId="image.fillOpacity"
          onChange={fillOpacity => setAll({ fillOpacity })}
          onReset={resetTo(mixedFill ? null : layer.fillOpacity, FULL, fillOpacity =>
            setAll({ fillOpacity }),
          )}
        />
        <ToggleRow
          label={t('imageDetails.clipped')}
          hint={t('imageDetails.clippedHint')}
          blocked={nothingBelow ? t('imageDetails.clippedNone') : undefined}
          value={layer.clipped}
          scId="image.clipped"
          onChange={clipped => set({ clipped })}
        />
      </PropertySection>

      <PropertySection title={t('imageDetails.locks')} scId="image.locks">
        {LOCK_KEYS.map(key => (
          <ToggleRow
            key={key}
            label={t(LOCK_WORDS[key].label)}
            hint={t(LOCK_WORDS[key].hint)}
            value={layer.locked[key]}
            scId={`image.lock.${key}`}
            onChange={value => set({ locked: { [key]: value } })}
          />
        ))}
      </PropertySection>

      <LayerMaskSection path={path} layer={layer} />

      {layer.kind === 'shape' && <LayerShapeSection path={path} layer={layer} />}

      {layer.kind === 'adjustment' && (
        <AdjustmentSettings
          path={path}
          kind={layer.adjustment}
          params={layer.params}
          target={{ layerId: layer.id }}
        />
      )}

      <TransformSection layer={layer} set={set} />
    </>
  )
}

/**
 * Where the layer sits, in picture pixels and degrees. A group has no pixels of its own but it
 * has a place: it carries its children. A locked position greys the lot, saying where to open it.
 * The pairs are the level's vector fields, each axis in its colour: a coordinate reads the same
 * in both editors.
 */
function TransformSection({
  layer,
  set,
}: {
  layer: Layer
  set: (fields: Record<string, unknown>) => void
}) {
  const { t } = useTranslation()
  const { transform } = layer
  const blocked = layer.locked.position ? t('imageDetails.positionLocked') : undefined
  return (
    <PropertySection title={t('imageDetails.transform')} scId="image.transform">
      <Vec2Field
        label={t('imageDetails.position')}
        value={{ x: transform.x, y: transform.y }}
        defaults={{ x: IDENTITY.x, y: IDENTITY.y }}
        step={1}
        blocked={blocked}
        hint={t('imageDetails.positionHint')}
        scId="image.position"
        onChange={set}
      />
      <NumberRow
        label={t('imageDetails.rotation')}
        hint={t('imageDetails.rotationHint')}
        blocked={blocked}
        value={degreesOf(transform.rotation)}
        fallback={degreesOf(IDENTITY.rotation)}
        step={1}
        scId="image.rotation"
        onChange={rotation => set({ rotation })}
      />
      <Vec2Field
        label={t('imageDetails.scale')}
        value={{ x: transform.scaleX, y: transform.scaleY }}
        defaults={{ x: IDENTITY.scaleX, y: IDENTITY.scaleY }}
        step={0.1}
        blocked={blocked}
        hint={t('imageDetails.scaleHint')}
        scId="image.scale"
        onChange={({ x, y }) => set({ scaleX: x, scaleY: y })}
        // The one pair a link belongs on, as in the level: linking a position would drag the
        // layer along a diagonal through the corner.
        lockable
      />
      {isGroup(layer) && (
        <PropertyRow label={t('imageDetails.children')}>{layer.children.length}</PropertyRow>
      )}
    </PropertySection>
  )
}
