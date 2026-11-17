import { useMemo } from 'react'
import { DropAimContext, type DropAim } from '@/components/AssetDropTarget'
import { act } from '@/core/actions/registry'
import { carriedBy } from '@/features/sequenceEditor/pickedSpawn'
import type { Actor } from '@/model/level'
import { DetailsTargetsContext, type DetailsTargets } from './detailsTargets'
import { ActorSection, DrawingSections } from './KindSections'
import { ShadowSection } from './ShadowSection'

/**
 * Details on an actor the Level Sequence `path` carries itself (a spawnable), picked
 * (`levelSequence.selectSpawn`): the fields of its template, which it is built with whenever the
 * sequence plays — its name and tags, its shadows, what it is and how it draws —, every change one
 * step of the sequence (`levelSequence.updateSpawn`). Never its place, which its transform track's
 * keys and the handles on it in its tab's view hold (`moveSpawn`).
 */
export function SpawnDetails({ path, actor }: { path: string; actor: Actor }) {
  const targets = useMemo<DetailsTargets>(
    () => ({
      ids: [actor.id],
      actors: [actor],
      sameKind: true,
      spawn: patch => act('levelSequence.updateSpawn', { path, actorId: actor.id, patch }, 'ui'),
    }),
    [path, actor],
  )
  // What lands after a download lands while the sequence still carries it.
  const aim = useMemo<DropAim>(
    () => () => () => carriedBy(path, actor.id) !== null,
    [path, actor.id],
  )
  return (
    <DetailsTargetsContext value={targets}>
      <DropAimContext value={aim}>
        <ActorSection actor={actor} />
        <ShadowSection actor={actor} />
        <DrawingSections actor={actor} />
      </DropAimContext>
    </DetailsTargetsContext>
  )
}
