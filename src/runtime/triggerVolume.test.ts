import { describe, expect, it } from 'vitest'
import { insideTrigger, type TriggerVolume } from './components'

const BOX: [number, number, number] = [1, 1, 1]

describe('a trigger’s volume (box, sphere and capsule)', () => {
  it('is a box when the scene names no shape, as triggers saved before', () => {
    expect(insideTrigger([0.9, 0.9, 0.9], { extent: BOX })).toBe(true)
    expect(insideTrigger([1.1, 0, 0], { extent: BOX })).toBe(false)
  })

  it('is a ball of its radius', () => {
    const ball: TriggerVolume = { shape: 'sphere', extent: BOX, radius: 2 }
    expect(insideTrigger([1.4, 1.4, 0], ball)).toBe(true)
    expect(insideTrigger([1.5, 1.5, 0], ball)).toBe(false)
  })

  it('is a capsule standing along Y, round at both ends', () => {
    const capsule: TriggerVolume = {
      shape: 'capsule',
      extent: BOX,
      radius: 0.5,
      halfHeight: 1,
    }
    expect(insideTrigger([0, 1.4, 0], capsule)).toBe(true)
    expect(insideTrigger([0, 1.6, 0], capsule)).toBe(false)
    expect(insideTrigger([0.45, 0, 0], capsule)).toBe(true)
    expect(insideTrigger([0.45, 1.4, 0], capsule)).toBe(false)
  })
})
