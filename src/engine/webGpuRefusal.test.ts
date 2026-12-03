import { afterEach, describe, expect, it, vi } from 'vitest'
import { engineAskingWebGpu, webGpu } from '@/testing/webGpu-fixtures'

// The engine's own test of WebGPU answers for the engine loaded.
vi.mock('./loadEngine', () => ({ loadEngine: async () => engineAskingWebGpu }))

/** A browser that grants an adapter, its asks counted, or none while `granting` is false. */
function browser() {
  const held = { granting: false, asked: 0 }
  const gpu = webGpu()
  const requestAdapter = async () => {
    held.asked += 1
    return held.granting ? gpu.requestAdapter() : null
  }
  Object.defineProperty(navigator, 'gpu', { configurable: true, value: { ...gpu, requestAdapter } })
  return held
}

/** The question of a page afresh. */
async function page() {
  vi.resetModules()
  return (await import('./webGpuRefusal')).webGpuRefusal
}

afterEach(() => Reflect.deleteProperty(navigator, 'gpu'))

describe('the engine’s answer whether it can draw with WebGPU', () => {
  // An adapter refused once — the browser's GPU process restarting — was kept as the page's
  // answer: every view opened afterwards said WebGPU was missing until the page was reloaded.
  it('asks again after a refusal', async () => {
    const machine = browser()
    const webGpuRefusal = await page()
    expect(await webGpuRefusal()).toBe('no WebGPU adapter')

    machine.granting = true
    expect(await webGpuRefusal()).toBeNull()
  })

  it('is not asked again once the engine can draw', async () => {
    const machine = browser()
    machine.granting = true
    const webGpuRefusal = await page()
    expect(await webGpuRefusal()).toBeNull()

    expect(await webGpuRefusal()).toBeNull()
    expect(machine.asked).toBe(1)
  })

  // The engine's test throwing — its adapter request rejecting — reached the exported player as a
  // general failure, where it said before that the game needs WebGPU.
  it('is a refusal, in the error’s words, when the engine’s test throws, and asks again after', async () => {
    const machine = browser()
    const gpu = webGpu()
    Object.defineProperty(navigator, 'gpu', {
      configurable: true,
      value: {
        ...gpu,
        requestAdapter: async () => {
          machine.asked += 1
          if (machine.asked === 1) throw new Error('the GPU process restarted')
          return gpu.requestAdapter()
        },
      },
    })
    const webGpuRefusal = await page()
    expect(await webGpuRefusal()).toBe('the GPU process restarted')

    expect(await webGpuRefusal()).toBeNull()
  })
})
