import { blend } from '@shared/domain/color'
import type { Actor } from '@/model/level'
import { LIGHT_COLOR, MATERIAL_COLOR } from '@/model/sequence'
import { ownChannels, type Draft } from './draft'
import {
  aimedPose,
  around,
  cue,
  film,
  lightShare,
  orbit,
  steady,
  subjectOf,
  takes,
  wave,
  type Recipes,
  type Shot,
} from './moves'
import { moved } from './objectMoves'

/** What keeps running while a game is played: rounds on a path, timers, things that come and go. */

const PATROL_WALK = 8
/** Seconds to turn round: a sentry that spins on the spot looks like a bug. */
const PATROL_TURN = 0.6

/**
 * Walks along its own Z, turning at each end. The yaw never goes back: each turn adds to it, so the
 * last key is the first plus a whole round, which a loop does not see.
 */
function patrol(draft: Draft, actor: Actor, legs: number, side: number) {
  const { px, pz, ry } = ownChannels(actor)
  let [x, z, heading] = [px, pz, ry]
  const leg = draft.end / legs
  const turning = 360 / legs
  for (let index = 0; index < legs; index++) {
    const from = index * leg
    const angle = (heading * Math.PI) / 180
    const [nextX, nextZ] = [x + Math.sin(angle) * side, z + Math.cos(angle) * side]
    draft.transform(actor, from, { px: x, pz: z, ry: heading }, 'linear')
    draft.transform(
      actor,
      from + leg - PATROL_TURN,
      { px: nextX, pz: nextZ, ry: heading },
      'linear',
    )
    heading += turning
    x = nextX
    z = nextZ
  }
  draft.transform(actor, draft.end, { px, pz, ry: heading }, 'linear')
}

/** Slowly round the subject, for as long as the title screen stays up. */
const menuOrbit = (shot: Shot) =>
  orbit(shot, { degrees: 360, ease: steady, interpolation: 'linear' })

/** Four views of the subject in turn, for a title screen no one has touched yet. */
const attractMode = (shot: Shot) => {
  const { focus, radius } = subjectOf(shot)
  const view = (bearing: number, away: number, up: number) => {
    const metres = radius * away + 2
    return {
      seconds: 5,
      from: aimedPose(around(shot, focus, bearing, metres, up), focus),
      to: aimedPose(around(shot, focus, bearing + 15, metres * 0.85, up), focus),
    }
  }
  takes(shot, [view(-30, 4, 1), view(70, 2, 0.2), view(160, 5, 3), view(-110, 2.5, -0.2)])
}

/** A slight, slow wander of a camera nobody is steering. */
const idleDrift = ({ draft, camera }: Shot) => {
  const own = ownChannels(camera)
  draft.sweep(0, draft.end, 24, (share, at) => {
    draft.transform(camera, at, {
      px: own.px + 0.12 * wave(share),
      py: own.py + 0.05 * wave(share, 2),
      ry: own.ry + 0.8 * wave(share),
      rx: own.rx + 0.3 * wave(share, 2),
    })
  })
}

/** The sun all the way round, at the level and colour its height in the sky gives it. */
const dayNightCycle = (draft: Draft) => {
  const sun = draft.light(['directional'])
  const { rx } = ownChannels(sun)
  draft.transform(sun, 0, { rx }, 'linear')
  draft.transform(sun, draft.end, { rx: rx - 360 }, 'linear')
  draft.sweep(0, draft.end, 24, (share, at) => {
    const angle = ((rx - 360 * share) * Math.PI) / 180
    // Its beam goes down while the angle's sine is negative: above the horizon, then.
    const height = Math.max(0, -Math.sin(angle))
    lightShare(draft, sun, at, Math.max(0.02, height ** 0.5))
    draft.colour(sun, LIGHT_COLOR, at, blend(sun.color, '#ff7a3c', Math.min(1, height * 2.5)))
  })
}

/** A warning, then danger, then calm, at a pace a player learns. */
const hazardCycle = (draft: Draft) => {
  const actor = draft.mesh({
    name: 'Hazard',
    shape: 'box',
    size: { width: 2, height: 0.2, depth: 2 },
  })
  const own = actor.material.color
  const steps: [number, string][] = [
    [0, own],
    [1.6, '#ffb02d'],
    [2, '#ff2a1a'],
    [3.6, '#ff2a1a'],
    [4, own],
  ]
  for (const [at, colour] of steps) draft.colour(actor, MATERIAL_COLOR, at, colour)
  draft.event(2, 'HazardOn')
  draft.event(3.6, 'HazardOff')
}

