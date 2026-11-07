import { describe, expect, it } from 'vitest'
import { advancePlayer, IDLE_PLAYER, playClip, posesOf, stopClip } from './clipPlayer'

const lengths = { Walk: 1, Run: 0.5, Wave: 2 }

describe('one clip played as an animation asset', () => {
  it('loops at its rate from its start position', () => {
    let state = playClip(IDLE_PLAYER, 'Walk', { rate: 2, start: 0.25 })
    state = advancePlayer(state, 0.5, lengths).next
    expect(posesOf(state, lengths)).toEqual([{ key: 'Walk', time: 0.25, weight: 1 }])
  })

  it('holds a clip that does not loop on its last pose, and says it has played out', () => {
    const state = playClip(IDLE_PLAYER, 'Wave', { loop: false })
    const { next, happened } = advancePlayer(state, 3, lengths)
    expect(posesOf(next, lengths)).toEqual([{ key: 'Wave', time: 2, weight: 1 }])
    expect(happened).toEqual([{ kind: 'finished', clip: 'Wave' }])
  })

  it('cross-fades: the clip left fades out while the new one fades in', () => {
    let state = playClip(IDLE_PLAYER, 'Walk')
    state = advancePlayer(state, 0.4, lengths).next
    state = playClip(state, 'Run', { fade: 0.2 })
    state = advancePlayer(state, 0.05, lengths).next
    const poses = posesOf(state, lengths)
    expect(poses.map(pose => pose.key)).toEqual(['Walk', 'Run'])
    expect(poses[0]?.weight).toBeCloseTo(0.75, 5)
    expect(poses[1]?.weight).toBeCloseTo(0.25, 5)
    state = advancePlayer(state, 0.2, lengths).next
    expect(posesOf(state, lengths).map(pose => pose.key)).toEqual(['Run'])
  })

  it('eases out to the rest pose on a stop with a fade', () => {
    let state = stopClip(playClip(IDLE_PLAYER, 'Walk'), 0.5)
    state = advancePlayer(state, 0.25, lengths).next
    expect(posesOf(state, lengths)[0]?.weight).toBeCloseTo(0.5, 5)
    state = advancePlayer(state, 0.5, lengths).next
    expect(posesOf(state, lengths)).toEqual([])
  })

  it('holds still while paused', () => {
    const state = { ...playClip(IDLE_PLAYER, 'Walk', { start: 0.3 }), paused: true }
    expect(posesOf(advancePlayer(state, 1, lengths).next, lengths)[0]?.time).toBeCloseTo(0.3, 5)
  })
})

describe('notifies', () => {
  const notifies = [
    { clip: 'Walk', at: 0, name: 'Start' },
    { clip: 'Walk', at: 0.5, name: 'Footstep' },
    { clip: 'Run', at: 0.1, name: 'Elsewhere' },
  ]

  it('fire when the clip crosses them, every lap, the very start included', () => {
    let state = playClip(IDLE_PLAYER, 'Walk')
    const heard: string[] = []
    for (let frame = 0; frame < 10; frame++) {
      const moved = advancePlayer(state, 0.25, lengths, notifies)
      heard.push(...moved.happened.flatMap(one => (one.kind === 'notify' ? [one.name] : [])))
      state = moved.next
    }
    expect(heard).toEqual(['Start', 'Footstep', 'Start', 'Footstep', 'Start', 'Footstep'])
  })
})
