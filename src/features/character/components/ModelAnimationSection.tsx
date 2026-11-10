import { needSentence } from '@/features/details/fieldNeeds'
import { useMemo } from 'react'
import { useTranslation } from 'react-i18next'
import type { AssetType } from '@shared/domain/asset'
import { AssetField } from '@/components/AssetField/AssetField'
import type { AssetChoice } from '@/components/AssetField/assetChoice'
import { NumberField } from '@/components/NumberField'
import { PropertySection } from '@/components/PropertySection'
import { SelectField } from '@/components/SelectField'
import { SliderField } from '@/components/SliderField'
import { ToggleField } from '@/components/ToggleField'
import { act } from '@/core/actions/registry'
import { EDIT_GESTURE } from '@/core/gesture'
import { NotifyRows } from '@/features/animation/components/NotifyRows'
import { useViewportClips } from '@/features/animation/viewportClips'
import { KIND_ICON } from '@/features/content/kindStyle'
import { sameFieldValue, useDetailsTargets, useKindPeers } from '@/features/details/detailsTargets'
import { tipOf } from '@/components/fieldDisabled'
import { clipRowWaitsOn, modelWaitsOn, type CharacterWait } from '../characterNeeds'
import { useMotionChoices } from '@/hooks/useSectionClips'
import { PLAY_RATE, type ActorOf, type ModelAnimation } from '@/model/level'
import { animationModeOf, type AnimationMode } from '@/runtime/animation/modelAnimator'
import { motionNameOf } from '@/runtime/animation/motionPath'

/** What « no clip » and « no graph » are stored as. */
const NONE = ''
const NO_FILES: readonly string[] = []
/** A clip of the project is a glTF of motions; a graph, an animation graph. */
const MOTIONS: readonly AssetType[] = ['model']
const GRAPHS: readonly AssetType[] = ['animationGraph']
const NO_CLIPS: readonly string[] = []
const NO_NOTIFIES: NonNullable<ModelAnimation['notifies']> = []

type Input = Record<string, unknown>

/**
 * A skinned mesh's « Animation » category in the Details panel: the mode (one animation or
 * a graph), the clip and how it plays — looping, play rate, playing, start — and its notifies; or
 * the graph the actor plays. Every change is `model.setAnimation`.
 */
export function ModelAnimationSection({ actor }: { actor: ActorOf<'model'> }) {
  const { t } = useTranslation()
  const mode = animationModeOf(actor)
  const { ids } = useDetailsTargets(actor)
  const peers = useKindPeers(actor)
  // « Multiple Values »: where one of the models edited together plays otherwise.
  const differ: Differ = pick => peers.some(peer => !sameFieldValue(pick(peer), pick(actor)))
  const set = (input: Input) =>
    act('model.setAnimation', ids.length > 1 ? { ids, ...input } : { id: actor.id, ...input })
  const unloaded = modelWaitsOn(Boolean(actor.source) || differ(one => one.source))
  // A model with no skeleton and no clip of its own has nothing to play: nothing to say about it.
  const canMove = useViewportClips(state =>
    ids.some(id => state.rigged[id] !== false || Boolean(state.byActor[id]?.length)),
  )
  if (!canMove) return null
  return (
    <PropertySection
      title={t('inspector.animation')}
      description={t('character.actor.description')}
      scId="animation"
    >
      <SelectField<AnimationMode>
        label={t('character.actor.mode')}
        hint={tipOf(t('character.actor.modeHint'), unloaded && needSentence(t, unloaded, null))}
        disabled={Boolean(unloaded)}
        value={differ(animationModeOf) ? null : mode}
        unnamedLabel={t('details.multipleValues')}
        options={[
          { value: 'asset', label: t('character.actor.modes.asset') },
          { value: 'graph', label: t('character.actor.modes.graph') },
        ]}
        onChange={next => set({ mode: next })}
        scId="animation.mode"
      />
      {mode === 'asset' ? (
        <ClipFields
          actor={actor}
          set={set}
          differ={differ}
          several={peers.length > 0}
          unloaded={unloaded}
        />
      ) : (
        <GraphField actor={actor} set={set} differ={differ} unloaded={unloaded} />
      )}
    </PropertySection>
  )
}

type Differ = (pick: (actor: ActorOf<'model'>) => unknown) => boolean

