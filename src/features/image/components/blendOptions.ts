import type { TFunction } from 'i18next'
import { BLEND_MODES, type BlendMode } from '@shared/domain/canvasBlend'
import type { SelectOption } from '@/components/SelectField'
import type { CanvasState } from '@/engines/canvas/canvasState'
import { blendRefusal, holdsLight, refusalWords } from '../layerRules'
import { BLEND_NAMES } from './layerWords'

/**
 * Every blend a layer's or a style's menu offers, as a picture of `state`'s depth takes it: on a
 * float picture, those that read tones under 1 greyed, saying why (rule 9).
 */
export const blendOptions = (
  state: Pick<CanvasState, 'depth'>,
  t: TFunction,
): SelectOption<BlendMode>[] =>
  BLEND_MODES.map(mode => {
    const refused = blendRefusal(state, mode)
    return {
      value: mode,
      label: t(BLEND_NAMES[mode]),
      ...(refused ? { disabled: true, tip: refusalWords(refused) } : {}),
    }
  })

/** A blend's hint, the float picture's rule said after it. */
export const blendHint = (hint: string, state: Pick<CanvasState, 'depth'>): string =>
  [hint, holdsLight(state) && refusalWords('floatBlend')].filter(Boolean).join(' ')
