import { describe, expect, it } from 'vitest'
import { compilerOnly, describeEvent, followEvents, type ProgressReport } from './compilerOutput'

function follower() {
  let clock = 0
  const progress: ProgressReport[] = []
  const log: string[] = []
  const events = followEvents(
    {
      progress: report => progress.push(report),
      log: (level, text) => log.push(`${level}: ${text}`),
    },
    () => clock,
  )
  return { events, progress, log, tick: (ms: number) => (clock += ms) }
}

describe('describeEvent', () => {
  it('leads with the id and code, then the catalogue cause and action', () => {
    const line = describeEvent({
      id: 'T3D-E004',
      code: 'INVALID_GLTF',
      message: 'unreadable',
      cause: 'Source glTF rejected',
      action: 'Validate the file',
    })
    expect(line).toBe(
      'T3D-E004 INVALID_GLTF: unreadable — Source glTF rejected — Validate the file',
    )
  })
})

describe('compilerOnly', () => {
  it('names the lock and the derived build cache, never a served file', () => {
    expect(compilerOnly('native/.lock')).toBe(true)
    expect(compilerOnly('native/derived/abc/x.bin')).toBe(true)
    expect(compilerOnly('native/full/manifest.json')).toBe(false)
  })
})

describe('followEvents', () => {
  it('reports a step at most every 120 ms, a new step at once', () => {
    const { events, progress, tick } = follower()
    events.onEvent({ event: 'progress', phase: 'primitive', ratio: 0.1 })
    tick(50)
    events.onEvent({ event: 'progress', phase: 'primitive', ratio: 0.2 })
    events.onEvent({ event: 'progress', phase: 'textures', ratio: 0.3, completed: 1, total: 4 })
    tick(200)
    events.onEvent({ event: 'progress', phase: 'textures', ratio: 0.4 })
    expect(progress).toEqual([
      { phase: 'primitive', ratio: 0.1, completed: null, total: null },
      { phase: 'textures', ratio: 0.3, completed: 1, total: 4 },
      { phase: 'textures', ratio: 0.4, completed: null, total: null },
    ])
  })

  it('tells each warning code once, even on a throttled event, and counts it at the end', () => {
    const { events, log } = follower()
    const warnings = [{ id: 'T3D-W001', message: 'seam' }]
    events.onEvent({ event: 'progress', phase: 'primitive', warnings })
    events.onEvent({ event: 'progress', phase: 'primitive', warnings })
    events.end()
    expect(log).toEqual(['warning: T3D-W001: seam', 'warning: T3D-W001 ×2'])
  })

  it('logs errors and stalls, and returns the largest memory seen', () => {
    const { events, log } = follower()
    events.onEvent({ event: 'accepted', peakRssBytes: 300 })
    events.onEvent({ event: 'progress', phase: 'import', peakRssBytes: 900 })
    events.onEvent({ event: 'complete', peakRssBytes: 600 })
    events.onEvent({ event: 'error', code: 'INVALID_GLTF', message: 'bad' })
    events.onEvent({ event: 'cancelled', code: 'CANCELLED', message: 'stopped' })
    expect(events.end()).toBe(900)
    expect(log).toEqual(['error: INVALID_GLTF: bad', 'info: CANCELLED: stopped'])
  })
})
