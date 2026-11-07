/**
 * A single-node animation instance: one clip playing on a
 * model, looping or not, at a rate, from a position — and a script's `crossfade`, which the
 * engine's mixer cannot do on its own (`docs/fr/ecarts-moteur.md`): the clip being left fades out
 * by weight while the new one fades in. Pure, so the rules are tested without an engine; the
 * mixer only shows the poses it is handed (`modelAnimator.ts`).
 */

import { CLIP_SPEED } from '@shared/domain/sceneModel'
import { clamp } from '@shared/numeric'

/** One clip showing this frame: which, where inside it in seconds, and how much it counts. */
export type ClipPose = { key: string; time: number; weight: number }

/** Each clip's length in seconds, by key; a key absent has not been read yet. */
export type ClipLengths = Readonly<Record<string, number>>

type PlayedClip = {
  key: string
  /** Seconds played since it started, at its rate (its start position included). */
  time: number
  /** 2 plays twice as fast; 0 holds the pose. */
  rate: number
  loop: boolean
  /** Not yet advanced: a notify at its very start still fires. */
  fresh: boolean
}

export type ClipPlayerState = {
  now: PlayedClip | null
  /** The clip being left, for as long as the fade lasts. */
  from: PlayedClip | null
  fade: number
  faded: number
  paused: boolean
}

/** A notify: an event at a time of one clip, put on the game's bus when crossed. */
export type ClipNotify = { clip: string; at: number; name: string }

export type ClipHappening =
  { kind: 'notify'; clip: string; name: string } | { kind: 'finished'; clip: string }

export const IDLE_PLAYER: ClipPlayerState = {
  now: null,
  from: null,
  fade: 0,
  faded: 0,
  paused: false,
}

export type PlayOptions = { loop?: boolean; rate?: number; start?: number; fade?: number }

const clampRate = (rate: number) => (Number.isFinite(rate) ? clamp(rate, 0, CLIP_SPEED.max) : 1)

/** Plays `key` from `start`; with `fade`, the clip playing until now fades out over it. */
export function playClip(
  state: ClipPlayerState,
  key: string,
  options: PlayOptions = {},
): ClipPlayerState {
  const fade = Math.max(0, options.fade ?? 0)
  const now: PlayedClip = {
    key,
    time: Math.max(0, options.start ?? 0),
    rate: clampRate(options.rate ?? 1),
    loop: options.loop ?? true,
    fresh: true,
  }
  const from = fade > 0 && state.now ? { ...state.now, fresh: false } : null
  return { now, from, fade: from ? fade : 0, faded: 0, paused: false }
}

/** Stops; with `fade`, the clip eases out to the rest pose rather than snapping to it. */
export function stopClip(state: ClipPlayerState, fade = 0): ClipPlayerState {
  const from = fade > 0 && state.now ? { ...state.now, fresh: false } : null
  return { now: null, from, fade: from ? fade : 0, faded: 0, paused: false }
}

const lapsOf = (time: number, at: number, length: number) => Math.floor((time - at) / length)

/** Whether going from `before` to `after` seconds passed `at` (every lap of a loop). */
function passed(clip: PlayedClip, before: number, after: number, at: number, length: number) {
  if (clip.loop) {
    if (clip.fresh && before % length === at) return true
    return lapsOf(after, at, length) > lapsOf(before, at, length)
  }
  if (at > length) return false
  return (clip.fresh && before === at) || (before < at && after >= at)
}

/** `dt` seconds of play: the clocks run, the notifies crossed and a one-shot's end are told. */
export function advancePlayer(
  state: ClipPlayerState,
  dt: number,
  lengths: ClipLengths,
  notifies: readonly ClipNotify[] = [],
): { next: ClipPlayerState; happened: ClipHappening[] } {
  if (state.paused || dt <= 0) return { next: state, happened: [] }
  const happened: ClipHappening[] = []
  let now = state.now
  if (now) {
    const length = lengths[now.key]
    const time = now.time + dt * now.rate
    if (length !== undefined && length > 0) {
      for (const notify of notifies)
        if (notify.clip === now.key && passed(now, now.time, time, notify.at, length))
          happened.push({ kind: 'notify', clip: now.key, name: notify.name })
      if (!now.loop && now.time < length && time >= length)
        happened.push({ kind: 'finished', clip: now.key })
    }
    now = { ...now, time, fresh: false }
  }
  const faded = state.faded + dt
  const from =
    state.from && faded < state.fade
      ? { ...state.from, time: state.from.time + dt * state.from.rate }
      : null
  return { next: { ...state, now, from, faded, fade: from ? state.fade : 0 }, happened }
}

/** Where inside a clip `time` seconds of play stand: wrapped round a loop, held at a one-shot's end. */
export function wrapClipTime(time: number, length: number, loop: boolean): number {
  if (length <= 0) return 0
  return loop ? time % length : Math.min(time, length)
}

/** Where inside its clip a played clip stands. */
export const clipTime = (clip: PlayedClip, length: number): number =>
  wrapClipTime(clip.time, length, clip.loop)

/** What the mixer shows: the clip being left at `1 − fade`, the one playing at the rest. */
export function posesOf(state: ClipPlayerState, lengths: ClipLengths): ClipPose[] {
  const into = state.from && state.fade > 0 ? Math.min(1, state.faded / state.fade) : 1
  const poses: ClipPose[] = []
  const add = (clip: PlayedClip | null, weight: number) => {
    const length = clip ? lengths[clip.key] : undefined
    if (!clip || length === undefined || length <= 0 || weight <= 0) return
    poses.push({ key: clip.key, time: clipTime(clip, length), weight })
  }
  add(state.from, 1 - into)
  // The whole weight when nothing is being left: a lone clip never shows at a fraction.
  add(state.now, state.from ? into : 1)
  return poses
}
