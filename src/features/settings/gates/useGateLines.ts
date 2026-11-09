import { useMemo } from 'react'
import { useDraftValue } from '@/stores/settingsDraft'
import { descriptorAt } from '../registry'

/** The lines of the window a gate reads. Fixed, so the hooks below keep one order. */
export const GATE_LINES = [
  'debug.stats',
  'debug.diagnosticView',
  'three.navigationPreset',
  'three.navigationCustomOrbit',
  'three.orbitAroundSelection',
  'audio.music.maxCount',
  'audio.sfx.maxCount',
  'audio.voice.maxCount',
] as const

const nothingStored = (): undefined => undefined

function useLine(path: string): unknown {
  const stored = (descriptorAt(path)?.source.useStored ?? nothingStored)()
  return useDraftValue(path, stored)
}

/** The lines as they read now, buffer included; a new object only when one of them moves. */
export function useGateLines(): Readonly<Record<string, unknown>> {
  const values = GATE_LINES.map(useLine)
  // A fixed list, so the dependencies keep one length.
  return useMemo(() => Object.fromEntries(GATE_LINES.map((path, at) => [path, values[at]])), values)
}
