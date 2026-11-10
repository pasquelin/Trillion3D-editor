import type { InputMapModule } from '@shared/domain/inputMap'
import { projectDocuments } from '@/features/play/projectDocuments'
import { readInputMaps, type ControlMaps } from '@/runtime/inputMap'

/**
 * AI Desktop Studio's `engines/code/projectInputMaps.ts`: the project's control maps as the game
 * reads them — every `.input.json` of the project, through the very source and reader play mode
 * uses. A file the game would refuse is left out, as the game leaves it out; the game says why.
 */
export const projectInputMaps = (): Promise<ControlMaps> =>
  readInputMaps(projectDocuments('inputMap'), () => {})

/** Whether `id` is carried by more than one file — asked of ONE id, where the next finds any. */
export function isDuplicateInputMapId(maps: readonly InputMapModule[], id: string): boolean {
  return maps.filter(one => one.map.id === id).length > 1
}
