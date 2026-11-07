import type { AiRoleId } from '@shared/domain/aiRole'
import type { Job } from '@shared/domain/job'
import type { ModelFamily } from '@shared/domain/model'
import type { FormValues } from '@/helpers/dynamicForm'
import { createMountedHost, type MountedHost } from '@/helpers/hostRegistry'
import { listeners } from '@/helpers/listeners'
import type { GenerationInput } from '@/generation/generationInputs'

/** What the open generator is about to send, as an agent reads it before paying for it. */
export type ArmedGeneration = {
  modelId: string
  operation: AiRoleId
  family: ModelFamily
  parameters: FormValues
  sources: readonly GenerationInput[]
}

type Generator = {
  /** What it would send, or `null` while no model is armed or its form is still being read. */
  armed: () => ArmedGeneration | null
  /** Why its form for a model will never fill — the model's description was refused — or `null`. */
  refused: () => { modelId: string; reason: string } | null
  /** Sends what it shows. */
  submit: () => Promise<Job | null>
}

const host = createMountedHost<Generator>()
const changes = listeners()

/**
 * The generator panel on screen, reachable by the actions — AI Desktop Studio's
 * `generatorBridge`: the button and an agent run exactly what the person sees, through
 * `generator.submit`. Each mount and teardown is told, so a wait on the panel wakes on it.
 */
export const generatorHost: MountedHost<Generator> = {
  hold: generator => {
    const release = host.hold(generator)
    changes.emit()
    return () => {
      release()
      changes.emit()
    }
  },
  get: host.get,
}

/** Called by the panel when what it would send changed: a wait for its form wakes on it. */
export const generatorChanged = (): void => changes.emit()

/**
 * Told whenever the generator mounts, is replaced, goes, or what it would send changed. Returns
 * the way to stop listening.
 */
export const subscribeGenerator = (listener: () => void): (() => void) => changes.on(listener)
