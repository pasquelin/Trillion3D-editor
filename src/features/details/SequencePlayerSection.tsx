import { useEffect } from 'react'
import { useTranslation } from 'react-i18next'
import { SEQUENCES } from '@shared/domain/asset'
import type { PropertyField, PropertySpec } from '@shared/domain/propertySpec'
import { AssetField } from '@/components/AssetField/AssetField'
import { DescriptorSection } from '@/components/DescriptorSection'
import { PropertySection } from '@/components/PropertySection'
import { SelectField } from '@/components/SelectField'
import { TextField } from '@/components/TextField'
import { rowState } from '@/components/fieldDisabled'
import { EDIT_GESTURE, ownGesture } from '@/core/gesture'
import { InputMapCaptureButton } from '@/features/input/components/InputMapCaptureButton'
import { sequenceDocuments } from '@/features/sequenceEditor/sequenceDocuments'
import { HINT_LEFT } from '@/helpers/tooltip'
import { useHeldDocument } from '@/hooks/useHeldDocument'
import { useInputCapture } from '@/hooks/useInputCapture'
import {
  MAX_PLAY_RATE,
  SEQUENCE_PLAYER_ENDS,
  SEQUENCE_PLAYER_STARTS,
  type Actor,
  type ActorOf,
  type SequencePlaySettings,
} from '@/model/level'
import type { Sequence } from '@/model/sequence'
import { sequencePathOf } from '@/model/sequencePlayer'
import { useActorChoices } from './actorChoices'
import { SceneTravelRows } from './ChangeSceneSection'
import {
  sharedFields,
  useDetailsTargets,
  useDiffer,
  useKindPeers,
  usePatch,
} from './detailsTargets'

type Player = ActorOf<'sequencePlayer'>

/** The words a Sequence Player says, which a button and the game's start sequence say as one. */
export const PLAYER_WORDS = 'details.sequencePlayer.'
/** What every row but the sequence's waits on while no sequence is chosen (rule 9). */
export const NEEDS_SEQUENCE = `${PLAYER_WORDS}needs.sequence`
/** The choice of a binding's own actor: no override. */
const OWN = ''

/**
 * The Sequence Player in the Details panel: the sequence it plays and when it starts, how it plays,
 * what it does to the game while it plays and once it has ended, and the actors of the scene that
 * stand in for the sequence's bindings. Each row waits on a sequence until one is chosen.
 */
export function SequencePlayerSections({ actor }: { actor: Player }) {
  const peers = useKindPeers(actor)
  const patch = usePatch(actor)
  const differ = useDiffer(actor)
  const targets = useDetailsTargets(actor).ids.join('\n')
  // Greyed only where no player edited together has a sequence: one that has takes the change.
  const blocked = [actor, ...peers].every(one => !one.sequence) ? NEEDS_SEQUENCE : undefined
  const host: PlaySettingsHost = {
    scope: 'sequencePlayer',
    thenHint: `${PLAYER_WORDS}thenHint`,
    settings: actor,
    patch,
    differ,
    rows: fieldsOf => sharedFields(actor, peers, fieldsOf),
    blocked,
    targets,
  }
  return (
    <>
      <StartSection actor={actor} blocked={blocked} />
      <PlaySettingsSections host={host} />
      <BindingsSection actor={actor} />
    </>
  )
}

/**
 * What the play settings' sections edit: the Sequence Players the Details show — several at once —,
 * or what a button plays on click (`UiClick`). Each row patches as `level.updateActor` takes it: a
 * setting given undefined goes, a nested null — the label of an arrival — is taken off.
 */
export type PlaySettingsHost = {
  /** What its rows are called in code: `scope.loop`, `scope.then`… */
  scope: string
  /** The words that say what « Then » does once the sequence of this one has ended. */
  thenHint: string
  settings: SequencePlaySettings
  patch(fields: Record<string, unknown>): void
  /** Whether the objects edited together read otherwise through `read`: « Multiple Values ». */
  differ(read: (settings: SequencePlaySettings) => unknown): boolean
  /** The rows `fieldsOf` lists, as every object edited has them (`commonFields`). */
  rows(fieldsOf: (settings: SequencePlaySettings) => PropertyField[]): PropertyField[]
  /** What every row waits on while no sequence is chosen (rule 9); nothing when they act. */
  blocked: string | undefined
  /** The objects edited, as one word: another one disarms a skip key being captured. */
  targets: string
}

/**
 * The host of the play settings of one thing alone — the game's start sequence, a button's click —:
 * nothing edited with it reads otherwise, and every row waits on a sequence until it `names` one.
 */
export const singlePlayHost = (
  host: Pick<PlaySettingsHost, 'scope' | 'thenHint' | 'settings' | 'patch' | 'targets'>,
  names: boolean,
): PlaySettingsHost => ({
  ...host,
  differ: () => false,
  rows: fieldsOf => fieldsOf(host.settings),
  blocked: names ? undefined : NEEDS_SEQUENCE,
})

