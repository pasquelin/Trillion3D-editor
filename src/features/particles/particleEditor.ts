import { create } from 'zustand'
/** Which emitter of each open system its stack shows, by path: the one picked in its list. */
const useSelectedEmitters = create<Record<string, string>>(() => ({}))

export function selectEmitter(path: string, id: string): void {
  useSelectedEmitters.setState({ [path]: id })
}

/** The emitter the stack shows: the one picked while it still exists, else the first. */
export function useSelectedEmitter<E extends { id: string }>(
  path: string,
  emitters: readonly E[],
): E | null {
  const picked = useSelectedEmitters(state => state[path])
  return emitters.find(emitter => emitter.id === picked) ?? emitters[0] ?? null
}
