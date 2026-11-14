import { useEffect } from 'react'
import { useTranslation } from 'react-i18next'
import type { AssetType } from '@shared/domain/asset'
import type { PropertyField, PropertySpec } from '@shared/domain/propertySpec'
import { AssetField } from '@/components/AssetField/AssetField'
import { DescriptorSection } from '@/components/DescriptorSection'
import { PropertySection } from '@/components/PropertySection'
import { SelectField } from '@/components/SelectField'
import { TextField } from '@/components/TextField'
import { rowState } from '@/components/fieldDisabled'
import { EDIT_GESTURE, ownGesture } from '@/core/gesture'
import { InputMapCaptureButton } from '@/features/input/components/InputMapCaptureButton'
import { sequenceDocuments } from '@/features/sequencer/sequenceDocuments'
import { HINT_LEFT } from '@/helpers/tooltip'
import { useHeldDocument } from '@/hooks/useHeldDocument'
import { useInputCapture } from '@/hooks/useInputCapture'
import {
  MAX_PLAY_RATE,
  SEQUENCE_PLAYER_ENDS,
  SEQUENCE_PLAYER_STARTS,
  type Actor,
  type ActorOf,
} from '@/model/level'
import type { Sequence } from '@/model/sequence'
import { sequencePathOf } from '@/model/sequencePlayer'
import { useActorChoices } from './actorChoices'
import { SceneTravelRows } from './ChangeSceneSection'
import {
  useCommonFields,
  useDetailsTargets,
  useDiffer,
  useKindPeers,
  usePatch,
} from './detailsTargets'

type Player = ActorOf<'sequencePlayer'>

const SEQUENCES: readonly AssetType[] = ['levelSequence']
const WORDS = 'details.sequencePlayer.'
/** What every row but the sequence's waits on while no sequence is chosen (rule 9). */
const NEEDS_SEQUENCE = `${WORDS}needs.sequence`
/** The choice of a binding's own actor: no override. */
const OWN = ''

/**
 * The Sequence Player in the Details panel: the sequence it plays and when it starts, how it plays,
 * what it does to the game while it plays and once it has ended, and the actors of the scene that
 * stand in for the sequence's bindings. Each row waits on a sequence until one is chosen.
 */
export function SequencePlayerSections({ actor }: { actor: Player }) {
  const peers = useKindPeers(actor)
  // Greyed only where no player edited together has a sequence: one that has takes the change.
  const blocked = [actor, ...peers].every(one => !one.sequence) ? NEEDS_SEQUENCE : undefined
  return (
    <>
      <StartSection actor={actor} blocked={blocked} />
      <PlaybackSection actor={actor} blocked={blocked} />
      <WhilePlayingSection actor={actor} blocked={blocked} />
      <AtEndSection actor={actor} blocked={blocked} />
      <BindingsSection actor={actor} />
    </>
  )
}

/** Each row of `rows` greyed on `blocked`, where it waits on a sequence. */
const waiting = (rows: PropertyField[], blocked: string | undefined): PropertyField[] =>
  blocked ? rows.map(row => ({ ...row, blocked })) : rows

/** The sequence, and when it plays: as the scene starts, on a trigger, on an event, by a script. */
function StartSection({ actor, blocked }: { actor: Player; blocked: string | undefined }) {
  const { t } = useTranslation()
  const patch = usePatch(actor)
  const differ = useDiffer(actor)
  const when = actor.when ?? 'start'
  const mixedWhen = differ(one => one.when ?? 'start')
  const mixedSequence = differ(one => one.sequence)
  const reason = blocked && t(blocked)
  return (
    <PropertySection
      title={t(`${WORDS}title`)}
      description={t(`${WORDS}description`)}
      scId="sequencePlayer"
    >
      <AssetField
        label={t(`${WORDS}sequence`)}
        value={mixedSequence ? null : actor.sequence || null}
        unnamedLabel={mixedSequence ? t('details.multipleValues') : undefined}
        accepts={SEQUENCES}
        emptyLabel={t(`${WORDS}noSequence`)}
        hint={HINT_LEFT(t(`${WORDS}sequenceHint`))}
        scId="sequencePlayer.sequence"
        // Another sequence has other bindings: the overrides of the last are not carried over.
        onChange={ownGesture((sequence: string | null) =>
          patch({ sequence: sequence ?? undefined, bindings: undefined }),
        )}
      />
      <SelectField<string>
        label={t(`${WORDS}when`)}
        value={mixedWhen ? null : when}
        unnamedLabel={t('details.multipleValues')}
        options={SEQUENCE_PLAYER_STARTS.map(start => ({
          value: start,
          label: t(`${WORDS}starts.${start}`),
        }))}
        {...rowState(t(`${WORDS}whenHint`), reason)}
        scId="sequencePlayer.when"
        onChange={ownGesture(next => patch({ when: next }))}
      />
      {!mixedWhen && when === 'trigger' && <TriggerRow actor={actor} reason={reason} />}
      {!mixedWhen && when === 'event' && (
        <TextField
          {...EDIT_GESTURE}
          label={t(`${WORDS}event`)}
          value={actor.event ?? ''}
          mixed={differ(one => one.event ?? '')}
          {...rowState(t(`${WORDS}eventHint`), reason)}
          scId="sequencePlayer.event"
          // As typed: a name being typed keeps the space before its next word. The game and Map
          // Check read it without the spaces around it.
          onChange={event => patch({ event: event || undefined })}
        />
      )}
    </PropertySection>
  )
}

