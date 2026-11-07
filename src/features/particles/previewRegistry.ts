import { createHostRegistry } from '@/helpers/hostRegistry'
import type { EmitterSnapshot } from '@/runtime/particles/effectInstance'

/** What the preview of a system's tab answers to: the `particleSystem.preview` action. */
type PreviewControls = {
  restart(): void
  activate(): void
  deactivate(): void
  burst(count: number, emitter?: string): void
  active(): boolean
  snapshot(): EmitterSnapshot[]
}

/** Each shown system's preview, by path: held by its tab while its world stands. */
export const particlePreviews = createHostRegistry<PreviewControls>()
