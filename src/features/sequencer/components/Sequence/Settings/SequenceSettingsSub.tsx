import { mdiDeleteOutline, mdiOpenInNew } from '@mdi/js'
import { useTranslation } from 'react-i18next'
import { NumberField } from '@/components/NumberField'
import { PropertySection } from '@/components/PropertySection'
import { ToolButton } from '@/components/ToolButton'
import { act } from '@/core/actions/registry'
import { EDIT_GESTURE } from '@/core/gesture'
import { HINT_LEFT, TIP_LEFT } from '@/helpers/tooltip'
import { documentStemOf } from '@/model/project'
import type { SequenceSub } from '@/model/sequence'
import { SequenceTimeFields } from './SequenceTimeFields'

/**
 * The picked sub-sequence: when it starts, from where in it, for how long, and whether its tracks
 * win over this sequence's (its bias); gone down into in the Sequencer (`levelSequence.enterSub`).
 */
export function SequenceSettingsSub({ path, sub }: { path: string; sub: SequenceSub }) {
  const { t } = useTranslation()
  const edit = (change: Record<string, unknown>) =>
    act('levelSequence.editSub', { path, subId: sub.id, ...change })

  return (
    <PropertySection
      title={documentStemOf(sub.path)}
      scId="sequencer.sub"
      actions={
        <>
          <ToolButton
            icon={mdiOpenInNew}
            label={t('sequencer.openSub')}
            description={t('sequencer.openSubHint')}
            tooltip={TIP_LEFT}
            variant="header"
            onClick={() => act('levelSequence.enterSub', { subId: sub.id })}
          />
          <ToolButton
            icon={mdiDeleteOutline}
            label={t('sequencer.removeSub')}
            description={t('sequencer.removeSubHint')}
            tooltip={TIP_LEFT}
            variant="header"
            onClick={() => act('levelSequence.removeSubs', { path, subIds: [sub.id] })}
          />
        </>
      }
    >
      <SequenceTimeFields
        clip={sub}
        fields={{
          start: { scId: 'sequencer.subStart', hint: t('sequencer.subStartHint') },
          offset: { scId: 'sequencer.subOffset', hint: t('sequencer.subOffsetHint') },
          duration: { scId: 'sequencer.subDuration', hint: t('sequencer.subDurationHint') },
        }}
        edit={edit}
      />
      <NumberField
        {...EDIT_GESTURE}
        label={t('sequencer.subBias')}
        hint={HINT_LEFT(t('sequencer.subBiasHint'))}
        scId="sequencer.subBias"
        value={sub.bias ?? 0}
        step={1}
        onChange={bias => edit({ bias })}
      />
    </PropertySection>
  )
}
