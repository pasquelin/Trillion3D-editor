import { useMemo } from 'react'
import { useTranslation } from 'react-i18next'
import { Button } from '@/components/Button'
import { PropertySection } from '@/components/PropertySection'
import { QuietNote } from '@/components/QuietNote'
import { act } from '@/core/actions/registry'
import { ObjectPartitionFields } from '@/features/compile/ObjectPartitionFields'
import { actorSettingsOf, useScenePartition } from '@/features/level/partitionRule'
import { HINT_LEFT } from '@/helpers/tooltip'
import type { Actor } from '@/model/level'
import { sameFieldValue, useDetailsTargets } from './detailsTargets'

/** The way to the scene's HLOD layers and grids, from the scene or from an actor. */
export function OpenPartitionButton() {
  const { t } = useTranslation()
  return (
    <Button
      {...HINT_LEFT(t('details.partition.openHint'))}
      onClick={() => act('level.showPartition', {}, 'ui')}
    >
      {t('details.partition.open')}
    </Button>
  )
}

/**
 * An actor's place in the scene's HLOD and streaming, among the layers and grids of the scene.
 * Folded, and its fields drawn only unfolded: most actors keep the defaults, and a selection of
 * hundreds redraws at each step of a drag.
 */
export function ActorPartitionSection({ actor }: { actor: Actor }) {
  const { t } = useTranslation()
  return (
    <PropertySection
      title={t('details.partition.title')}
      description={t('details.partition.pending')}
      defaultOpen={false}
      scId="actor.partition"
    >
      <OpenPartitionButton />
      <ActorPartitionFields actor={actor} />
    </PropertySection>
  )
}

/** The fields an object of a compiled model has, written to every actor selected. */
function ActorPartitionFields({ actor }: { actor: Actor }) {
  const options = useScenePartition()
  const { ids, actors } = useDetailsTargets(actor)
  const settings = useMemo(
    () => actors.map(one => actorSettingsOf(one.partition, options)),
    [actors, options],
  )
  const own = actorSettingsOf(actor.partition, options)
  return (
    <ObjectPartitionFields
      effective={options}
      own={own}
      id="actor.partition"
      Note={QuietNote}
      differ={read => settings.some(one => !sameFieldValue(read(one), read(own)))}
      set={patch => act('level.setActorPartition', { ids, ...patch }, 'ui')}
    />
  )
}
