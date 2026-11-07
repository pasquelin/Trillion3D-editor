import { describe, expect, it } from 'vitest'
import {
  animationGraphOf,
  BUILT_IN_PARAMETERS,
  type AnimationLayer,
} from '@shared/domain/animationGraph'
import { animationGraphPreset } from '@shared/domain/animationPresets'
import { advanceAnimator, freshAnimator, type ParameterReading } from '@/runtime/animationMachine'
import shippedText from '../../../public/animations/files.json?raw'
import {
  ANIMATION_FAMILIES,
  ANIMATION_GRAPH_TEMPLATES,
  animationGraphTemplate,
  type AnimationGraphTemplate,
} from './animationLibrary'

/** What `public/animations` serves: the only clips a `bundled` source can play. */
const SHIPPED: string[] = JSON.parse(shippedText)

/** The clips' real lengths in seconds, read from their files. */
const LENGTHS = {
  'bundled:Idle': 8.367,
  'bundled:IdleBreathing': 9.967,
  'bundled:IdleBriefcase': 13.967,
  'bundled:IdleHappy': 2.967,
  'bundled:IdleSad': 4.033,
  'bundled:IdleShift': 4.033,
  'bundled:Jump': 1.033,
  'bundled:RunningJump': 0.933,
  'bundled:StrafeLeft': 1.067,
  'bundled:StrafeRight': 1.067,
  'bundled:Walk': 1.067,
  'bundled:WalkStart': 2.967,
  'bundled:WalkStop': 3.033,
}

const layerOf = (template: AnimationGraphTemplate): AnimationLayer => {
  const layer = animationGraphTemplate(template).layers[0]
  if (!layer) throw new Error(`${template} has no layer`)
  return layer
}

/** The state a reading held for `seconds` leaves the machine in, from where `layer` opens. */
function play(
  layer: AnimationLayer,
  readings: readonly (readonly [ParameterReading, number])[],
): { state: string; events: string[] } {
  let held = freshAnimator(layer)
  const events: string[] = []
  for (const [reading, seconds] of readings)
    for (let t = 0; t < seconds; t += 1 / 60) {
      const step = advanceAnimator(layer, held, reading, LENGTHS, 1 / 60)
      held = step.next
      for (const one of step.happened) if (one.kind === 'marker') events.push(one.name)
    }
  return { state: held.state, events }
}

const STANDING = { speed: 0, forward: 0, strafe: 0, grounded: true, airborne: 0, jumped: false }
const WALKING = { ...STANDING, speed: 1.4, forward: 1.4 }
const SIDE_STEPPING = { ...STANDING, speed: 1.4, strafe: 1.4 }

describe('the animation graph library', () => {
  it('opens on the graph ADS ships, alone in the essentials', () => {
    expect(ANIMATION_FAMILIES[0]).toEqual({ id: 'essentials', templates: ['character'] })
    expect(animationGraphTemplate('character')).toEqual(animationGraphPreset('character'))
  })

  it('lists every template in exactly one family', () => {
    const listed = ANIMATION_FAMILIES.flatMap(family => family.templates)
    expect([...listed].sort()).toEqual([...ANIMATION_GRAPH_TEMPLATES].sort())
  })

  it.each(ANIMATION_GRAPH_TEMPLATES)('%s: the reader takes it, under its own id', template => {
    const graph = animationGraphTemplate(template)
    expect(graph.id).toBe(template)
    expect(animationGraphOf(structuredClone(graph))).toEqual(graph)
  })

  it.each(ANIMATION_GRAPH_TEMPLATES)('%s: plays only shipped clips', template => {
    for (const state of layerOf(template).states) {
      const sources = [state.source, ...(state.blend?.samples.map(one => one.source) ?? [])]
      for (const source of sources) {
        expect(source.kind).toBe('bundled')
        expect(SHIPPED).toContain(source.name)
      }
    }
  })

  it.each(ANIMATION_GRAPH_TEMPLATES)('%s: reads only what the game publishes', template => {
    expect(animationGraphTemplate(template).parameters).toEqual([])
    for (const way of layerOf(template).transitions)
      for (const condition of way.when) expect(BUILT_IN_PARAMETERS).toHaveProperty(condition.param)
  })

  it('shares nothing with the next one made', () => {
    expect(animationGraphTemplate('character')).not.toBe(animationGraphTemplate('character'))
    expect(animationGraphTemplate('character')).not.toBe(animationGraphPreset('character'))
  })
})

