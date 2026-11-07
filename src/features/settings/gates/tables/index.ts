import type { Gate } from '../gate'
import { IMAGE_GATES } from './image'
import { INDIRECT_LIGHT_GATES } from './indirectLight'
import { REFLECTIONS_GATES } from './reflections'
import { SAMPLED_LIGHTS_GATES } from './sampledLights'
import { SHADOWS_GATES } from './shadows'
import { SKY_GATES } from './sky'
import { VIEW_DISTANCE_GATES } from './viewDistance'
import { VOLUMES_GATES } from './volumes'
import { WINDOW_GATES } from './window'

/** Every gate of the window, a lot per family group. A root comes before what hangs from it. */
export const GATES: readonly Gate[] = [
  ...WINDOW_GATES,
  ...SKY_GATES,
  ...IMAGE_GATES,
  ...SHADOWS_GATES,
  ...INDIRECT_LIGHT_GATES,
  ...REFLECTIONS_GATES,
  ...VIEW_DISTANCE_GATES,
  ...SAMPLED_LIGHTS_GATES,
  ...VOLUMES_GATES,
]
