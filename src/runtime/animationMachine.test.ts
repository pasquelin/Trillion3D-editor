import type { ClipSource } from '@shared/domain/sceneModel'
import { describe, expect, it } from 'vitest'
import { animationGraphOf, type AnimationLayer } from '@shared/domain/animationGraph'
import { animationGraphPreset } from '@shared/domain/animationPresets'
import {
  advanceAnimator,
  blendShares,
  freshAnimator,
  posedClipsOf,
  type AnimatorState,
  type ParameterReading,
} from './animationMachine'
import type { ClipLengths } from './animation/clipPlayer'

const graph = animationGraphOf(structuredClone(animationGraphPreset('character')))
const [layer] = graph.layers
if (!layer) throw new Error('the character graph holds one layer')
const lengths = {
  'bundled:Idle': 8.37,
  'bundled:Walk': 1.07,
  'bundled:StrafeLeft': 1.07,
  'bundled:StrafeRight': 1.07,
  'bundled:Jump': 1.03,
}
const standing = { speed: 0, strafe: 0, grounded: true, jumped: false }

const step = (
  on: AnimationLayer,
  held: AnimatorState,
  reading: ParameterReading,
  dt: number,
  known: ClipLengths = lengths,
  asked?: { forced?: string; letGo?: boolean },
) => advanceAnimator(on, held, reading, known, dt, asked)

describe('the character graph', () => {
  it('fades from idle into walk once the body moves', () => {
    let held = step(layer, freshAnimator(layer), { ...standing, speed: 1.4 }, 1 / 60).next
    expect(held.state).toBe('walk')
    held = step(layer, held, { ...standing, speed: 1.4 }, 0.075).next
    const posed = posedClipsOf(layer, held, lengths)
    expect(posed.map(one => one.key)).toEqual(['bundled:Idle', 'bundled:Walk'])
    expect(posed[1]?.weight).toBeCloseTo(0.5, 5)
  })

  it('plays walk at the pace over 1.4 m/s', () => {
    let held = step(layer, freshAnimator(layer), { ...standing, speed: 2.8 }, 0).next
    held = step(layer, held, { ...standing, speed: 2.8 }, 0.1).next
    expect(held.time).toBeCloseTo(0.2, 5)
  })

  it('jumps over anything, and the jump holds until the ground is back', () => {
    let held = step(layer, freshAnimator(layer), { ...standing, jumped: true }, 0).next
    expect(held.state).toBe('jump')
    held = step(layer, held, { speed: 3, strafe: 0, grounded: false }, 0.2).next
    expect(held.state).toBe('jump')
    held = step(layer, held, standing, 0.2).next
    expect(held.state).toBe('idle')
  })

  it('steps aside past half a metre a second sideways', () => {
    const held = step(layer, freshAnimator(layer), { ...standing, speed: 1, strafe: -1 }, 0).next
    expect(held.state).toBe('stepLeft')
  })

  it('holds a state a script forces until it is let go', () => {
    let held = step(layer, freshAnimator(layer), standing, 0, lengths, { forced: 'jump' }).next
    expect(held).toMatchObject({ state: 'jump', forced: true })
    held = step(layer, held, { ...standing, speed: 2 }, 0.1).next
    expect(held.state).toBe('jump')
    held = step(layer, held, { ...standing, speed: 2 }, 0.1, lengths, { letGo: true }).next
    expect(held.state).toBe('walk')
  })
})

const marked = animationGraphOf({
  version: 1,
  id: 'steps',
  parameters: [],
  layers: [
    {
      id: 'base',
      initial: 'walk',
      states: [
        {
          id: 'walk',
          source: { kind: 'embedded', name: 'Walk' },
          events: [
            { id: 'left', at: 0.25, name: 'Footstep' },
            { id: 'right', at: 0.75, name: 'Footstep' },
          ],
        },
        { id: 'wave', source: { kind: 'embedded', name: 'Wave' }, loop: false },
      ],
      transitions: [],
    },
  ],
}).layers[0]

describe('markers', () => {
  if (!marked) throw new Error('the marked graph holds one layer')
  const known = { Walk: 1, Wave: 2 }

  it('puts each marker on the bus once a lap, and again the next lap', () => {
    const names: string[] = []
    let held = freshAnimator(marked)
    for (let frame = 0; frame < 20; frame++) {
      const moved = step(marked, held, {}, 0.1, known)
      names.push(...moved.happened.map(one => (one.kind === 'marker' ? one.name : one.kind)))
      held = moved.next
    }
    expect(names).toEqual(['Footstep', 'Footstep', 'Footstep', 'Footstep'])
  })

  it('tells when a clip that does not loop has played out', () => {
    let held = step(marked, freshAnimator(marked), {}, 0, known, { forced: 'wave' }).next
    const moved = step(marked, held, {}, 2.5, known)
    held = moved.next
    expect(moved.happened).toContainEqual({ kind: 'finished', state: 'wave' })
  })
})

