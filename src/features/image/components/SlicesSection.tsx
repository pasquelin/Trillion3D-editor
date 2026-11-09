import { mdiTrashCanOutline } from '@mdi/js'
import { useSyncExternalStore } from 'react'
import { useTranslation } from 'react-i18next'
import { FIELD_CONTROLS } from '@/components/fieldDisabled'
import { PropertyRow } from '@/components/PropertyRow'
import { PropertySection } from '@/components/PropertySection'
import { fieldHandle } from '@/components/scHandle'
import { SelectField } from '@/components/SelectField'
import { ToolButton } from '@/components/ToolButton'
import { act } from '@/core/actions/registry'
import type { Slice } from '@/engines/canvas/canvasState'
import { NumberRow, TextRow, Vec2Field } from '@/features/details/fields'
import { HINT_LEFT, TIP_LEFT } from '@/helpers/tooltip'
import { activeSliceOf, toolOf, useCanvasViews } from '@/stores/canvasViews'
import { onPictureChange, refusalAt } from '../imageMenus'
import { MAX_PICTURE_SIDE } from '../imageFiles'
import { usePictureVectors, type PictureVectors } from './frontPicture'

/** A picture not read yet holds none: the section waits as Details does. */
const NOTHING: PictureVectors = { paths: [], slices: [] }

/** The list's entry for no active slice. */
const NO_SLICE = '-'

/** A slice's size, side by side: each its words. Its corner is one pair, as a layer's place is. */
const SIZE: readonly { key: 'width' | 'height'; label: string; hint: string }[] = [
  { key: 'width', label: 'imageDetails.width', hint: 'imageDetails.sliceWidthHint' },
  { key: 'height', label: 'imageDetails.height', hint: 'imageDetails.sliceHeightHint' },
]

/**
 * The picture's slices, as a section of Details while the slice tool is armed or a slice exists:
 * which one is being set — the one the tool's grips pull — and its name, which names its file on
 * export, and its box in picture pixels; then its deletion. File › Export the picture › Slices
 * cuts them out. Each the `image.*` action an agent calls.
 */
export function SlicesSection({ path }: { path: string }) {
  const { t } = useTranslation()
  const state = usePictureVectors(path) ?? NOTHING
  const armed = useCanvasViews(views => toolOf(views, path).armed)
  const active = useCanvasViews(views => activeSliceOf(views, path, state))
  const refusal = useSyncExternalStore(onPictureChange, () => refusalAt(path, 'removeSlice'))
  if (state.slices.length === 0 && armed !== 'slice') return null
  const chosen = state.slices.find(one => one.id === active)
  const set = (slice: Slice, fields: Record<string, unknown>) =>
    act('image.setSlice', { path, sliceId: slice.id, ...fields }, 'ui')

  return (
    <PropertySection title={t('imageDetails.slices')} scId="image.slices">
      <SelectField<string>
        label={t('imageDetails.activeSlice')}
        hint={HINT_LEFT(t('imageDetails.activeSliceHint'))}
        value={active ?? NO_SLICE}
        options={[
          { value: NO_SLICE, label: t('imageDetails.noSlice') },
          ...state.slices.map(one => ({ value: one.id, label: one.name })),
        ]}
        scId="image.activeSlice"
        onChange={id =>
          act('image.selectSlice', { path, sliceId: id === NO_SLICE ? null : id }, 'ui')
        }
      />
      {chosen && (
        <>
          <TextRow
            label={t('imageDetails.sliceName')}
            hint={t('imageDetails.sliceNameHint')}
            value={chosen.name}
            scId="image.sliceName"
            onChange={name => {
              if (name.trim()) set(chosen, { name })
            }}
          />
          <Vec2Field
            label={t('imageDetails.position')}
            hint={t('imageDetails.slicePositionHint')}
            value={{ x: chosen.x, y: chosen.y }}
            step={1}
            scId="image.slice.position"
            onChange={({ x, y }) => set(chosen, { x, y })}
          />
          {SIZE.map(({ key, label, hint }) => (
            <NumberRow
              key={key}
              label={t(label)}
              hint={t(hint)}
              value={chosen[key]}
              min={1}
              max={MAX_PICTURE_SIDE}
              step={1}
              scId={`image.slice.${key}`}
              onChange={value => set(chosen, { [key]: value })}
            />
          ))}
        </>
      )}
      <PropertyRow label={t('imageDetails.sliceOperations')}>
        <div className={FIELD_CONTROLS}>
          <ToolButton
            icon={mdiTrashCanOutline}
            label={t('imageDetails.sliceDelete')}
            description={refusal ?? t('imageDetails.sliceDeleteHint')}
            tooltip={TIP_LEFT}
            acts
            disabled={refusal !== null}
            data-sc={fieldHandle('image.slice.delete')}
            onClick={() => act('image.removeSlice', { path }, 'ui')}
          />
        </div>
      </PropertyRow>
    </PropertySection>
  )
}
