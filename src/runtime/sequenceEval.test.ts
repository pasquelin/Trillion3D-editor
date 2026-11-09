import { describe, expect, it } from 'vitest'
import { SECOND } from '@shared/domain/time'
import { emptySequence, type Sequence } from '@/model/sequence'
import { newKey } from './sequenceCurve'
import { channelsOfPacked } from '@shared/domain/color'
import { cutAt, eventsBetween, frameAt, packedOfChannels } from './sequenceEval'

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
                property: 'lightIntensity',
                channels: [{ keys: [newKey(0, 2, 'linear'), newKey(SECOND, 4, 'linear')] }],
              },
              { id: 'v', property: 'visible', channels: [{ keys: [] }] },
            ],
          },
        ],
      }),
      SECOND / 2,
    )
    expect(frame.bindings[0]?.values).toEqual({ lightIntensity: [3], visible: [undefined] })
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

  it('passes each event once, from just after where the head was to where it is', () => {
    const events = [
      { id: 'a', at: SECOND, name: 'Open' },
      { id: 'b', at: 2 * SECOND, name: 'Close' },
    ]
    expect(eventsBetween(events, 0, SECOND).map(event => event.name)).toEqual(['Open'])
    expect(eventsBetween(events, SECOND, 2 * SECOND).map(event => event.name)).toEqual(['Close'])
  })

  it('reads a colour as three channels and back, a missing channel keeping the fallback', () => {
    expect(channelsOfPacked(0xff8000)).toEqual([1, 128 / 255, 0])
    expect(packedOfChannels([1, undefined, 0], '#00ff00')).toBe(0xffff00)
  })
})
