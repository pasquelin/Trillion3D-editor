import { useShallow } from 'zustand/react/shallow'
import type { Actor } from '@/model/level'
import { useLevelStore } from '@/stores/level'

/**
 * The open scene's actors `keep` takes, as the choices of a list: each id, named. Read as one flat
 * list of ids and names compared item by item, so a gizmo step that moves one leaves the section
 * that lists them be.
 */
export function useActorChoices(keep: (actor: Actor) => boolean) {
  const flat = useLevelStore(
    useShallow(state =>
      (state.level?.actors ?? []).flatMap(one => (keep(one) ? [one.id, one.name] : [])),
    ),
  )
  return flat.flatMap((id, at) => (at % 2 ? [] : [{ value: id, label: flat[at + 1] ?? '' }]))
}
