import { lerp } from '@shared/numeric'
import type { Vec3 } from '@/model/level'
import {
  aimedPath,
  aimedPose,
  around,
  camerawards,
  easeOut,
  film,
  glide,
  lightShare,
  noise,
  orbit,
  sceneFocus,
  steady,
  subjectOf,
  takes,
  wave,
  type Recipes,
  type Shot,
  type Take,
} from './moves'
import { lookAt, mix, plus, rightOf, type Pose, UP } from './pose'

/** The moments a game tells its story with: an opening, a reveal, a win, a defeat, an ending. */

/** Above and behind where the camera stands, a place to come in from. */
const farAbove = (shot: Shot, focus: Vec3, back: number, up: number): Vec3 =>
  plus(plus(shot.start.position, camerawards(shot, focus), shot.reach * back), UP, shot.reach * up)

const establishingShot = (shot: Shot) => {
  const focus = sceneFocus(shot)
  const high = farAbove(shot, focus, 1.2, 1)
  const nearer = mix(high, shot.start.position, 0.25)
  aimedPath(shot, share => mix(high, nearer, share), focus, { ease: steady })
}

/** Ends exactly where the camera stands, as the scene's author framed it: the game takes over from there. */
const comesIn =
  (back: number, up: number) =>
  (shot: Shot): void => {
    const focus = sceneFocus(shot)
    const far = farAbove(shot, focus, back, up)
    glide(shot, aimedPose(far, focus), shot.start, { steps: 16 })
  }

/** Dark and far from the ground, then the light bursts, the camera close and shaken. */
const bossReveal = (shot: Shot) => {
  const { draft, camera } = shot
  const { focus, radius } = subjectOf(shot)
  const lamp = draft.light()
  const low = (metres: number): Vec3 => {
    const [x, , z] = plus(focus, camerawards(shot, focus), metres)
    return [x, focus[1] - radius * 0.7 + 0.1, z]
  }
  const head = plus(focus, UP, radius * 0.6)
  const reveal = 5
  draft.pose(camera, 0, aimedPose(low(radius * 5 + 4), head))
  draft.pose(camera, reveal - 0.04, aimedPose(low(radius * 4 + 3), head), 'constant')
  draft.cut(camera, reveal)
  draft.event(reveal, 'BossRevealed')
  const next = noise(61)
  draft.sweep(reveal, draft.end, 30, (share, at) => {
    const strength = Math.max(0, 1 - share * 3) * 0.12
    const place = low(lerp(radius * 2.5 + 1.5, radius * 2.2 + 1.2, share))
    const position = plus(place, [next(), next(), next()], strength)
    draft.pose(camera, at, aimedPose(position, head))
  })
  lightShare(draft, lamp, 0, 0.15)
  lightShare(draft, lamp, reveal - 0.04, 0.15, 'constant')
  lightShare(draft, lamp, reveal, 5)
  lightShare(draft, lamp, reveal + 1.5, 1)
}

/** From the feet up, then the side, then the whole figure: three cuts around the subject. */
const characterReveal = (shot: Shot) => {
  const { focus, radius } = subjectOf(shot)
  const feet = plus(focus, UP, -radius * 0.8)
  const head = plus(focus, UP, radius * 0.6)
  const close = radius + 1.2
  takes(shot, [
    {
      seconds: 3,
      from: aimedPose(around(shot, feet, 20, close, 0.1), feet),
      to: aimedPose(around(shot, focus, 20, close, -radius * 0.2), focus),
    },
    {
      seconds: 3,
      from: aimedPose(around(shot, head, -70, close, 0.1), head),
      to: aimedPose(around(shot, head, -40, close, 0.1), head),
    },
    {
      seconds: 4,
      from: aimedPose(around(shot, focus, 0, radius * 2 + 1.5, 0.1), head),
      to: aimedPose(around(shot, focus, 0, radius * 3 + 2.5, radius * 0.2), head),
      event: 'CharacterShown',
    },
  ])
}

/** Low and close, round the winner. */
const victoryOrbit = (shot: Shot) => {
  const { radius } = subjectOf(shot)
  orbit(shot, {
    degrees: 220,
    radius: radius * 3 + 2,
    height: -radius * 0.3,
    tighten: 0.8,
    ease: easeOut,
  })
  shot.draft.event(1, 'VictoryShown')
}

/** Straight up from the fallen, looking down, the world growing round them. */
const gameOverPullUp = (shot: Shot) => {
  const { draft, camera, reach } = shot
  const { focus, radius } = subjectOf(shot)
  const { yaw } = lookAt(shot.start.position, focus)
  const look = { yaw, pitch: -85, roll: 0 }
  draft.pose(camera, 0, { position: plus(focus, UP, radius * 2 + 2), look })
  draft.pose(camera, draft.end, {
    position: plus(focus, UP, Math.max(reach * 2, 12)),
    look: { ...look, roll: 12 },
  })
  draft.event(draft.end - 1.5, 'GameOver')
}

const creditsDrift = (shot: Shot) => {
  const { draft, camera, start, reach } = shot
  draft.place(camera, 0, start.position, 'linear')
  const across = plus(start.position, rightOf(start.look), reach * 1.5)
  draft.place(camera, draft.end, plus(across, UP, reach * 0.3), 'linear')
  draft.event(draft.end - 1, 'CreditsEnd')
}

