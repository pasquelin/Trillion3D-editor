import { useMemo } from 'react'
import { useLevelStore } from '@/stores/level'
import { useWorldLayers } from '@/features/landscape/worldLayers'
import type { FoliageFacts } from '@/features/viewport/foliageTools'
import { selectedCount, useFoliageStore } from './foliageStore'

/** What the Foliage column's buttons read: counts only, so it redraws when one moves. */
export function useFoliageFacts(): FoliageFacts {
  const checked = useFoliageStore(state => state.active)
  const types = useLevelStore(state => state.level?.foliage?.types.length ?? 0)
  // A checked type that was removed does not count.
  const active = useLevelStore(
    state => (state.level?.foliage?.types ?? []).filter(type => checked.includes(type.id)).length,
  )
  const usable = useLevelStore(
    state =>
      (state.level?.foliage?.types ?? []).filter(
        type => checked.includes(type.id) && type.enabled && !type.locked && type.mesh !== '',
      ).length,
  )
  const selected = useFoliageStore(selectedCount)
  const layers = useWorldLayers()
  const terrains = layers.filter(layer => layer.kind === 'relief').length
  // The actors Fill covers besides the terrains (`actorSurface`).
  const surfaces = useLevelStore(
    state =>
      state.level?.actors.filter(
        actor => actor.kind === 'mesh' && (actor.shape === 'box' || actor.shape === 'plane'),
      ).length ?? 0,
  )
  return useMemo(
    () => ({ types, active, terrains, selected, surfaces, usable }),
    [types, active, terrains, selected, surfaces, usable],
  )
}