/**
 * How a sequence plays, what it does to the game while it plays, and what follows its end — a
 * Sequence Player's settings, which `game.playSequence` and a button's click take too.
 */
export function PlaySettingsSections({ host }: { host: PlaySettingsHost }) {
  return (
    <>
      <PlaybackSection host={host} />
      <WhilePlayingSection host={host} />
      <AtEndSection host={host} />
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
      title={t(`${PLAYER_WORDS}title`)}
      description={t(`${PLAYER_WORDS}description`)}
      scId="sequencePlayer"
    >
      <AssetField
        label={t(`${PLAYER_WORDS}sequence`)}
        value={mixedSequence ? null : actor.sequence || null}
        unnamedLabel={mixedSequence ? t('details.multipleValues') : undefined}
        accepts={SEQUENCES}
        emptyLabel={t(`${PLAYER_WORDS}noSequence`)}
        hint={HINT_LEFT(t(`${PLAYER_WORDS}sequenceHint`))}
        scId="sequencePlayer.sequence"
        // Another sequence has other bindings: the overrides of the last are not carried over.
        onChange={ownGesture((sequence: string | null) =>
          patch({ sequence: sequence ?? undefined, bindings: undefined }),
        )}
      />
      <SelectField<string>
        label={t(`${PLAYER_WORDS}when`)}
        value={mixedWhen ? null : when}
        unnamedLabel={t('details.multipleValues')}
        options={SEQUENCE_PLAYER_STARTS.map(start => ({
          value: start,
          label: t(`${PLAYER_WORDS}starts.${start}`),
        }))}
        {...rowState(t(`${PLAYER_WORDS}whenHint`), reason)}
        scId="sequencePlayer.when"
        onChange={ownGesture(next => patch({ when: next }))}
      />
      {!mixedWhen && when === 'trigger' && <TriggerRow actor={actor} reason={reason} />}
      {!mixedWhen && when === 'event' && (
        <TextField
          {...EDIT_GESTURE}
          label={t(`${PLAYER_WORDS}event`)}
          value={actor.event ?? ''}
          mixed={differ(one => one.event ?? '')}
          {...rowState(t(`${PLAYER_WORDS}eventHint`), reason)}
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
      label={t(`${PLAYER_WORDS}trigger`)}
      value={differ(one => one.trigger) ? null : (actor.trigger ?? OWN)}
      unnamedLabel={t('details.multipleValues')}
      options={[
        { value: OWN, label: t(`${PLAYER_WORDS}noTrigger`) },
        ...choices,
        // Held but gone from the scene: named as such, so what plays nothing is seen.
        ...(actor.trigger && !choices.some(choice => choice.value === actor.trigger)
          ? [{ value: actor.trigger, label: t(`${PLAYER_WORDS}triggerMissing`), disabled: true }]
          : []),
      ]}
      {...rowState(t(`${PLAYER_WORDS}triggerHint`), reason)}
      scId="sequencePlayer.trigger"
      onChange={ownGesture(trigger => patch({ trigger: trigger || undefined }))}
    />
  )
}

const RATE: PropertySpec = { control: 'number', min: 0.1, max: MAX_PLAY_RATE, step: 0.1 }

function playbackFields(settings: SequencePlaySettings): PropertyField[] {
  return [
    { name: 'loop', value: settings.loop ?? false, fallback: false },
    // Once per drag: the Game Mode's rewrites the project's file, each host one undo step.
    { name: 'playRate', value: settings.playRate ?? 1, spec: RATE, fallback: 1, onRelease: true },
    { name: 'pauseAtEnd', value: settings.pauseAtEnd ?? false, fallback: false },
  ]
}

/** Loop, play rate, hold the last frame: how the sequence plays, the file holding none of it. */
function PlaybackSection({ host }: { host: PlaySettingsHost }) {
  const { t } = useTranslation()
  return (
    <DescriptorSection
      title={t(`${PLAYER_WORDS}playback`)}
      scId={`${host.scope}.playback`}
      fields={waiting(host.rows(playbackFields), host.blocked)}
      labelPrefix={`${PLAYER_WORDS}fields.`}
      hintPrefix={`${PLAYER_WORDS}fieldHints.`}
      onChange={(name, value) => host.patch({ [name]: value })}
      onPatch={host.patch}
    />
  )
}

function whilePlayingFields(settings: SequencePlaySettings): PropertyField[] {
  return [
    { name: 'lockControls', value: settings.lockControls ?? false, fallback: false },
    { name: 'hidePlayer', value: settings.hidePlayer ?? false, fallback: false },
    { name: 'hideHud', value: settings.hideHud ?? false, fallback: false },
    { name: 'carryOver', value: settings.carryOver ?? false, fallback: false },
  ]
}

/**
 * What the sequence does to the game while it plays — a change of scene included —, and the key
 * that skips it.
 */
function WhilePlayingSection({ host }: { host: PlaySettingsHost }) {
  const { t } = useTranslation()
  const { patch, blocked } = host
  const capture = useInputCapture()
  // Armed for what is shown: another selection disarms it, rather than take the key itself.
  const { cancel } = capture
  useEffect(() => cancel, [cancel, host.targets])
  const skipKey = host.settings.skipKey ?? ''
  return (
    <DescriptorSection
      title={t(`${PLAYER_WORDS}whilePlaying`)}
      scId={`${host.scope}.whilePlaying`}
      fields={waiting(host.rows(whilePlayingFields), blocked)}
      labelPrefix={`${PLAYER_WORDS}fields.`}
      hintPrefix={`${PLAYER_WORDS}fieldHints.`}
      onChange={(name, value) => patch({ [name]: value })}
      onPatch={patch}
    >
      <TextField
        {...EDIT_GESTURE}
        label={t(`${PLAYER_WORDS}fields.skipKey`)}
        value={skipKey}
        mixed={host.differ(one => one.skipKey ?? '')}
        {...rowState(t(`${PLAYER_WORDS}fieldHints.skipKey`), blocked && t(blocked))}
        scId={`${host.scope}.skipKey`}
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

/** What follows once the sequence has ended: nothing, another scene, another sequence. */
function AtEndSection({ host }: { host: PlaySettingsHost }) {
  const { t } = useTranslation()
  const { scope, settings, patch, differ, blocked } = host
  const atEnd = settings.atEnd ?? 'nothing'
  const mixed = differ(one => one.atEnd ?? 'nothing')
  const mixedNext = differ(one => one.endSequence)
  const reason = blocked && t(blocked)
  return (
    <PropertySection title={t(`${PLAYER_WORDS}atEnd`)} scId={`${scope}.atEnd`}>
      <SelectField<string>
        label={t(`${PLAYER_WORDS}then`)}
        value={mixed ? null : atEnd}
        unnamedLabel={t('details.multipleValues')}
        options={SEQUENCE_PLAYER_ENDS.map(end => ({
          value: end,
          label: t(`${PLAYER_WORDS}ends.${end}`),
        }))}
        {...rowState(t(host.thenHint), reason)}
        scId={`${scope}.then`}
        onChange={ownGesture(next => patch({ atEnd: next }))}
      />
      {!mixed && atEnd === 'openScene' && (
        <SceneTravelRows
          travel={settings.endScene}
          sceneMixed={differ(one => one.endScene?.scene)}
          travelMixed={differ(one => one.endScene)}
          sceneLabel={t(`${PLAYER_WORDS}endScene`)}
          emptyLabel={t(`${PLAYER_WORDS}noScene`)}
          sceneHint={t(`${PLAYER_WORDS}endSceneHint`)}
          sceneScId={`${scope}.endScene`}
          startScId={`${scope}.endStart`}
          waiting={reason}
          onChange={endScene => patch({ endScene })}
        />
      )}
      {!mixed && atEnd === 'playSequence' && (
        <AssetField
          label={t(`${PLAYER_WORDS}endSequence`)}
          value={mixedNext ? null : settings.endSequence || null}
          unnamedLabel={mixedNext ? t('details.multipleValues') : undefined}
          accepts={SEQUENCES}
          emptyLabel={t(`${PLAYER_WORDS}noSequence`)}
          hint={HINT_LEFT(t(`${PLAYER_WORDS}endSequenceHint`))}
          waiting={reason}
          scId={`${scope}.endSequence`}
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
 * its own. Shown once the sequence is read, for one sequence; the Player binding plays the avatar.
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
      title={t(`${PLAYER_WORDS}bindings`)}
      description={t(`${PLAYER_WORDS}bindingsDescription`)}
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
              options={[{ value: OWN, label: t(`${PLAYER_WORDS}playerAvatar`) }]}
              {...rowState(t(`${PLAYER_WORDS}bindingHint`), t(`${PLAYER_WORDS}needs.notPlayer`))}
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
              { value: OWN, label: t(`${PLAYER_WORDS}ownActor`, { name: own }) },
              ...choices.filter(choice => choice.value !== binding.actorId),
              ...(held && !nameOf(held)
                ? [{ value: held, label: t(`${PLAYER_WORDS}actorMissing`), disabled: true }]
                : []),
            ]}
            hint={HINT_LEFT(t(`${PLAYER_WORDS}bindingHint`))}
            scId={scId}
            // One binding's own: merged into each player's overrides, null taking it off.
            onChange={ownGesture(id => patch({ bindings: { [binding.id]: id || null } }))}
          />
        )
      })}
    </>
  )
}
