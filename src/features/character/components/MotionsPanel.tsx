import { useFrontPath } from '@/features/shell/documents'
import { CharacterMotionPicker } from './CharacterMotionPicker'

/**
 * A model's Animation mode, its panel in Place Actors' place: what the model can play — its own
 * clips, the editor's library, a project's motion file, another model's clips —, one click showing
 * one on the model in its tab.
 */
export function MotionsPanel() {
  const path = useFrontPath('model')
  return path ? <CharacterMotionPicker key={path} path={path} /> : null
}