describe('what the graphs do', () => {
  it('keeps a body walking sideways in its walk when there is no side step', () => {
    expect(play(layerOf('idleWalk'), [[SIDE_STEPPING, 0.5]]).state).toBe('walk')
    expect(play(layerOf('idleWalkJump'), [[SIDE_STEPPING, 0.5]]).state).toBe('walk')
    expect(play(layerOf('idleWalkStrafe'), [[SIDE_STEPPING, 0.5]]).state).toBe('stepRight')
  })

  it('moves through the start, the walk and the stop, each at its own moment', () => {
    const layer = layerOf('walkStartStop')
    expect(play(layer, [[WALKING, 1]]).state).toBe('start')
    expect(play(layer, [[WALKING, 2.5]]).state).toBe('walk')
    expect(
      play(layer, [
        [WALKING, 2.5],
        [STANDING, 1],
      ]).state,
    ).toBe('stop')
    expect(
      play(layer, [
        [WALKING, 2.5],
        [STANDING, 3],
      ]).state,
    ).toBe('idle')
  })

  it('lets a player who stops or sets off again cut the start and the stop short', () => {
    const layer = layerOf('walkStartStop')
    expect(
      play(layer, [
        [WALKING, 0.5],
        [STANDING, 0.1],
      ]).state,
    ).toBe('idle')
    expect(
      play(layer, [
        [WALKING, 2.5],
        [STANDING, 0.5],
        [WALKING, 0.1],
      ]).state,
    ).toBe('walk')
  })

  it('takes the running jump past a brisk walk, the plain one below it', () => {
    const leap = (speed: number) =>
      play(layerOf('runningJump'), [
        [{ ...WALKING, speed }, 0.5],
        [{ ...WALKING, speed, grounded: false, jumped: true }, 1 / 60],
      ]).state
    expect(leap(4)).toBe('runningJump')
    expect(leap(1.4)).toBe('jump')
  })

  it('falls off a ledge only past a kerb’s drop, and lands', () => {
    const layer = layerOf('ledgeFall')
    const off = { ...WALKING, grounded: false }
    expect(
      play(layer, [
        [WALKING, 0.5],
        [{ ...off, airborne: 0.1 }, 0.1],
      ]).state,
    ).toBe('walk')
    expect(
      play(layer, [
        [WALKING, 0.5],
        [{ ...off, airborne: 0.4 }, 0.1],
      ]).state,
    ).toBe('jump')
    expect(
      play(layer, [
        [WALKING, 0.5],
        [{ ...off, airborne: 0.4 }, 0.1],
        [WALKING, 0.5],
      ]).state,
    ).toBe('walk')
  })

  it('says footstep twice a lap, and not while standing', () => {
    expect(play(layerOf('footsteps'), [[WALKING, 1.067 * 2 + 0.2]]).events.length).toBeGreaterThan(
      3,
    )
    expect(play(layerOf('footsteps'), [[STANDING, 2]]).events).toEqual([])
    expect(play(layerOf('character'), [[WALKING, 2]]).events).toEqual([])
  })

  it('goes round its idles with no reading at all', () => {
    const layer = layerOf('idleVariety')
    expect(play(layer, [[{}, 9]]).state).toBe('shift')
    expect(play(layer, [[{}, 9 + 4]]).state).toBe('breathe')
    expect(play(layer, [[{}, 9 + 4 + 10]]).state).toBe('idle')
  })

  it('blends a walk toward its side steps along the sideways speed', () => {
    const blend = layerOf('strafeBlend').states.find(state => state.id === 'move')?.blend
    expect(blend?.param).toBe('strafe')
    expect(blend?.samples.map(one => one.source.name)).toEqual([
      'StrafeLeft',
      'Walk',
      'StrafeRight',
    ])
    const plane = layerOf('directionalBlend').states.find(state => state.id === 'move')?.blend
    expect(plane?.paramY).toBe('forward')
  })
})
