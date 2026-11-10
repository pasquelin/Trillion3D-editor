import { useState } from 'react'
import { useShallow } from 'zustand/react/shallow'
import { orElse } from '@shared/promises'
import { useTranslation } from 'react-i18next'
import { isAtOrUnder } from '@shared/domain/folder'
import { isRecord } from '@shared/guards'
import { PropertySection } from '@/components/PropertySection'
import { SelectField } from '@/components/SelectField'
import { ownGesture } from '@/core/gesture'
import { HINT_LEFT } from '@/helpers/tooltip'
import { useFilesSettled } from '@/hooks/useFilesSettled'
import type { ActorOf } from '@/model/level'
import { scenePathOf, useLevelStore } from '@/stores/level'
import { readJson } from '@/vfs/types'
import { sameFieldValue, useKindPeers, usePatch } from './detailsTargets'
import { fileOrNone, NO_FILE, useDocumentChoices } from './documentChoices'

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
      const scene = await orElse(readJson(fs, wanted), null)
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
 * Trigger › Change scene: the scene the player is taken to as they enter the volume — a door
 * into a house — and the Player Start they arrive at there, by its label. The game does it; no
 * script is needed.
 */
export function ChangeSceneSection({ actor }: { actor: ActorOf<'trigger'> }) {
  const { t } = useTranslation()
  const patch = usePatch(actor)
  const peers = useKindPeers(actor)
  const change = actor.changeScene
  const starts = useSceneStarts(change?.scene)
  const differ = peers.some(peer => !sameFieldValue(peer.changeScene, change))
  const sceneChoices = useDocumentChoices(
    'level',
    differ ? null : (change?.scene ?? null),
    t('details.changeScene.none'),
  )
  const kept = change?.start
  const startOptions = [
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
  return (
    <PropertySection title={t('details.changeScene.title')} scId="trigger.changeScene">
      <SelectField<string>
        label={t('details.changeScene.scene')}
        // No choice named where the triggers disagree; « none » still empties them all.
        value={differ ? null : (change?.scene ?? NO_FILE)}
        options={sceneChoices}
        unnamedLabel={differ ? t('details.multipleValues') : undefined}
        hint={HINT_LEFT(t('details.changeScene.sceneHint'))}
        scId="trigger.changeScene.scene"
        // Another scene has its own starts: the one chosen in the last is not carried over.
        onChange={ownGesture(choice => {
          const scene = fileOrNone(choice)
          patch({ changeScene: scene === null ? undefined : { scene } })
        })}
      />
      {change && !differ && (
        <SelectField<string>
          label={t('details.changeScene.start')}
          value={change.start ?? NAMED_START}
          options={startOptions}
          hint={HINT_LEFT(t('details.changeScene.startHint'))}
          scId="trigger.changeScene.start"
          onChange={ownGesture(start =>
            patch({
              changeScene: { scene: change.scene, ...(start !== NAMED_START && { start }) },
            }),
          )}
        />
      )}
    </PropertySection>
  )
}
