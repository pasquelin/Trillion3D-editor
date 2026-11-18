import {
  mdiAccountOutline,
  mdiChevronDown,
  mdiChevronRight,
  mdiDeleteOutline,
  mdiLightningBolt,
  mdiPlus,
} from '@mdi/js'
import { useMemo } from 'react'
import { useTranslation } from 'react-i18next'
import { ToolButton } from '@/components/ToolButton'
import { UiIcon } from '@/components/UiIcon'
import { act } from '@/core/actions/registry'
import { useProjectModules } from '@/engine/openProjectModules'
import type { BindingRow } from '@/engines/timeline/sequenceBandRows'
import { HINT_RIGHT, TIP_RIGHT } from '@/helpers/tooltip'
import { useEngineSchema } from '@/hooks/useEngineSchema'
import { actorsById } from '@/model/hierarchy'
import { isSpawnable, playerRefusal, spawnableRefusal, trackKey } from '@/model/sequence'
import { patchSequenceEditorView, sequenceEditorViewOf } from '@/stores/sequenceEditor'
import { TimelineRow } from '../../../../timeline/components/Timeline/Row/TimelineRow'
import { keyablesOf, useMaterialLanded } from '../../../keyableCache'
import { convertedFamily, shownObject } from '../../../pickedSpawn'
import { heldSequence } from '../../../sequenceDocuments'
import { trackChoices } from '../../../trackWords'
import { useActedScene } from '../../../workingScene'
import { SequenceHeaderCell } from './SequenceHeaderCell'
import { SequenceHeadersKey } from './SequenceHeadersKey'
import { SequenceHeadersPicker } from './SequenceHeadersPicker'

/**
 * A bound actor's line — ADS's `AnimationHeadersSubject`: its name folds its tracks open, its
 * diamond keys every track at the head (or takes the key standing there off), whether the
 * sequence spawns it (a spawnable), whether it plays the player's avatar wherever the sequence plays
 * (the Player binding), and the two buttons of a binding: « + Track » and remove.
 */
