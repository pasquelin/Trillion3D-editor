import type { Stick } from './aerodynamics'

/**
 * What a script asks of a body this frame, which the built-in controller then carries out — AI
 * Desktop Studio's `intents.ts` (MIT). `walk`, `drive` and `fly` REPLACE what the control map
 * says, for that frame and that body alone: a script silent on a frame hands the controls back, and
 * `walk(0, 0)` is how one says « stand still ». A jump ADDS to the button: a press cannot be
 * un-pressed. What no controller reads is dropped, and `report` names it once.
 */

type Steering = { throttle: number; steer: number; handBrake: boolean }

export type Intents = {
  walk(actorId: string, x: number, z: number): void
  jump(actorId: string): void
  drive(actorId: string, throttle: number, steer: number, handBrake: boolean): void
  fly(actorId: string, pitch: number, roll: number, yaw: number, throttle: number): void
  /** In the shape a stick speaks: ahead is negative on y. */
  walkOf(actorId: string): { x: number; y: number } | null
  jumped(actorId: string): boolean
  driveOf(actorId: string): Steering | null
  flyOf(actorId: string): Stick | null
  /** Before the scripts of a frame: what nobody asked for again is nobody's now. */
  release(): void
}

type Kind = 'walk' | 'jump' | 'drive' | 'fly'

const finite = (value: number) => (Number.isFinite(value) ? value : 0)

export function createIntents(
  report?: (text: string) => void,
  nameOf: (actorId: string) => string = actorId => actorId,
): Intents {
  const walking = new Map<string, { x: number; y: number }>()
  const jumping = new Set<string>()
  const driving = new Map<string, Steering>()
  const flying = new Map<string, Stick>()
  const read: Record<Kind, Set<string>> = {
    walk: new Set(),
    jump: new Set(),
    drive: new Set(),
    fly: new Set(),
  }
  const said = new Set<string>()
  const dropped = (kind: Kind, actorId: string) => {
    if (!report || read[kind].has(actorId) || said.has(`${kind}:${actorId}`)) return
    said.add(`${kind}:${actorId}`)
    report(
      `${nameOf(actorId)}.${kind}(): no controller plays this actor (it is not the player's body ` +
        `or the scene's avatar for this mode), so the ask is dropped`,
    )
  }
  const taken = <T>(kind: Kind, actorId: string, held: T | undefined): T | null => {
    read[kind].add(actorId)
    return held ?? null
  }

  return {
    walk: (actorId, x, z) => void walking.set(actorId, { x: finite(x), y: finite(z) }),
    jump: actorId => void jumping.add(actorId),
    drive: (actorId, throttle, steer, handBrake) =>
      void driving.set(actorId, { throttle: finite(throttle), steer: finite(steer), handBrake }),
    fly: (actorId, pitch, roll, yaw, throttle) =>
      void flying.set(actorId, {
        pitch: finite(pitch),
        roll: finite(roll),
        yaw: finite(yaw),
        throttle: finite(throttle),
      }),
    walkOf: actorId => taken('walk', actorId, walking.get(actorId)),
    jumped(actorId) {
      read.jump.add(actorId)
      return jumping.has(actorId)
    },
    driveOf: actorId => taken('drive', actorId, driving.get(actorId)),
    flyOf: actorId => taken('fly', actorId, flying.get(actorId)),
    release() {
      for (const actorId of walking.keys()) dropped('walk', actorId)
      for (const actorId of jumping) dropped('jump', actorId)
      for (const actorId of driving.keys()) dropped('drive', actorId)
      for (const actorId of flying.keys()) dropped('fly', actorId)
      walking.clear()
      jumping.clear()
      driving.clear()
      flying.clear()
      for (const one of Object.values(read)) one.clear()
    },
  }
}
