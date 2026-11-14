import { describe, expect, it } from 'vitest'
import { SECOND } from '@shared/domain/time'
import { emptySequence, LIGHT_INTENSITY, type Sequence } from '@/model/sequence'
import { newKey } from './sequenceCurve'
import { cutAt, frameAt } from './sequenceEval'

const sequence = (change: Partial<Sequence>): Sequence => ({
  ...emptySequence('custom', 'level'),
  ...change,
})

describe('a sequence read at an instant', () => {
  it('gives each binding one value per channel, none where a channel has no key', () => {
    const frame = frameAt(
      sequence({
        bindings: [
          {
            id: 'b',
            actorId: 'box',
            name: 'Box',
            tracks: [
              {
                id: 't',
                ...LIGHT_INTENSITY,
                channels: [{ keys: [newKey(0, 2, 'linear'), newKey(SECOND, 4, 'linear')] }],
              },
              { id: 'v', property: 'visible', channels: [{ keys: [] }] },
            ],
          },
        ],
      }),
      SECOND / 2,
    )
    expect(frame.bindings[0]?.values).toEqual({
      'light.intensity': [3],
      visible: [undefined],
    })
  })

  it('reads only the tracks a pick takes, leaving out a binding it takes none of', () => {
    const lanes = [{ id: 'lane', sections: [] }]
    const frame = frameAt(
      sequence({
        bindings: [
          {
            id: 'b',
            actorId: 'box',
            name: 'Box',
            tracks: [
              { id: 't', ...LIGHT_INTENSITY, channels: [{ keys: [newKey(0, 2, 'linear')] }] },
              { id: 'v', property: 'visible', channels: [{ keys: [newKey(0, 1, 'constant')] }] },
            ],
            animation: { id: 'anim', lanes },
          },
          {
            id: 'o',
            actorId: 'other',
            name: 'Other',
            tracks: [{ id: 'w', property: 'visible', channels: [{ keys: [] }] }],
          },
        ],
      }),
      0,
      (actorId, track) => actorId === 'box' && track.property === 'visible',
    )
    expect(frame.bindings).toEqual([{ actorId: 'box', values: { visible: [1] } }])
  })

  it('puts on air the cut covering the instant, the later start winning an overlap', () => {
    const cuts = [
      { id: 'a', cameraId: 'one', start: 0, duration: 2 * SECOND },
      { id: 'b', cameraId: 'two', start: SECOND, duration: 2 * SECOND },
    ]
    expect(cutAt(cuts, SECOND / 2)?.id).toBe('a')
    expect(cutAt(cuts, 1.5 * SECOND)?.id).toBe('b')
    expect(cutAt(cuts, 3 * SECOND)).toBeNull()
  })
})
