import { mdiAngleAcute, mdiGrid, mdiResize } from '@mdi/js'
import { useCallback } from 'react'
import { useTranslation } from 'react-i18next'
import { formatDecimal } from '@/helpers/format'
import {
  SNAP_ROTATE_DIVISIONS,
  SNAP_ROTATE_STEPS,
  SNAP_SCALE_RATIOS,
  SNAP_TRANSLATE_STEPS,
  type StepKind,
} from '../snapping'

/**
 * The three snaps that advance a drag BY an amount, declared once, as AI Desktop Studio's
 * `sceneSnapControls.ts`. A length reads in metres — the editor has no display unit — an angle in
 * degrees, a ratio wears nothing at all.
 */
type SnapReading = 'length' | 'angle' | 'ratio'

export type SnapStepControl = {
  kind: StepKind
  icon: string
  labelKey: string
  /** Two halves, one sentence: what the icon toggles, then what the menu sets. */
  descriptionKey: string
  /** Names the menu half: two buttons of one name side by side cannot be told apart. */
  stepsKey: string
  steps: readonly number[]
  /** A second family of 360 divided by a power of two — the one menu that has one. */
  divisions?: readonly number[]
  reads: SnapReading
}

export const SNAP_STEP_CONTROLS: readonly SnapStepControl[] = [
  {
    kind: 'translate',
    icon: mdiGrid,
    labelKey: 'snapBar.translate',
    descriptionKey: 'snapBar.translateHint',
    stepsKey: 'snapBar.translateSteps',
    steps: SNAP_TRANSLATE_STEPS,
    reads: 'length',
  },
  {
    kind: 'rotate',
    icon: mdiAngleAcute,
    labelKey: 'snapBar.rotate',
    descriptionKey: 'snapBar.rotateHint',
    stepsKey: 'snapBar.rotateSteps',
    steps: SNAP_ROTATE_STEPS,
    divisions: SNAP_ROTATE_DIVISIONS,
    reads: 'angle',
  },
  {
    kind: 'scale',
    icon: mdiResize,
    labelKey: 'snapBar.scale',
    descriptionKey: 'snapBar.scaleHint',
    stepsKey: 'snapBar.scaleSteps',
    steps: SNAP_SCALE_RATIOS,
    reads: 'ratio',
  },
]

const SNAP_READING_KEYS: Record<SnapReading, string> = {
  length: 'snapBar.lengthValue',
  angle: 'snapBar.angleValue',
  ratio: 'snapBar.ratioValue',
}

/** Enough for the finest value each list holds: a ratio goes to 0.015625, the rest to 0.001. */
const DIGITS: Record<SnapReading, number> = { length: 3, angle: 3, ratio: 6 }

/** How a snap step reads: its figure, wearing the symbol its kind takes. */
type SnapReader = (reads: SnapReading, step: number) => string

/** Written once because the bar and its menu both compose it. */
export function useSnapReading(): SnapReader {
  const { t, i18n } = useTranslation()
  return useCallback(
    (reads, step) =>
      t(SNAP_READING_KEYS[reads], {
        value: formatDecimal(step, i18n.language, { digits: DIGITS[reads], grouped: false }),
        unit: t('snapBar.unitM'),
      }),
    [t, i18n.language],
  )
}

/**
 * How a fly speed reads. ALWAYS one decimal: the length then follows the whole part alone, which
 * is what lets the widest reading be taken from the bound.
 */
export function useSpeedReading(): (speed: number) => string {
  const { t, i18n } = useTranslation()
  return useCallback(
    speed =>
      t('snapBar.speedValue', {
        value: formatDecimal(speed, i18n.language, { digits: 1, least: 1 }),
      }),
    [t, i18n.language],
  )
}
