import { mdiDeleteOutline } from '@mdi/js'
import { useTranslation } from 'react-i18next'
import { usToSeconds } from '@shared/domain/time'
import { NumberField } from '@/components/NumberField'
import { PropertySection } from '@/components/PropertySection'
import { SelectField } from '@/components/SelectField'
import { ToolButton } from '@/components/ToolButton'
import { ChoiceRow } from '@/components/rows'
import { act } from '@/core/actions/registry'
import { rowState } from '@/components/fieldDisabled'
import { HINT_LEFT, TIP_LEFT } from '@/helpers/tooltip'
import {
  CUT_BLENDS,
  DEFAULT_CUT_BLEND,
  type CameraCut,
  type CutBlend,
  type Sequence,
} from '@/model/sequence'
import { EDIT_GESTURE } from '@/core/gesture'
import { startsAt } from '@/runtime/cutBlend'
import { useActedScene } from '../../../workingScene'
import { TIME_STEP } from './SequenceTimeFields'

/** The picked camera cut: which camera is on air, from when, for how long, how the view blends
 *  into it and out of it. */
export function SequenceSettingsCut({
  path,
  sequence,
  cut,
}: {
  path: string
  sequence: Sequence
  cut: CameraCut
}) {
  const { t } = useTranslation()
  const actors = useActedScene(path, scene => scene?.level.actors)
  // The cameras of the scene its tab shows and those the sequence carries: both can be on air.
  const cameras = [
    ...(actors ?? []),
    ...sequence.bindings.flatMap(binding => (binding.spawn ? [binding.spawn] : [])),
  ].filter(actor => actor.kind === 'camera')
  const edit = (change: Record<string, unknown>) =>
    act('levelSequence.editCut', { path, cutId: cut.id, ...change })
  // A shot starting as this one ends takes over by its own ease in: this one's ease out is not run.
  const followed = startsAt(sequence.cuts, cut.start + cut.duration)
  const eases = (cut.easeIn ?? 0) > 0 || (!followed && (cut.easeOut ?? 0) > 0)

  return (
    <PropertySection
      title={t('sequencer.cut')}
      scId="sequencer.cut"
      actions={
        <ToolButton
          icon={mdiDeleteOutline}
          label={t('sequencer.removeCut')}
          description={t('sequencer.removeCutHint')}
          tooltip={TIP_LEFT}
          variant="header"
          onClick={() => act('levelSequence.removeCut', { path, cutIds: [cut.id] })}
        />
      }
    >
      <SelectField
        label={t('sequencer.camera')}
        {...rowState(
          t('sequencer.cameraHint'),
          // On its own stage, no scene's camera can be added: one of its own, by the Cuts' « + ».
          cameras.length > 0
            ? undefined
            : actors
              ? t('sequencer.needs.camera')
              : t('sequencer.needs.cameraStage'),
        )}
        scId="sequencer.camera"
        value={cameras.some(camera => camera.id === cut.cameraId) ? cut.cameraId : null}
        options={cameras.map(camera => ({ value: camera.id, label: camera.name }))}
        onChange={cameraId => edit({ cameraId })}
      />
      <NumberField
        {...EDIT_GESTURE}
        label={t('sequencer.start')}
        hint={HINT_LEFT(t('sequencer.cutStartHint'))}
        scId="sequencer.cutStart"
        value={usToSeconds(cut.start)}
        min={0}
        step={TIME_STEP}
        onChange={start => edit({ start })}
      />
      <NumberField
        {...EDIT_GESTURE}
        label={t('sequencer.duration')}
        hint={HINT_LEFT(t('sequencer.cutDurationHint'))}
        scId="sequencer.cutDuration"
        value={usToSeconds(cut.duration)}
        min={TIME_STEP}
        step={TIME_STEP}
        onChange={duration => edit({ duration })}
      />
      <NumberField
        {...EDIT_GESTURE}
        label={t('sequencer.cutEaseIn')}
        hint={HINT_LEFT(t('sequencer.cutEaseInHint'))}
        scId="sequencer.cutEaseIn"
        value={usToSeconds(cut.easeIn ?? 0)}
        min={0}
        max={usToSeconds(cut.duration)}
        step={TIME_STEP}
        onChange={easeIn => edit({ easeIn })}
      />
      <NumberField
        {...EDIT_GESTURE}
        label={t('sequencer.cutEaseOut')}
        {...rowState(
          t('sequencer.cutEaseOutHint'),
          followed ? t('sequencer.needs.cutEaseOut') : undefined,
        )}
        scId="sequencer.cutEaseOut"
        value={usToSeconds(cut.easeOut ?? 0)}
        min={0}
        max={usToSeconds(cut.duration)}
        step={TIME_STEP}
        onChange={easeOut => edit({ easeOut })}
      />
      <ChoiceRow<CutBlend>
        label={t('sequencer.cutBlend')}
        hint={t('sequencer.cutBlendHint')}
        blocked={eases ? undefined : t('sequencer.needs.cutBlend')}
        scId="sequencer.cutBlend"
        value={cut.blend ?? DEFAULT_CUT_BLEND}
        options={CUT_BLENDS}
        prefix="sequencer.cutBlends."
        explained
        onChange={blend => edit({ blend })}
      />
    </PropertySection>
  )
}
