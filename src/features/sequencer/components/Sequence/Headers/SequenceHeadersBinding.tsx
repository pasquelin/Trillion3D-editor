import {
  mdiAccountOutline,
  mdiChevronDown,
  mdiChevronRight,
  mdiDeleteOutline,
  mdiLightningBolt,
  mdiPlus,
} from '@mdi/js'
import { useTranslation } from 'react-i18next'
import { ToolButton } from '@/components/ToolButton'
import { UiIcon } from '@/components/UiIcon'
import { act } from '@/core/actions/registry'
import type { BindingRow } from '@/engines/timeline/sequenceBandRows'
import { HINT_RIGHT, TIP_RIGHT } from '@/helpers/tooltip'
import { actorsById, inHierarchy } from '@/model/hierarchy'
import { appliesTo, isSceneOnly, TRACK_PROPERTIES, type TrackProperty } from '@/model/sequence'
import { patchSequencerView, sequencerViewOf } from '@/stores/sequencer'
import { TimelineRow } from '../../../../timeline/components/Timeline/Row/TimelineRow'
import { useActedScene } from '../../../workingScene'
import { SequenceHeaderCell } from './SequenceHeaderCell'
import { SequenceHeadersKey } from './SequenceHeadersKey'
import { SequenceHeadersPicker } from './SequenceHeadersPicker'

/**
 * A bound actor's line — ADS's `AnimationHeadersSubject`: its name folds its tracks open, its
 * diamond keys every track at the head (or takes the key standing there off), whether the
 * sequence spawns it (a spawnable), whether it plays the player's pawn wherever the sequence plays
 * (the Player binding), and the two buttons of a binding: « + Track » and remove.
 */
export function SequenceHeadersBinding({ path, row }: { path: string; row: BindingRow }) {
  const { t } = useTranslation()
  const spawn = row.binding.spawn
  const player = row.binding.player === true
  // In the scene its tab shows, through the level's id index: a find per row would scan every actor
  // on each gizmo step.
  const placed = useActedScene(path, scene =>
    scene ? (actorsById(scene.level).get(row.binding.actorId)?.kind ?? null) : null,
  )
  // Possessed or spawned, the actor goes to or from the scene its tab shows: none on its stage.
  // What only a scene holds, or hangs in a hierarchy there, never becomes the sequence's own.
  const stage = useActedScene(path, scene => scene === null)
  const hung = useActedScene(path, scene => {
    const actor = scene ? actorsById(scene.level).get(row.binding.actorId) : undefined
    return scene !== null && actor !== undefined && inHierarchy(scene.level, actor)
  })
  const kind = spawn?.kind ?? placed
  const convertRefused = stage
    ? t('sequencer.needs.shownScene')
    : !spawn && kind && isSceneOnly(kind)
      ? t('sequencer.sceneOnly')
      : !spawn && hung
        ? t('sequencer.needs.unparented')
        : null
  const convert = spawn
    ? t('sequencer.possessHint')
    : player
      ? t('sequencer.spawnablePlayerHint')
      : t('sequencer.spawnableHint')
  const held = new Set(row.binding.tracks.map(track => track.property))
  const addable: (TrackProperty | 'animation')[] = kind
    ? TRACK_PROPERTIES.filter(property => appliesTo(property, kind) && !held.has(property))
    : []
  // The Skeletal Animation track: a model's clips, laid as blocks.
  if (kind === 'model' && !row.binding.animation) addable.push('animation')

  const toggle = (): void => {
    const open = sequencerViewOf(path).expanded
    patchSequencerView(path, {
      expanded: open.includes(row.id) ? open.filter(id => id !== row.id) : [...open, row.id],
    })
  }

  return (
    <TimelineRow height={row.height} data-testid={`sequence-binding-${row.id}`}>
      <button
        type="button"
        {...HINT_RIGHT(row.missing ? t('sequencer.missingHint') : t('animation.foldHint'))}
        className="text-text text-tiny flex min-w-0 items-center gap-0.5 text-left"
        onClick={toggle}
      >
        <UiIcon path={row.expanded ? mdiChevronDown : mdiChevronRight} size={12} />
        <span
          className={row.missing ? 'text-muted min-w-0 flex-1 truncate' : 'min-w-0 flex-1 truncate'}
        >
          {row.missing ? t('sequencer.missing', { name: row.name }) : row.name}
        </span>
      </button>

      <SequenceHeaderCell>
        <SequenceHeadersKey
          path={path}
          row={row}
          name={row.name}
          disabled={row.missing || held.size === 0}
        />
        <ToolButton
          icon={mdiAccountOutline}
          label={player ? t('sequencer.unmarkPlayer') : t('sequencer.markPlayer')}
          description={player ? t('sequencer.unmarkPlayerHint') : t('sequencer.markPlayerHint')}
          tooltip={TIP_RIGHT}
          variant="header"
          active={player}
          onClick={() =>
            act('levelSequence.playerBinding', {
              path,
              bindingIds: [row.binding.id],
              player: !player,
            })
          }
        />
        <ToolButton
          icon={mdiLightningBolt}
          label={spawn ? t('sequencer.possess') : t('sequencer.spawnable')}
          description={convertRefused ? `${convertRefused} ${convert}` : convert}
          tooltip={TIP_RIGHT}
          variant="header"
          active={spawn !== undefined}
          disabled={convertRefused !== null || row.missing}
          onClick={() =>
            act('levelSequence.spawnable', {
              path,
              bindingIds: [row.binding.id],
              spawn: spawn === undefined,
            })
          }
        />
        <SequenceHeadersPicker
          icon={mdiPlus}
          label={t('sequencer.addTrackMenu')}
          description={t('sequencer.addTrackMenuHint')}
          items={addable.map(property => ({
            key: property,
            label: t(`sequencer.property.${property}`),
            hint: t(`sequencer.propertyHint.${property}`),
          }))}
          onPick={property => {
            act('levelSequence.addTrack', { path, actorId: row.binding.actorId, property })
            if (!sequencerViewOf(path).expanded.includes(row.id)) toggle()
          }}
        />
        <ToolButton
          icon={mdiDeleteOutline}
          label={t('sequencer.unbind', { name: row.name })}
          description={t('sequencer.unbindHint')}
          tooltip={TIP_RIGHT}
          variant="header"
          onClick={() => act('levelSequence.unbind', { path, bindingIds: [row.binding.id] })}
        />
      </SequenceHeaderCell>
    </TimelineRow>
  )
}