const beaconPulse = (draft: Draft) => {
  const actor = draft.mesh({ name: 'Beacon', shape: 'cylinder' })
  const lamp = draft.light()
  const own = actor.material.color
  draft.colour(actor, MATERIAL_COLOR, 0, own)
  draft.colour(actor, MATERIAL_COLOR, 1, blend('#ffffff', own, 0.8))
  draft.colour(actor, MATERIAL_COLOR, 2, own)
  lightShare(draft, lamp, 0, 0.3)
  lightShare(draft, lamp, 1, 1.5)
  lightShare(draft, lamp, 2, 0.3)
}

/** The timer of a wave game: a warning five seconds ahead, the wave's number in its payload. */
const waveTimer = (draft: Draft) => {
  for (let wave = 1; wave <= 4; wave++) {
    const at = (wave - 1) * 30
    if (at > 0) draft.event(at - 5, 'WaveWarning', { wave })
    draft.event(at, 'WaveStart', { wave })
  }
  draft.event(draft.end - 0.04, 'WavesDone')
}

/** Three, two, one, go: a lamp stepping from red to green, and a beat for each count. */
const raceCountdown = (draft: Draft) => {
  const lamp = draft.light()
  const counts: [number, number, string][] = [
    [0, 3, '#ff2a1a'],
    [1, 2, '#ff2a1a'],
    [2, 1, '#ffb02d'],
  ]
  for (const [at, value, colour] of counts) {
    draft.event(at, 'Countdown', { value })
    draft.colour(lamp, LIGHT_COLOR, at, colour, 'constant')
    lightShare(draft, lamp, at, 1.5)
    lightShare(draft, lamp, at + 0.6, 0.3)
  }
  draft.event(3, 'RaceStart')
  draft.colour(lamp, LIGHT_COLOR, 3, '#2dff6a', 'constant')
  lightShare(draft, lamp, 3, 2)
  lightShare(draft, lamp, 4, 1)
}

/** 120 beats a minute over eight bars: 50 frames a second, so that every beat falls on a frame. */
const rhythmBeat = (draft: Draft) => {
  const beats = 32
  for (let beat = 0; beat < beats; beat++)
    draft.event(beat * 0.5, 'Beat', { beat: beat % 4, bar: Math.floor(beat / 4) })
}

export const GAMEPLAY_LOOPS = {
  patrolLine: moved(
    (PATROL_WALK + PATROL_TURN) * 2,
    { name: 'Sentry', shape: 'capsule' },
    ({ draft, actor }) => patrol(draft, actor, 2, PATROL_WALK * 1.2),
    { loop: true },
  ),
  patrolSquare: moved(
    (PATROL_WALK + PATROL_TURN) * 4,
    { name: 'Sentry', shape: 'capsule' },
    ({ draft, actor }) => patrol(draft, actor, 4, PATROL_WALK * 1.2),
    { loop: true },
  ),
  menuBackground: film(40, menuOrbit, { template: 'gameplay', loop: true, playOnStart: true }),
  attractMode: film(20, attractMode, { template: 'gameplay', loop: true, playOnStart: true }),
  idleCameraDrift: film(12, idleDrift, { template: 'gameplay', loop: true }),
  dayNightCycle: cue(120, dayNightCycle, { loop: true }),
  hazardCycle: cue(4, hazardCycle, { loop: true }),
  timedGate: moved(
    8,
    { name: 'Gate', shape: 'box', size: { width: 3, height: 3, depth: 0.25 } },
    ({ draft, actor, half }) => {
      const { py } = ownChannels(actor)
      const high = py + half[1] * 2 * 0.95
      const steps: [number, number][] = [
        [0, py],
        [1, py],
        [2, high],
        [5, high],
        [6, py],
        [8, py],
      ]
      for (const [at, height] of steps) draft.transform(actor, at, { py: height })
      draft.event(1, 'GateOpening')
      draft.event(5, 'GateClosing')
    },
    { loop: true },
  ),
  beaconPulse: cue(2, beaconPulse, { loop: true }),
  raceCountdown: cue(4, raceCountdown, { playOnStart: true }),
  waveTimer: cue(120, waveTimer),
  rhythmBeat: cue(16, rhythmBeat, { loop: true, fps: 50 }),
} satisfies Recipes
