import { detectCapabilities } from '#engine/packages/sdk-browser/src/api/capability/capabilities.ts'
import { WEBGPU_REQUIRED_WGSL_FEATURES } from '#engine/packages/sdk-browser/src/session/engine/common.ts'

/**
 * A browser's WebGPU entry (its navigator's `gpu`) that grants an adapter, its shader
 * language offering `wgsl` — every feature the engine requires unless told otherwise. The adapter
 * refuses its device: a world opened on it draws nothing, as in a suite.
 */
export function webGpu(wgsl: readonly string[] = WEBGPU_REQUIRED_WGSL_FEATURES) {
  return {
    wgslLanguageFeatures: new Set(wgsl),
    requestAdapter: async () => ({
      features: new Set<string>(),
      limits: {},
      requestDevice: async () => {
        throw new Error('this suite grants no WebGPU device')
      },
    }),
  }
}

/** A browser that offers WebGPU and grants an adapter, but whose shader language lacks what the
 *  engine requires: the engine refuses to draw there. */
export const webGpuLackingWgsl = () => webGpu([])

/** An engine that holds only its own test of WebGPU, run on the page's navigator: what a suite's
 *  stand-in for `loadEngine` answers. */
export const engineAskingWebGpu = { detectCapabilities }
