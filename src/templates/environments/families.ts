import { DAYLIGHT } from './daylight'
import { INTERIORS } from './interiors'
import type { Environment } from './kit'
import { NIGHT } from './night'
import { OTHER_WORLDS } from './otherWorlds'
import { STAGES } from './stages'
import { STUDIOS } from './studios'
import { WEATHER } from './weather'

/** The editor's own scene moods and sets, after ADS's eleven, as the library lists them. */
export const ENVIRONMENT_FAMILIES: readonly { id: string; environments: readonly Environment[] }[] =
  [
    { id: 'daylight', environments: DAYLIGHT },
    { id: 'weather', environments: WEATHER },
    { id: 'night', environments: NIGHT },
    { id: 'interiors', environments: INTERIORS },
    { id: 'studios', environments: STUDIOS },
    { id: 'stages', environments: STAGES },
    { id: 'otherWorlds', environments: OTHER_WORLDS },
  ]