const isTrigger = (one: Actor) => one.kind === 'trigger'

/** The trigger actor it waits on, among the scene's: listed only while it waits on one. */
function TriggerRow({ actor, reason }: { actor: Player; reason: string | undefined }) {
  const { t } = useTranslation()
  const patch = usePatch(actor)
  const differ = useDiffer(actor)
  const choices = useActorChoices(isTrigger)
  return (
    <SelectField<string>
      label={t(`${WORDS}trigger`)}
      value={differ(one => one.trigger) ? null : (actor.trigger ?? OWN)}
      unnamedLabel={t('details.multipleValues')}
      options={[
        { value: OWN, label: t(`${WORDS}noTrigger`) },
        ...choices,
        // Held but gone from the scene: named as such, so what plays nothing is seen.
        ...(actor.trigger && !choices.some(choice => choice.value === actor.trigger)
          ? [{ value: actor.trigger, label: t(`${WORDS}triggerMissing`), disabled: true }]
          : []),
      ]}
      {...rowState(t(`${WORDS}triggerHint`), reason)}
      scId="sequencePlayer.trigger"
      onChange={ownGesture(trigger => patch({ trigger: trigger || undefined }))}
    />
  )
}

const RATE: PropertySpec = { control: 'number', min: 0.1, max: MAX_PLAY_RATE, step: 0.1 }

function playbackFields(actor: Player): PropertyField[] {
  return [
    { name: 'loop', value: actor.loop ?? false, fallback: false },
    { name: 'playRate', value: actor.playRate ?? 1, spec: RATE, fallback: 1 },
    { name: 'pauseAtEnd', value: actor.pauseAtEnd ?? false, fallback: false },
  ]
}

/** Loop, play rate, hold the last frame: how the sequence plays, the file holding none of it. */
function PlaybackSection({ actor, blocked }: { actor: Player; blocked: string | undefined }) {
  const { t } = useTranslation()
  const patch = usePatch(actor)
  const rows = useCommonFields(actor, playbackFields)
  return (
    <DescriptorSection
      title={t(`${WORDS}playback`)}
      scId="sequencePlayer.playback"
      fields={waiting(rows, blocked)}
      labelPrefix={`${WORDS}fields.`}
      hintPrefix={`${WORDS}fieldHints.`}
      onChange={(name, value) => patch({ [name]: value })}
      onPatch={patch}
    />
  )
}

function whilePlayingFields(actor: Player): PropertyField[] {
  return [
    { name: 'lockControls', value: actor.lockControls ?? false, fallback: false },
    { name: 'hidePlayer', value: actor.hidePlayer ?? false, fallback: false },
    { name: 'hideHud', value: actor.hideHud ?? false, fallback: false },
  ]
}

/** What the sequence does to the game while it plays, and the key that skips it. */
function WhilePlayingSection({ actor, blocked }: { actor: Player; blocked: string | undefined }) {
  const { t } = useTranslation()
  const patch = usePatch(actor)
  const rows = useCommonFields(actor, whilePlayingFields)
  const differ = useDiffer(actor)
  const capture = useInputCapture()
  // Armed for the actors shown: another selection disarms it, rather than take the key itself.
  const targets = useDetailsTargets(actor).ids.join('\n')
  const { cancel } = capture
  useEffect(() => cancel, [cancel, targets])
  const skipKey = actor.skipKey ?? ''
  return (
    <DescriptorSection
      title={t(`${WORDS}whilePlaying`)}
      scId="sequencePlayer.whilePlaying"
      fields={waiting(rows, blocked)}
      labelPrefix={`${WORDS}fields.`}
      hintPrefix={`${WORDS}fieldHints.`}
      onChange={(name, value) => patch({ [name]: value })}
      onPatch={patch}
    >
      <TextField
        {...EDIT_GESTURE}
        label={t(`${WORDS}fields.skipKey`)}
        value={skipKey}
        mixed={differ(one => one.skipKey ?? '')}
        {...rowState(t(`${WORDS}fieldHints.skipKey`), blocked && t(blocked))}
        scId="sequencePlayer.skipKey"
        onChange={key => patch({ skipKey: key.trim() || undefined })}
        actions={
          blocked ? undefined : (
            <InputMapCaptureButton
              capture={capture}
              onArm={() => capture.captureKey(code => patch({ skipKey: code }))}
            />
          )
        }
      />
    </DescriptorSection>
  )
}

