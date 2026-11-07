import type { ReliefMask } from '@/model/world'
import type { ReliefSculpt } from './reliefPacking'

export type { ReliefMask }

/**
 * One edit's contribution to a combined height. Identity (id, name, locked) lives on
 * `TerrainEditLayer` — this is the blend the height functions read.
 */
export type ReliefOverlay = {
  enabled: boolean
  alpha: number
  sculpt?: ReliefSculpt
  mask?: ReliefMask
}
