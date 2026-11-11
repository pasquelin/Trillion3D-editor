import { mdiFormatText } from '@mdi/js'
import { useTranslation } from 'react-i18next'
import { colourOf } from '@shared/domain/color'
import { EMBEDDED_FONTS } from '@shared/domain/font'
import { EmptyState } from '@/components/EmptyState'
import { PANEL_SCROLL } from '@/components/panelStyles'
import { PropertySection } from '@/components/PropertySection'
import { SelectField } from '@/components/SelectField'
import { act } from '@/core/actions/registry'
import {
  DEFAULT_LINE_HEIGHT,
  DEFAULT_TEXT_SIZE,
  layerById,
  TEXT_RANGE,
  TEXT_SIDES,
  type TextAlong,
  type TextLayer,
} from '@/engines/canvas/canvasState'
import { ChoiceRow, ColorRow, NumberRow } from '@/features/details/fields'
import { HINT_LEFT } from '@/helpers/tooltip'
import { toolOf, useCanvasViews } from '@/stores/canvasViews'
import { MAX_PICTURE_SIDE } from '../imageFiles'
import { holdsLight } from '../layerRules'
import { useFrontPicture, usePictureStack } from './frontPicture'
import { IntensityRow } from './IntensityRow'
import { TextParagraphSection } from './TextParagraphSection'

/**
 * How the armed caption of the picture in front is SET — the panel a type tool needs open while it
 * types, beside the stack rather than inside Details: a Details folded away would take it along.
 * Its words are typed on the picture. Every field is `image.setText`.
 */
export function TextPanel() {
  const { t } = useTranslation()
  const path = useFrontPicture()
  const state = usePictureStack(path)
  const armed = state ? layerById(state, state.activeLayerId) : null
  const tool = useCanvasViews(views => (path === null ? null : toolOf(views, path).armed))

  if (path === null) return <EmptyState icon={mdiFormatText} message={t('text.noPicture')} />
  if (state === null) return <EmptyState icon={mdiFormatText} message={t('image.loading')} />
  if (armed?.kind !== 'text')
    return (
      <EmptyState
        icon={mdiFormatText}
        message={t('text.noCaption')}
        // The way out, while a tool that sets one is not already armed.
        action={
          tool === 'text' || tool === 'textPath'
            ? undefined
            : {
                label: t('text.armTool'),
                hint: t('text.armToolHint'),
                onClick: () => act('image.setTool', { path, tool: 'text' }, 'ui'),
              }
        }
      />
    )

  return (
    <div className={PANEL_SCROLL}>
      <CharacterSection path={path} layer={armed} light={holdsLight(state)} />
      {/* Words on a path run on one line along it: they have no box, and wrap nowhere. */}
      {armed.along ? (
        <TextAlongSection path={path} layer={armed} along={armed.along} />
      ) : (
        <TextParagraphSection path={path} layer={armed} />
      )}
    </div>
  )
}

/** Where words on a path run: how far along it they start, and which side they stand on. */
function TextAlongSection({
  path,
  layer,
  along,
}: {
  path: string
  layer: TextLayer
  along: TextAlong
}) {
  const { t } = useTranslation()
  const set = (fields: Record<string, unknown>) =>
    act('image.setText', { path, layerId: layer.id, ...fields }, 'ui')

  return (
    <PropertySection title={t('text.along')} scId="text.along">
      <NumberRow
        label={t('text.offset')}
        hint={t('text.offsetHint')}
        value={along.offset}
        fallback={0}
        min={0}
        step={1}
        scId="text.offset"
        onChange={offset => set({ offset })}
      />
      <ChoiceRow
        label={t('text.side')}
        hint={t('text.sideHint')}
        value={along.side}
        options={TEXT_SIDES}
        prefix="text.sides"
        scId="text.side"
        onChange={side => set({ side })}
      />
    </PropertySection>
  )
}

/**
 * What a letter is drawn with: its face, its body, its leading, its tracking and its ink — on a
 * float picture (`light`), how far past white its light goes too.
 */
function CharacterSection({
  path,
  layer,
  light,
}: {
  path: string
  layer: TextLayer
  light: boolean
}) {
  const { t } = useTranslation()
  const set = (fields: Record<string, unknown>) =>
    act('image.setText', { path, layerId: layer.id, ...fields }, 'ui')

  return (
    <PropertySection title={t('text.character')} scId="text.character">
      <SelectField<string>
        label={t('text.font')}
        hint={HINT_LEFT(t('text.fontHint'))}
        value={layer.font.family}
        options={EMBEDDED_FONTS.map(font => ({ value: font.family, label: font.family }))}
        scId="text.font"
        onChange={font => set({ font })}
      />
      <NumberRow
        label={t('text.size')}
        hint={t('text.sizeHint')}
        value={layer.size}
        fallback={DEFAULT_TEXT_SIZE}
        min={1}
        max={MAX_PICTURE_SIDE}
        step={1}
        scId="text.size"
        onChange={size => set({ size })}
      />
      {/* A multiple rather than a point count: a caption set bigger keeps its leading. */}
      <NumberRow
        label={t('text.lineHeight')}
        hint={t('text.lineHeightHint')}
        value={layer.lineHeight}
        fallback={DEFAULT_LINE_HEIGHT}
        min={TEXT_RANGE.lineHeight.min}
        max={TEXT_RANGE.lineHeight.max}
        step={0.05}
        scId="text.lineHeight"
        onChange={lineHeight => set({ lineHeight })}
      />
      <NumberRow
        label={t('text.tracking')}
        hint={t('text.trackingHint')}
        value={layer.tracking}
        fallback={0}
        min={TEXT_RANGE.tracking.min}
        max={TEXT_RANGE.tracking.max}
        step={5}
        scId="text.tracking"
        onChange={tracking => set({ tracking })}
      />
      <ColorRow
        label={t('text.colour')}
        hint={t('text.colourHint')}
        value={colourOf(layer.color)}
        scId="text.colour"
        onChange={color => set({ color })}
      />
      {light && (
        <IntensityRow
          value={layer.intensity}
          scId="text.intensity"
          onChange={intensity => set({ intensity })}
        />
      )}
    </PropertySection>
  )
}
