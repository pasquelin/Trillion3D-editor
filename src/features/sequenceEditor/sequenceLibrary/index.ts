import { z } from 'zod'
import {
  familiesFrom,
  idsOf,
  mergedFamilies,
  type IdIn,
  type TemplateFamily,
} from '@/model/templateFamily'
import { ACTION_BEATS } from './actionBeats'
import { CAMERA_MOVES } from './cameraMoves'
import { CAMERA_SHAKES } from './cameraShakes'
import { DIALOGUE_SETUPS } from './dialogueSetups'
import type { Preset } from './draft'
import { ESSENTIALS } from './essentials'
import { GAMEPLAY_LOOPS } from './gameplayLoops'
import { LIGHT_CUES } from './lightCues'
import { OBJECT_MOVES } from './objectMoves'
import type { PresetScene } from './stage'
import { STORY_BEATS } from './storyBeats'

/**
 * The Level Sequence library: what a new sequence can start from. Each preset is built for the
 * scene it is made in, from what that scene offers, and stored as one of ADS's five templates.
 */

const FAMILIES = {
  essentials: ESSENTIALS,
  cameraMoves: CAMERA_MOVES,
  cameraShakes: CAMERA_SHAKES,
  storyBeats: STORY_BEATS,
  dialogueSetups: DIALOGUE_SETUPS,
  actionBeats: ACTION_BEATS,
  lightCues: LIGHT_CUES,
  objectMoves: OBJECT_MOVES,
  gameplayLoops: GAMEPLAY_LOOPS,
}

const RECIPES = mergedFamilies(FAMILIES)

export type SequencePreset = IdIn<typeof FAMILIES>

/** Read off the families, never relisted: a preset added there is offered everywhere at once. */
export const SEQUENCE_PRESETS: readonly SequencePreset[] = idsOf(RECIPES)

export const SequencePreset = z.enum(SEQUENCE_PRESETS)

/** The families with the presets each holds, in the library's order: `essentials` first. */
export const SEQUENCE_FAMILIES: readonly TemplateFamily<SequencePreset>[] = familiesFrom(FAMILIES)

/** The sequence a preset makes for `scene`, and the Sequence Player it is played by, if any. */
export const presetSequence = (preset: SequencePreset, scene: PresetScene): Preset =>
  RECIPES[preset](scene)
