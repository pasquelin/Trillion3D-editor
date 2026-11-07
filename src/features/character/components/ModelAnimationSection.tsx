import { needSentence } from '@/features/details/fieldNeeds'
import { mdiAccountCogOutline, mdiOpenInNew } from '@mdi/js'
import { useMemo } from 'react'
import { useTranslation } from 'react-i18next'
import { NumberField } from '@/components/NumberField'
import { PropertySection } from '@/components/PropertySection'
import { SelectField, type SelectOption } from '@/components/SelectField'
import { SliderField } from '@/components/SliderField'
import { ToggleField } from '@/components/ToggleField'
import { ToolButton } from '@/components/ToolButton'
import { act } from '@/core/actions/registry'
import { EDIT_GESTURE } from '@/core/gesture'
import { NotifyRows } from '@/features/animation/components/NotifyRows'
import { useViewportClips } from '@/features/animation/viewportClips'
import { fileChoice } from '@/features/content/FilePicture'
import { sameFieldValue, useDetailsTargets, useKindPeers } from '@/features/details/detailsTargets'
import { tipOf } from '@/components/fieldDisabled'
import {
  clipRowWaitsOn,
  modelWaitsOn,
  openGraphWaitsOn,
  type CharacterWait,
} from '../characterNeeds'
import { TIP_LEFT } from '@/helpers/tooltip'
import { useProjectAssets } from '@/hooks/useProjectAssets'
import { useMotionChoices } from '@/hooks/useSectionClips'
import { PLAY_RATE, type ActorOf, type ModelAnimation } from '@/model/level'
import { documentStemOf } from '@/model/project'
import { animationModeOf, type AnimationMode } from '@/runtime/animation/modelAnimator'
import { motionNameOf } from '@/runtime/animation/motionPath'

/** The select's value for « no clip », and the prefix of a library clip not yet in the project. */
const NONE = ''
const LIBRARY = 'library:'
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
  const options = useMemo((): SelectOption<string>[] => {
    const fromModel = t('character.actor.groups.model')
    const fromProject = t('character.actor.groups.project')
    const fromLibrary = t('character.actor.groups.library')
    const listed: SelectOption<string>[] = [
      { value: NONE, label: t('character.actor.noClip') },
      ...ownNames.map(name => ({ value: name, label: name, group: fromModel })),
      ...(rigged
        ? [
            ...project.map(path => ({
              value: path,
              label: motionNameOf(path),
              group: fromProject,
            })),
            ...library.map(name => ({
              value: `${LIBRARY}${name}`,
              label: name,
              group: fromLibrary,
            })),
          ]
        : []),
    ]
    if (clip !== NONE && !listed.some(option => option.value === clip))
      listed.push({ value: clip, label: clip })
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
      <SelectField<string>
        label={t('character.actor.clip')}
        hint={tipOf(t('character.actor.clipHint'), noModel)}
        disabled={Boolean(noModel)}
        value={differ(one => one.animation?.clip ?? NONE) ? null : clip}
        unnamedLabel={t('details.multipleValues')}
        options={options}
        onChange={next =>
          set({
            clip:
              next === NONE ? null : next.startsWith(LIBRARY) ? next.slice(LIBRARY.length) : next,
          })
        }
        scId="animation.clip"
        actions={
          <ToolButton
            icon={mdiAccountCogOutline}
            label={t('character.actor.openCharacter')}
            description={[noModel, t('character.actor.openCharacterHint')]
              .filter(Boolean)
              .join(' ')}
            tooltip={TIP_LEFT}
            variant="header"
            disabled={Boolean(noModel)}
            onClick={() => act('character.open', { model: actor.source })}
          />
        }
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
  const waiting = openGraphWaitsOn(graph)
  const noModel = unloaded && needSentence(t, unloaded, null)
  const paths = useProjectAssets('animationGraph')
  const options: SelectOption<string>[] = [
    { value: NONE, label: t('character.actor.noGraph') },
    ...paths.map(path => fileChoice(path, documentStemOf(path))),
    ...(graph === NONE || paths.includes(graph) ? [] : [{ value: graph, label: graph }]),
  ]
  return (
    <SelectField<string>
      label={t('character.actor.graph')}
      hint={tipOf(t('character.actor.graphHint'), noModel)}
      disabled={Boolean(noModel)}
      value={differ(one => one.animator?.graph ?? NONE) ? null : graph}
      unnamedLabel={t('details.multipleValues')}
      options={options}
      onChange={next => set({ graph: next === NONE ? null : next })}
      scId="animation.graph"
      actions={
        <ToolButton
          icon={mdiOpenInNew}
          label={t('character.actor.openGraph')}
          description={[
            waiting && needSentence(t, waiting, null),
            t('character.actor.openGraphHint'),
          ]
            .filter(Boolean)
            .join(' ')}
          tooltip={TIP_LEFT}
          variant="header"
          disabled={Boolean(waiting)}
          onClick={() => act('files.open', { path: graph })}
        />
      }
    />
  )
}
