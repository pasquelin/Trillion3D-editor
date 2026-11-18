import { useState } from 'react'
import { useShallow } from 'zustand/react/shallow'
import { orElse } from '@shared/promises'
import { useTranslation } from 'react-i18next'
import { isAtOrUnder } from '@shared/domain/folder'
import { isRecord } from '@shared/guards'
import { SCENES } from '@shared/domain/asset'
import { AssetField } from '@/components/AssetField/AssetField'
import { PropertySection } from '@/components/PropertySection'
import { ChoiceRow } from '@/components/rows'
import { SelectField } from '@/components/SelectField'
import { rowState } from '@/components/fieldDisabled'
import type { KeyPrefix } from '@/components/unionChoices'
import { ownGesture } from '@/core/gesture'
import { HINT_LEFT } from '@/helpers/tooltip'
import { useFilesSettled } from '@/hooks/useFilesSettled'
import type { ActorOf, SceneTravel } from '@/model/level'
import { scenePathOf, useLevelStore } from '@/stores/level'
import { readDocument } from '@/model/documentNames'
import { useDiffer, usePatch } from './detailsTargets'

/** The arrival choice that stands for the start the scene names, else its first. */
const NAMED_START = ''
const NO_LABELS: readonly string[] = []

/** The labels of a scene's Player Starts, read off its actors as its file or the store holds them. */
function startLabels(actors: unknown): string[] {
  if (!Array.isArray(actors)) return []
  const labels = actors.flatMap(actor =>
    isRecord(actor) &&
    actor.kind === 'playerStart' &&
    typeof actor.label === 'string' &&
    actor.label
      ? [actor.label]
      : [],
  )
  return [...new Set(labels)]
}

/**
 * The Player Start labels of the scene at `path`: the open scene's as the editor holds it, unsaved
 * starts included, another's as its file says, read again whenever that file changes.
 */
function useSceneStarts(path: string | undefined): readonly string[] {
  const open = useLevelStore(scenePathOf)
  // Compared by content: an actor dragged in the viewport does not redraw the section.
  const openLabels = useLevelStore(
    useShallow(state =>
      path && scenePathOf(state) === path ? startLabels(state.level?.actors) : NO_LABELS,
    ),
  )
  const [read, setRead] = useState<{ path: string; labels: readonly string[] } | null>(null)
  const wanted = path && path !== open ? path : null
  useFilesSettled(
    async (fs, alive) => {
      if (!wanted) return
      // A scene gone or unreadable offers no start: « the start it names » is still chosen.
      const scene = await orElse(readDocument(fs, wanted), null)
      if (alive())
        setRead({ path: wanted, labels: isRecord(scene) ? startLabels(scene.actors) : NO_LABELS })
    },
    [wanted],
    change => wanted !== null && isAtOrUnder(wanted, change.path),
  )
  if (!path) return NO_LABELS
  return path === open ? openLabels : read?.path === path ? read.labels : NO_LABELS
}

/**
 * Where a change of scene can take the player in `scene`: the start it names, then each labelled
 * start of it, and `kept` — the label held — when no start of that scene bears it.
 */
function useStartChoices(scene: string | undefined, kept: string | undefined) {
  const { t } = useTranslation()
  const starts = useSceneStarts(scene)
  return [
    { value: NAMED_START, label: t('details.changeScene.namedStart') },
    ...starts.map(label => ({ value: label, label })),
    // Held but named by no start of that scene — renamed, or the scene still being read: shown
    // as such, so what the game falls back from is seen, as a file slot shows a file gone.
    ...(kept && !starts.includes(kept)
      ? [
          {
            value: kept,
            label: t('details.changeScene.startMissing', { name: kept }),
            disabled: true,
          },
        ]
      : []),
  ]
}

/**
 * A change of scene as an edit sends it: a patch merges into what the actor holds, and `start:
 * null` takes off the label the last choice bore — another scene's, or one the scene names no
 * more.
 */
type TravelPatch = { scene: string; start: string | null }

/** What a change of scene is edited by: the travel held, and the words and ids of its two rows. */
type SceneTravelRowsProps = {
  travel: SceneTravel | undefined
  /** Whether the actors edited together go to other scenes: the scene row reads « Multiple Values ». */
  sceneMixed: boolean
  /** Whether they hold other travels: the start row is drawn only where they agree. */
  travelMixed: boolean
  sceneLabel: string
  emptyLabel: string
  sceneHint: string
  sceneScId: string
  startScId: string
  /** What both rows wait on, greyed; nothing when they act. */
  waiting?: string
  onChange(travel: TravelPatch | undefined): void
}

