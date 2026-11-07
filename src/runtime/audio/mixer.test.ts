import { describe, expect, it } from 'vitest'
import { createMixer } from './mixer'
import { fakeContext, gainAlong, type FakeNode } from './fakeAudio.testFixtures'

function mixer() {
  const fake = fakeContext()
  // `as`: the stand-in carries only the members the mixer calls.
  const made = createMixer(fake.context as unknown as BaseAudioContext)
  // `as`: the fake's nodes are what it handed out.
  const node = (value: AudioNode) => value as unknown as FakeNode
  return { ...fake, mixer: made, node }
}

describe('the sound classes', () => {
  it('plays a class through its own volume, then Master’s', () => {
    const { mixer: made, node, destination } = mixer()
    made.apply({ groups: { master: { volume: 0.5 }, music: { volume: 0.4 } } })
    expect(gainAlong(node(made.input('music')), destination)).toBeCloseTo(0.2)
    expect(gainAlong(node(made.input(null)), destination)).toBeCloseTo(0.5)
    expect(gainAlong(node(made.input('sfx')), destination)).toBeCloseTo(0.5)
  })

  it('sends a class to the reverb through its volume too', () => {
    const { mixer: made, node } = mixer()
    made.apply({ groups: { voice: { volume: 0.3 } } })
    expect(gainAlong(node(made.send('voice')), node(made.reverbBus))).toBeCloseTo(0.3)
  })

  it('overrides a class for a while over the project’s volume, and gives it back', () => {
    const { mixer: made } = mixer()
    made.apply({ groups: { music: { volume: 0.8 } } })
    made.input('music')
    made.override('music', 0.5, 0)
    expect(made.volumeOf('music')).toBeCloseTo(0.4)
    made.clearOverrides(0)
    expect(made.volumeOf('music')).toBeCloseTo(0.8)
  })

  it('limits Master to 32 channels and the others to nothing, unless the project says', () => {
    const { mixer: made } = mixer()
    expect(made.limitOf('master')).toEqual({ maxCount: 32, rule: 'stopFarthestThenOldest' })
    expect(made.limitOf('sfx').maxCount).toBeNull()
    made.apply({ groups: { sfx: { maxCount: 4, rule: 'preventNew' } } })
    expect(made.limitOf('sfx')).toEqual({ maxCount: 4, rule: 'preventNew' })
  })
})