const blended = animationGraphOf({
  version: 1,
  id: 'locomotion',
  parameters: [],
  layers: [
    {
      id: 'base',
      initial: 'move',
      states: [
        {
          id: 'move',
          source: { kind: 'embedded', name: 'Walk' },
          blend: {
            param: 'speed',
            samples: [
              { at: 0, source: { kind: 'embedded', name: 'Idle' } },
              { at: 1.5, source: { kind: 'embedded', name: 'Walk' } },
              { at: 4.5, source: { kind: 'embedded', name: 'Run' } },
            ],
          },
        },
      ],
      transitions: [],
    },
  ],
}).layers[0]

describe('a 1D blend', () => {
  if (!blended) throw new Error('the blended graph holds one layer')
  const move = blended.states[0]?.blend
  if (!move) throw new Error('the move state blends')
  const known = { Idle: 4, Walk: 1, Run: 0.6 }

  it('mixes the two clips around the parameter by how near it stands', () => {
    expect(blendShares(move, { speed: 3 }).map(one => one.share)).toEqual([0.5, 0.5])
    expect(blendShares(move, { speed: 9 })).toEqual([
      { source: { kind: 'embedded', name: 'Run' }, share: 1 },
    ])
  })

  it('keeps the clips in step: one fraction of a cycle for both', () => {
    let held = freshAnimator(blended)
    held = step(blended, held, { speed: 3 }, 0.2, known).next
    const posed = posedClipsOf(blended, held, known, { speed: 3 })
    expect(posed.map(one => one.key)).toEqual(['Walk', 'Run'])
    // Half a walk (1 s) and half a run (0.6 s): a cycle of 0.8 s, a quarter of it played.
    expect(posed.map(one => one.time / (known[one.key === 'Walk' ? 'Walk' : 'Run'] ?? 1))).toEqual([
      0.25, 0.25,
    ])
    expect(posed.map(one => one.weight)).toEqual([0.5, 0.5])
  })

  it('refuses samples that do not rise along a number parameter', () => {
    expect(() =>
      animationGraphOf({
        version: 1,
        id: 'bad',
        parameters: [],
        layers: [
          {
            id: 'base',
            initial: 'move',
            states: [
              {
                id: 'move',
                source: { kind: 'embedded', name: 'Walk' },
                blend: {
                  param: 'grounded',
                  samples: [
                    { at: 2, source: { kind: 'embedded', name: 'Walk' } },
                    { at: 1, source: { kind: 'embedded', name: 'Idle' } },
                  ],
                },
              },
            ],
            transitions: [],
          },
        ],
      }),
    ).toThrow(/number parameter[\s\S]*rise/)
  })
})

describe('a 2D blend', () => {
  const clip = (name: string): ClipSource => ({ kind: 'embedded', name })
  const graph = (samples: { at: number; atY: number; name: string }[]) =>
    animationGraphOf({
      version: 1,
      id: 'strafe',
      parameters: [],
      layers: [
        {
          id: 'base',
          initial: 'move',
          states: [
            {
              id: 'move',
              source: clip('Walk'),
              blend: {
                param: 'strafe',
                paramY: 'forward',
                samples: samples.map(({ name, ...at }) => ({ ...at, source: clip(name) })),
              },
            },
          ],
          transitions: [],
        },
      ],
    })
  const four = [
    { at: 0, atY: 0, name: 'Idle' },
    { at: 0, atY: 2, name: 'Walk' },
    { at: -2, atY: 0, name: 'StrafeLeft' },
    { at: 2, atY: 0, name: 'StrafeRight' },
  ]

  it('plays a clip alone on its own point, and shares between them, summing to one', () => {
    const move = graph(four).layers[0]?.states[0]?.blend
    if (!move) throw new Error('the move state blends')
    expect(blendShares(move, { strafe: 0, forward: 2 })).toEqual([
      { source: clip('Walk'), share: 1 },
    ])
    const between = blendShares(move, { strafe: 1, forward: 1 })
    expect(between.map(one => one.source.name).sort()).toEqual(['Idle', 'StrafeRight', 'Walk'])
    expect(between.reduce((sum, one) => sum + one.share, 0)).toBeCloseTo(1)
  })

  it('refuses fewer than three clips, or two on one point', () => {
    expect(() => graph(four.slice(0, 2))).toThrow(/at least three/)
    expect(() => graph([...four.slice(0, 3), { at: 0, atY: 0, name: 'Run' }])).toThrow(
      /share one point/,
    )
  })
})