/** What the player does once its sequence has ended: nothing, another scene, another sequence. */
function AtEndSection({ actor, blocked }: { actor: Player; blocked: string | undefined }) {
  const { t } = useTranslation()
  const patch = usePatch(actor)
  const differ = useDiffer(actor)
  const atEnd = actor.atEnd ?? 'nothing'
  const mixed = differ(one => one.atEnd ?? 'nothing')
  const mixedNext = differ(one => one.endSequence)
  const reason = blocked && t(blocked)
  return (
    <PropertySection title={t(`${WORDS}atEnd`)} scId="sequencePlayer.atEnd">
      <SelectField<string>
        label={t(`${WORDS}then`)}
        value={mixed ? null : atEnd}
        unnamedLabel={t('details.multipleValues')}
        options={SEQUENCE_PLAYER_ENDS.map(end => ({ value: end, label: t(`${WORDS}ends.${end}`) }))}
        {...rowState(t(`${WORDS}thenHint`), reason)}
        scId="sequencePlayer.then"
        onChange={ownGesture(next => patch({ atEnd: next }))}
      />
      {!mixed && atEnd === 'openScene' && (
        <SceneTravelRows
          travel={actor.endScene}
          sceneMixed={differ(one => one.endScene?.scene)}
          travelMixed={differ(one => one.endScene)}
          sceneLabel={t(`${WORDS}endScene`)}
          emptyLabel={t(`${WORDS}noScene`)}
          sceneHint={t(`${WORDS}endSceneHint`)}
          sceneScId="sequencePlayer.endScene"
          startScId="sequencePlayer.endStart"
          waiting={reason}
          onChange={endScene => patch({ endScene })}
        />
      )}
      {!mixed && atEnd === 'playSequence' && (
        <AssetField
          label={t(`${WORDS}endSequence`)}
          value={mixedNext ? null : actor.endSequence || null}
          unnamedLabel={mixedNext ? t('details.multipleValues') : undefined}
          accepts={SEQUENCES}
          emptyLabel={t(`${WORDS}noSequence`)}
          hint={HINT_LEFT(t(`${WORDS}endSequenceHint`))}
          waiting={reason}
          scId="sequencePlayer.endSequence"
          onChange={ownGesture((sequence: string | null) =>
            patch({ endSequence: sequence ?? undefined }),
          )}
        />
      )}
    </PropertySection>
  )
}

/** Each actor of the scene a binding can be played by: the sequence players left out. */
const isCast = (one: Actor) => one.kind !== 'sequencePlayer'

/**
 * Binding overrides: for this scene, the actor that plays each binding of the sequence in place of
 * its own. Shown once the sequence is read, for one sequence; the Player binding plays the pawn.
 */
function BindingsSection({ actor }: { actor: Player }) {
  const { t } = useTranslation()
  const peers = useKindPeers(actor)
  // Named as the game finds it: the spaces around it and a leading slash aside.
  const path = sequencePathOf(actor.sequence ?? '')
  const shared = peers.every(peer => sequencePathOf(peer.sequence ?? '') === path)
  const sequence = useHeldDocument(sequenceDocuments, (shared && path) || undefined)
  if (!sequence || sequence.bindings.length === 0) return null
  return (
    <PropertySection
      title={t(`${WORDS}bindings`)}
      description={t(`${WORDS}bindingsDescription`)}
      scId="sequencePlayer.bindings"
    >
      <BindingRows actor={actor} sequence={sequence} />
    </PropertySection>
  )
}

/** A row per binding of `sequence`: the scene's actors listed only once there is one to cast. */
function BindingRows({ actor, sequence }: { actor: Player; sequence: Sequence }) {
  const { t } = useTranslation()
  const patch = usePatch(actor)
  const differ = useDiffer(actor)
  const choices = useActorChoices(isCast)
  const nameOf = (id: string) => choices.find(choice => choice.value === id)?.label
  return (
    <>
      {sequence.bindings.map(binding => {
        const scId = `sequencePlayer.bindings.${binding.id}`
        if (binding.player)
          return (
            <SelectField<string>
              key={binding.id}
              label={binding.name}
              value={OWN}
              options={[{ value: OWN, label: t(`${WORDS}playerPawn`) }]}
              {...rowState(t(`${WORDS}bindingHint`), t(`${WORDS}needs.notPlayer`))}
              scId={scId}
              onChange={() => undefined}
            />
          )
        const held = actor.bindings?.[binding.id]
        const mixed = differ(one => one.bindings?.[binding.id])
        const own = nameOf(binding.actorId) ?? binding.name
        return (
          <SelectField<string>
            key={binding.id}
            label={binding.name}
            value={mixed ? null : (held ?? OWN)}
            unnamedLabel={t('details.multipleValues')}
            options={[
              { value: OWN, label: t(`${WORDS}ownActor`, { name: own }) },
              ...choices.filter(choice => choice.value !== binding.actorId),
              ...(held && !nameOf(held)
                ? [{ value: held, label: t(`${WORDS}actorMissing`), disabled: true }]
                : []),
            ]}
            hint={HINT_LEFT(t(`${WORDS}bindingHint`))}
            scId={scId}
            // One binding's own: merged into each player's overrides, null taking it off.
            onChange={ownGesture(id => patch({ bindings: { [binding.id]: id || null } }))}
          />
        )
      })}
    </>
  )
}
