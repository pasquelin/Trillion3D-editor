import { useTranslation } from 'react-i18next'
import { PropertySection } from '@/components/PropertySection'
import { act } from '@/core/actions/registry'
import { PARAGRAPH_BOX, TEXT_ALIGNS, type TextLayer } from '@/engines/canvas/canvasState'
import { ChoiceRow, NumberRow } from '@/features/details/fields'
import { MAX_PICTURE_SIDE } from '../imageFiles'

/** What a caption's lines run in: one line that grows with its words, or a box they wrap in. */
const FLOWS: readonly ('point' | 'box')[] = ['point', 'box']

/**
 * How the lines sit: which edge they hang from, and the box they wrap in. A POINT caption has no
 * box — its line grows with its words — and gets one here; a PARAGRAPH sizes its box here, and
 * goes back to a single line. The same rows as a GUI text's alignment (`ChoiceRow`), so the one
 * setting reads alike in both editors.
 */
export function TextParagraphSection({ path, layer }: { path: string; layer: TextLayer }) {
  const { t } = useTranslation()
  const set = (fields: Record<string, unknown>) =>
    act('image.setText', { path, layerId: layer.id, ...fields }, 'ui')
  const { box } = layer

  return (
    <PropertySection title={t('text.paragraph')} scId="text.paragraph">
      <ChoiceRow
        label={t('text.align')}
        hint={t('text.alignHint')}
        value={layer.align}
        options={TEXT_ALIGNS}
        prefix="text.aligns."
        scId="text.align"
        onChange={align => set({ align })}
      />
      <ChoiceRow
        label={t('text.flow')}
        hint={t('text.flowHint', PARAGRAPH_BOX)}
        value={box === null ? 'point' : 'box'}
        options={FLOWS}
        prefix="text.flows."
        scId="text.flow"
        onChange={flow => set(flow === 'point' ? { point: true } : PARAGRAPH_BOX)}
      />
      {box !== null && (
        <>
          <NumberRow
            label={t('text.boxWidth')}
            hint={t('text.boxWidthHint')}
            value={box.width}
            min={1}
            max={MAX_PICTURE_SIDE}
            step={1}
            scId="text.boxWidth"
            onChange={width => set({ width })}
          />
          <NumberRow
            label={t('text.boxHeight')}
            hint={t('text.boxHeightHint')}
            value={box.height}
            min={1}
            max={MAX_PICTURE_SIDE}
            step={1}
            scId="text.boxHeight"
            onChange={height => set({ height })}
          />
        </>
      )}
    </PropertySection>
  )
}
