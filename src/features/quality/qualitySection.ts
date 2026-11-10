import type { ActionResult } from '@/core/actions/registry'
import type { EngineSchema } from '@/engine/engineSchema'
import type { QualityState } from '@/engine/engineSettings'
import type { QualityChange } from '@/features/engine/quality'
import type { EngineSettings } from '@/model/level'
import type { Words } from './qualityReading'
import type { QualityLevels } from './useLiveQuality'

/** What every section of the panel is handed. */
export type QualitySection = {
  schema: EngineSchema
  /** The quality settings at the panel's scope: the level's over the project's on the level. */
  quality: NonNullable<EngineSettings['quality']>
  /** What the viewport draws now; `null` while none answers. */
  live: QualityState | null
  levels: QualityLevels | null
  words: Words
  /** Writes through `engine.setQuality`, at the panel's scope; may answer its result. */
  set: (change: QualityChange) => Promise<ActionResult> | void
}