/**
 * The scene a change of scene takes the player to, and the Player Start they arrive at there, by
 * its label: a trigger's door, a sequence player's end.
 */
export function SceneTravelRows(props: SceneTravelRowsProps) {
  const { travel, sceneMixed, waiting, onChange } = props
  const { t } = useTranslation()
  const startOptions = useStartChoices(travel?.scene, travel?.start)
  return (
    <>
      <AssetField
        label={props.sceneLabel}
        // No choice named where they disagree; « none » still empties them all.
        value={sceneMixed ? null : (travel?.scene ?? null)}
        accepts={SCENES}
        emptyLabel={props.emptyLabel}
        unnamedLabel={sceneMixed ? t('details.multipleValues') : undefined}
        hint={HINT_LEFT(props.sceneHint)}
        waiting={waiting}
        scId={props.sceneScId}
        // Another scene has its own starts: the one chosen in the last is not carried over.
        onChange={ownGesture((scene: string | null) =>
          onChange(scene === null ? undefined : { scene, start: null }),
        )}
      />
      {travel && !props.travelMixed && (
        <SelectField<string>
          label={t('details.changeScene.start')}
          value={travel.start ?? NAMED_START}
          options={startOptions}
          {...rowState(t('details.changeScene.startHint'), waiting)}
          scId={props.startScId}
          onChange={ownGesture(start =>
            onChange({ scene: travel.scene, start: start === NAMED_START ? null : start }),
          )}
        />
      )}
    </>
  )
}

/** A step the game takes with no code — a button's click, a sequence event's « then » —, as read. */
type NoCodeStep<K extends string> = { kind: K; travel?: SceneTravel }

/**
 * What a step done with no code does — a button's click, a sequence event's « then »: nothing, take
 * the player to a scene and a Player Start there, or what else `kinds` offers (its rows the
 * caller's, after these). Another choice starts with nothing named; each change writes the whole
 * step, a start taken off (null) left out.
 */
export function ThenChoiceRows<K extends string>(props: {
  value: NoCodeStep<K> | undefined
  /** What it may do besides nothing, each worded under `prefix`. */
  kinds: readonly K[]
  label: string
  hint: string
  prefix: KeyPrefix
  scId: string
  sceneHint: string
  sceneScId: string
  startScId: string
  onChange(step: NoCodeStep<K> | null): void
}) {
  const { value, onChange } = props
  const { t } = useTranslation()
  const kind = value?.kind ?? 'nothing'
  return (
    <>
      <ChoiceRow<'nothing' | K>
        label={props.label}
        hint={props.hint}
        value={kind}
        options={['nothing', ...props.kinds]}
        prefix={props.prefix}
        scId={props.scId}
        onChange={next => {
          if (next === kind) return
          onChange(next === 'nothing' ? null : { kind: next })
        }}
      />
      {value?.kind === 'openScene' && (
        <SceneTravelRows
          travel={value.travel}
          sceneMixed={false}
          travelMixed={false}
          sceneLabel={t('details.sequencePlayer.endScene')}
          emptyLabel={t('details.sequencePlayer.noScene')}
          sceneHint={props.sceneHint}
          sceneScId={props.sceneScId}
          startScId={props.startScId}
          onChange={travel => {
            if (!travel) return onChange({ kind: value.kind })
            const { scene, start } = travel
            onChange({ kind: value.kind, travel: start ? { scene, start } : { scene } })
          }}
        />
      )}
    </>
  )
}

/**
 * Trigger › Change scene: the scene the player is taken to as they enter the volume — a door
 * into a house — and the Player Start they arrive at there, by its label. The game does it; no
 * script is needed.
 */
export function ChangeSceneSection({ actor }: { actor: ActorOf<'trigger'> }) {
  const { t } = useTranslation()
  const patch = usePatch(actor)
  const mixed = useDiffer(actor)(one => one.changeScene)
  return (
    <PropertySection title={t('details.changeScene.title')} scId="trigger.changeScene">
      <SceneTravelRows
        travel={actor.changeScene}
        sceneMixed={mixed}
        travelMixed={mixed}
        sceneLabel={t('details.changeScene.scene')}
        emptyLabel={t('details.changeScene.none')}
        sceneHint={t('details.changeScene.sceneHint')}
        sceneScId="trigger.changeScene.scene"
        startScId="trigger.changeScene.start"
        onChange={changeScene => patch({ changeScene })}
      />
    </PropertySection>
  )
}