export function SequenceHeadersBinding({ path, row }: { path: string; row: BindingRow }) {
  const { t } = useTranslation()
  const spawn = row.binding.spawn
  const player = row.binding.player === true
  // In the scene its tab shows, through the level's id index: a find per row would scan every actor
  // on each gizmo step.
  const placed = useActedScene(path, scene =>
    scene ? (actorsById(scene.level).get(row.binding.actorId) ?? null) : null,
  )
  const held = heldSequence(path)
  // Possessed or spawned, the actor goes to or from the scene its tab shows: none on its stage. It
  // goes with every actor hung below it, refused as `levelSequence.spawnable` refuses it
  // (`spawnableRefusal`): one hung under another that stays behind waits for that one, and what
  // only a scene holds never becomes the sequence's own.
  const refused = useActedScene(path, scene => {
    if (!scene) return 'sequenceEditor.needs.shownScene'
    const id = spawn?.id ?? row.binding.actorId
    const found = spawnableRefusal(convertedFamily(scene.level, held, [id], !spawn), !spawn)
    if (!found) return null
    if (found.why === 'hangs')
      return spawn ? 'sequenceEditor.needs.hungCarried' : 'sequenceEditor.needs.unparented'
    return found.actor.id === row.binding.actorId
      ? 'sequenceEditor.sceneOnly'
      : 'sequenceEditor.needs.sceneOnlyBelow'
  })
  const convertRefused = refused && t(refused)
  const actor = spawn ?? placed
  const kind = actor?.kind ?? null
  // The avatar hangs under no actor of the sequence nor holds one: refused on a rig's family. Given
  // back, it always may be.
  const playerRefused = player || !held ? null : playerRefusal(held, row.binding.id)
  const playerWhy =
    playerRefused === 'hangs'
      ? t('sequenceEditor.needs.playerHangs')
      : playerRefused === 'holds'
        ? t('sequenceEditor.needs.playerHolds')
        : null
  const playerHint = player
    ? t('sequenceEditor.unmarkPlayerHint')
    : t('sequenceEditor.markPlayerHint')
  const convert = spawn
    ? t('sequenceEditor.possessHint')
    : player
      ? t('sequenceEditor.spawnablePlayerHint')
      : t('sequenceEditor.spawnableHint')
  const schema = useEngineSchema()
  const { tracks, animation } = row.binding
  // Listed again only as the actor, the engine's table or the material file it wears change, never
  // at each key: a light's or a material's whole table, in every binding's header. A build of that
  // file landing draws it again: the mesh may wear another kind of material since.
  useMaterialLanded(actor)
  const listed = actor && schema ? keyablesOf(schema, actor, shownObject(held, actor.id)) : null
  const fields = useMemo(() => (listed ? [...listed.values()] : []), [listed])
  // Its Spawned track: a spawnable's alone, not the Player binding's, which the game's avatar plays.
  const spawnable = isSpawnable(row.binding)
  // An effect's spawning is not offered while the project switches the particles off.
  const modules = useProjectModules()
  const addable = useMemo(() => {
    if (!kind) return []
    const taken = new Set(tracks.map(track => trackKey(track)))
    if (animation) taken.add('animation')
    return trackChoices(t, kind, fields, taken, spawnable, modules)
  }, [animation, fields, kind, modules, spawnable, t, tracks])

  const toggle = (): void => {
    const open = sequenceEditorViewOf(path).expanded
    patchSequenceEditorView(path, {
      expanded: open.includes(row.id) ? open.filter(id => id !== row.id) : [...open, row.id],
    })
  }

  return (
    <TimelineRow height={row.height} data-testid={`sequence-binding-${row.id}`}>
      <button
        type="button"
        {...HINT_RIGHT(row.missing ? t('sequenceEditor.missingHint') : t('animation.foldHint'))}
        className="text-text text-tiny flex min-w-0 items-center gap-0.5 text-left"
        onClick={toggle}
      >
        <UiIcon path={row.expanded ? mdiChevronDown : mdiChevronRight} size={12} />
        <span
          className={row.missing ? 'text-muted min-w-0 flex-1 truncate' : 'min-w-0 flex-1 truncate'}
        >
          {row.missing ? t('sequenceEditor.missing', { name: row.name }) : row.name}
        </span>
      </button>

      <SequenceHeaderCell>
        <SequenceHeadersKey
          path={path}
          row={row}
          name={row.name}
          disabled={row.missing || row.tracks.length === 0}
        />
        <ToolButton
          icon={mdiAccountOutline}
          label={player ? t('sequenceEditor.unmarkPlayer') : t('sequenceEditor.markPlayer')}
          description={playerWhy ? `${playerWhy} ${playerHint}` : playerHint}
          tooltip={TIP_RIGHT}
          variant="header"
          active={player}
          disabled={playerWhy !== null}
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
          label={spawn ? t('sequenceEditor.possess') : t('sequenceEditor.spawnable')}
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
          label={t('sequenceEditor.addTrackMenu')}
          description={t('sequenceEditor.addTrackMenuHint')}
          items={addable}
          onPick={picked => {
            const ask = addable.find(one => one.key === picked)?.ask
            if (!ask) return
            act('levelSequence.addTrack', { path, actorId: row.binding.actorId, ...ask })
            if (!sequenceEditorViewOf(path).expanded.includes(row.id)) toggle()
          }}
        />
        <ToolButton
          icon={mdiDeleteOutline}
          label={t('sequenceEditor.unbind', { name: row.name })}
          description={t('sequenceEditor.unbindHint')}
          tooltip={TIP_RIGHT}
          variant="header"
          onClick={() => act('levelSequence.unbind', { path, bindingIds: [row.binding.id] })}
        />
      </SequenceHeaderCell>
    </TimelineRow>
  )
}
