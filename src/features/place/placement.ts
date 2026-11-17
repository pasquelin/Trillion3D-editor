import { stageInFront, useStageInFront } from '@/features/sequenceEditor/workingScene'
import { editsModelFile, useLevelStore } from '@/stores/level'
import type { PlacedIn } from './placeItems'

/** An action and what it is given. */
type Aimed = { action: string; input: object }

/**
 * What placing the actor `input` describes runs — Place Actors, the Place menu, the tool column's
 * add buttons: `level.addActor`, an actor of the scene; or, while the tab in front is a Level
 * Sequence's showing a stage of its own, `levelSequence.spawn`, an actor of that sequence — what is
 * placed belongs to the world shown, as a drop on that stage does (`stageDrops`).
 */
export function placementOf(input: object): Aimed {
  const path = stageInFront()
  return path
    ? { action: 'levelSequence.spawn', input: { ...input, path } }
    : { action: 'level.addActor', input }
}

const placedInOf = (stage: boolean, model: boolean): PlacedIn =>
  stage ? 'stage' : model ? 'model' : 'scene'

/** Where what is placed now lands (`placementOf`): what Place Actors and the add menus offer. */
export const placedIn = (): PlacedIn =>
  placedInOf(stageInFront() !== null, editsModelFile(useLevelStore.getState()))

/** `placedIn`, followed. */
export const usePlacedIn = (): PlacedIn =>
  placedInOf(useStageInFront(), useLevelStore(editsModelFile))