function ClipFields({
  actor,
  set,
  differ,
  several,
  unloaded,
}: {
  actor: ActorOf<'model'>
  set: (input: Input) => void
  differ: Differ
  /** Several models edited together: each keeps its own notifies, which are not drawn then. */
  several: boolean
  /** No model to animate yet: every row below waits on it. */
  unloaded: CharacterWait | undefined
}) {
  const { t } = useTranslation()
  const settings: Partial<ModelAnimation> = actor.animation ?? {}
  const clip = settings.clip ?? NONE
  const own = useViewportClips(state => state.byActor[actor.id])
  const ownNames = useMemo(() => own?.map(one => one.name) ?? NO_CLIPS, [own])
  const { project, library } = useMotionChoices(ownNames)
  // What is made for a skeleton is offered only to a model that has one.
  const rigged = useViewportClips(state => state.rigged[actor.id] !== false)
  const choices = useMemo((): AssetChoice[] => {
    const choice = (id: string, name: string, group: string, file = false): AssetChoice => ({
      id,
      name,
      group,
      file,
      icon: KIND_ICON.animationGraph,
    })
    const listed: AssetChoice[] = [
      ...ownNames.map(name => choice(name, name, t('character.actor.groups.model'))),
      ...(rigged
        ? [
            ...project.map(path =>
              choice(path, motionNameOf(path), t('character.actor.groups.project'), true),
            ),
            // A library clip is held by its name, copied into the project as it is chosen.
            ...library.map(name => choice(name, name, t('character.actor.groups.library'))),
          ]
        : []),
    ]
    if (clip !== NONE && !listed.some(option => option.id === clip))
      listed.push({ id: clip, name: clip, file: false })
    return listed
  }, [clip, library, ownNames, project, rigged, t])
  const duration = own?.find(one => one.name === clip)?.duration
  // Several models: a clip on any one of them is what the rows then write to.
  const waiting =
    unloaded ?? clipRowWaitsOn(clip !== NONE || differ(one => one.animation?.clip ?? NONE))
  const blocked = waiting && needSentence(t, waiting, null)
  const tip = (key: string) => tipOf(t(key), blocked)
  const noModel = unloaded && needSentence(t, unloaded, null)
  const start = {
    label: t('character.actor.start'),
    hint: tip('character.actor.startHint'),
    disabled: Boolean(blocked),
    value: settings.start ?? 0,
    mixed: differ(one => one.animation?.start ?? 0),
    min: 0,
    step: 0.01,
    onChange: (next: number) => set({ start: next }),
    onReset: settings.start ? () => set({ start: 0 }) : undefined,
    scId: 'animation.start',
  }

  return (
    <>
      <AssetField
        label={t('character.actor.clip')}
        hint={tipOf(t('character.actor.clipHint'), noModel)}
        waiting={noModel || undefined}
        value={differ(one => one.animation?.clip ?? NONE) || clip === NONE ? null : clip}
        unnamedLabel={
          differ(one => one.animation?.clip ?? NONE) ? t('details.multipleValues') : undefined
        }
        accepts={MOTIONS}
        files={NO_FILES}
        extras={choices}
        look="icon"
        emptyLabel={t('character.actor.noClip')}
        onChange={next => set({ clip: next })}
        // Only a motion of the project offered here: a model dropped is no clip.
        onDropAsset={asset => project.includes(asset.id) && rigged && set({ clip: asset.id })}
        scId="animation.clip"
        open={{
          label: t('character.actor.openCharacter'),
          hint: t('character.actor.openCharacterHint'),
          refusal: noModel || undefined,
          run: () => act('character.open', { model: actor.source }),
        }}
      />
      <ToggleField
        label={t('inspector.clipLoop')}
        hint={tip('character.actor.loopHint')}
        disabled={Boolean(blocked)}
        value={settings.loop ?? true}
        mixed={differ(one => one.animation?.loop ?? true)}
        onChange={loop => set({ loop })}
        scId="animation.loop"
      />
      <SliderField
        {...EDIT_GESTURE}
        label={t('inspector.speed')}
        hint={tip('character.actor.playRateHint')}
        disabled={Boolean(blocked)}
        value={settings.playRate ?? 1}
        mixed={differ(one => one.animation?.playRate ?? 1)}
        min={PLAY_RATE.min}
        max={PLAY_RATE.max}
        step={0.05}
        onChange={playRate => set({ playRate })}
        onReset={
          settings.playRate && settings.playRate !== 1 ? () => set({ playRate: 1 }) : undefined
        }
        scId="animation.playRate"
      />
      <ToggleField
        label={t('character.actor.playing')}
        hint={tip('character.actor.playingHint')}
        disabled={Boolean(blocked)}
        value={settings.playing ?? true}
        mixed={differ(one => one.animation?.playing ?? true)}
        onChange={playing => set({ playing })}
        scId="animation.playing"
      />
      {/* Only a model's own clips have a length here: a motion file is read by the animator. */}
      {duration ? (
        <SliderField {...EDIT_GESTURE} {...start} max={duration} />
      ) : (
        <NumberField {...EDIT_GESTURE} {...start} />
      )}
      {/* A notify belongs to a clip, and each of several models keeps its own. */}
      {clip !== NONE && !several && (
        <NotifyRows
          notifies={settings.notifies ?? NO_NOTIFIES}
          shows={notify => notify.clip === clip}
          keyOf={(_, index) => String(index)}
          scope="animation.notifies"
          at={{
            label: t('character.actor.notifyAt'),
            hint: t('character.actor.notifyAtHint'),
            max: duration,
          }}
          added={() => ({
            clip,
            at: settings.start ?? 0,
            name: t('character.actor.notifyDefault'),
          })}
          onChange={notifies => set({ notifies })}
        />
      )}
    </>
  )
}

function GraphField({
  actor,
  set,
  differ,
  unloaded,
}: {
  actor: ActorOf<'model'>
  set: (input: Input) => void
  differ: Differ
  unloaded: CharacterWait | undefined
}) {
  const { t } = useTranslation()
  const graph = actor.animator?.graph ?? NONE
  const noModel = unloaded && needSentence(t, unloaded, null)
  return (
    <AssetField
      label={t('character.actor.graph')}
      hint={tipOf(t('character.actor.graphHint'), noModel)}
      waiting={noModel || undefined}
      value={differ(one => one.animator?.graph ?? NONE) || graph === NONE ? null : graph}
      unnamedLabel={
        differ(one => one.animator?.graph ?? NONE) ? t('details.multipleValues') : undefined
      }
      accepts={GRAPHS}
      emptyLabel={t('character.actor.noGraph')}
      onChange={next => set({ graph: next })}
      scId="animation.graph"
    />
  )
}