/** Eight quick cuts round the subject, each with a beat for a sound or a title to land on. */
const trailerMontage = (shot: Shot) => {
  const { focus, radius } = subjectOf(shot)
  const beat = (bearing: number, away: number, up: number, drift: number): Take => {
    const metres = radius * away + 1.5
    return {
      seconds: 1,
      from: aimedPose(around(shot, focus, bearing, metres, up), focus),
      to: aimedPose(around(shot, focus, bearing + drift, metres * 0.9, up), focus),
      event: 'TrailerBeat',
    }
  }
  takes(shot, [
    beat(-30, 3, 0.2, 8),
    beat(60, 1.5, 1.2, -6),
    beat(150, 4, 3, 10),
    beat(-120, 1, -0.4, 12),
    beat(20, 2.5, 0.6, -10),
    beat(95, 1.2, 0.1, 14),
    beat(-60, 3.5, 2, -8),
    beat(180, 1.5, -0.3, 10),
    {
      seconds: 3,
      from: aimedPose(around(shot, focus, 0, radius * 4 + 3, 0.6), focus),
      to: aimedPose(around(shot, focus, 0, radius * 3 + 2.5, 0.4), focus),
      event: 'ShowTitle',
    },
  ])
}

/** The light comes up on a slow rise; the title's moment is an event, for a GUI to answer. */
const titleReveal = (shot: Shot) => {
  const { draft } = shot
  const focus = sceneFocus(shot)
  const lamp = draft.light()
  const low = plus(shot.start.position, UP, -shot.reach * 0.1)
  aimedPath(shot, share => mix(low, shot.start.position, share), focus, { ease: steady })
  lightShare(draft, lamp, 0, 0.1)
  lightShare(draft, lamp, 3, 1)
  draft.event(3.5, 'ShowTitle')
}

/** A flight to what the player must see, a pause on it, and the camera back as it was. */
const objectiveReveal = (shot: Shot) => {
  const { draft } = shot
  const { focus, radius } = subjectOf(shot)
  const view = aimedPose(around(shot, focus, 25, radius * 3 + 2, radius + 1), focus)
  glide(shot, shot.start, view, { from: 0, until: 3 })
  glide(shot, view, shot.start, { from: 6, until: 9.5 })
  draft.event(3.2, 'ObjectiveShown')
}

/** Calls on the scene's props in turn; with too few of them, on the subject from four sides. */
const sceneTour = (shot: Shot) => {
  const { draft } = shot
  const lead = subjectOf(shot)
  const props = draft.sceneProps().slice(0, 4)
  const views: Pose[] =
    props.length === 0
      ? [40, 130, 220, 310].map(bearing =>
          aimedPose(
            around(shot, lead.focus, bearing, lead.radius * 3 + 3, lead.radius + 1),
            lead.focus,
          ),
        )
      : [draft.subject(), ...props].map(actor => {
          const focus = draft.focusOf(actor)
          const radius = draft.radiusOf(actor)
          return aimedPose(around(shot, focus, 25, radius * 3 + 3, radius + 1), focus)
        })
  const leg = draft.end / views.length
  let from = shot.start
  views.forEach((view, index) => {
    const at = index * leg
    glide(shot, from, view, { from: at, until: at + leg * 0.7, steps: 10 })
    from = view
  })
}

const dreamFloat = (shot: Shot) => {
  const { draft, camera, start, reach } = shot
  const side = rightOf(start.look)
  draft.sweep(0, draft.end, 28, (share, at) => {
    const across = plus(start.position, side, reach * 0.06 * wave(share, 1.5))
    const position = plus(across, UP, reach * 0.04 * wave(share))
    const look = { ...start.look, roll: start.look.roll + 4 * wave(share, 0.75) }
    draft.pose(camera, at, { position, look })
  })
}

const endingPullAway = (shot: Shot) => {
  const focus = sceneFocus(shot)
  const far = farAbove(shot, focus, 1.5, 1.2)
  aimedPath(shot, share => mix(shot.start.position, far, share), focus, { ease: easeOut })
  shot.draft.event(shot.draft.end - 2, 'EndingShown')
}

/** The player's own eye falling: down, a lean to the ground, a small bounce. */
const playerDeath = ({ draft, camera, start }: Shot) => {
  const [x, y, z] = start.position
  const ground = Math.max(y - 1.5, 0.2)
  const fallen = { ...start.look, pitch: -10, roll: 75 }
  draft.pose(camera, 0, start)
  draft.pose(camera, 0.7, { position: [x, ground, z], look: fallen })
  draft.pose(camera, 0.85, { position: [x, ground + 0.12, z], look: fallen })
  draft.pose(camera, 1.1, { position: [x, ground, z], look: fallen })
  draft.event(0.7, 'PlayerDown')
}

export const STORY_BEATS = {
  establishingShot: film(9, establishingShot),
  sceneIntro: film(6, comesIn(1.5, 0.8), { template: 'intro', playOnStart: true }),
  openingCrane: film(9, comesIn(0, 1.6), { template: 'intro', playOnStart: true }),
  bossReveal: film(10, bossReveal),
  characterReveal: film(10, characterReveal),
  victoryOrbit: film(7, victoryOrbit),
  gameOverPullUp: film(7, gameOverPullUp),
  creditsDrift: film(45, creditsDrift),
  trailerMontage: film(11, trailerMontage),
  titleReveal: film(8, titleReveal),
  objectiveReveal: film(10, objectiveReveal),
  sceneTour: film(16, sceneTour),
  dreamFloat: film(14, dreamFloat),
  endingPullAway: film(10, endingPullAway),
  playerDeath: film(2, playerDeath),
} satisfies Recipes
