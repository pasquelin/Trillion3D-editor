import type { Transform } from './level'

/**
 * The axes held still, ported from the studio's `sceneState` (`AxisLock`, `axisIsLocked`,
 * `withAxisLock`, `withoutLockedAxes`). A padlock is a way of editing, not an edit: the list is
 * session state beside the selection, carried by no file and taken back by no undo.
 */

export type Axis = 'x' | 'y' | 'z'
export type Channel = keyof Transform

/** One axis of one channel of one actor, held still. */
export type AxisLock = { actorId: string; channel: Channel; axis: Axis }

export const AXES: readonly Axis[] = ['x', 'y', 'z']
const INDEX: Record<Axis, 0 | 1 | 2> = { x: 0, y: 1, z: 2 }
export const CHANNELS: readonly Channel[] = ['position', 'rotation', 'scale']

function axisIsLocked(
  locks: readonly AxisLock[],
  actorId: string,
  channel: Channel,
  axis: Axis,
): boolean {
  return locks.some(
    lock => lock.actorId === actorId && lock.channel === channel && lock.axis === axis,
  )
}

/** The axes of one channel of one actor that are held. */
export function heldAxesOf(locks: readonly AxisLock[], actorId: string, channel: Channel): Axis[] {
  return AXES.filter(axis => axisIsLocked(locks, actorId, channel, axis))
}

/** The same list with one lock taken out or put in. */
export function withAxisLock(
  locks: readonly AxisLock[],
  lock: AxisLock,
  held: boolean,
): AxisLock[] {
  const without = locks.filter(
    one => one.actorId !== lock.actorId || one.channel !== lock.channel || one.axis !== lock.axis,
  )
  return held ? [...without, lock] : without
}

/**
 * `next` with every held axis put back to where `from` had it: the whole reason a padlock holds
 * everywhere, since the panel, the handles and an agent all write a transform through here.
 */
export function withoutLockedAxes(
  locks: readonly AxisLock[],
  actorId: string,
  from: Transform,
  next: Transform,
): Transform {
  if (!locks.some(lock => lock.actorId === actorId)) return next
  const held = { ...next }
  for (const channel of CHANNELS) {
    const axes = heldAxesOf(locks, actorId, channel)
    if (axes.length === 0) continue
    const vector: Transform[Channel] = [...next[channel]]
    for (const axis of axes) vector[INDEX[axis]] = from[channel][INDEX[axis]]
    held[channel] = vector
  }
  return held
}

/** Lock movement, read off the padlocks: every axis of every actor held. */
export function movementLocked(ids: readonly string[], locks: readonly AxisLock[]): boolean {
  return (
    ids.length > 0 &&
    ids.every(id =>
      CHANNELS.every(channel => AXES.every(axis => axisIsLocked(locks, id, channel, axis))),
    )
  )
}
