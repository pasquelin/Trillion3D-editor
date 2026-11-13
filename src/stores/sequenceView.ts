import { create } from 'zustand'

/**
 * How a sequence's tab looks at the scene: not the sequence — none of it is saved, ⌘Z gives none
 * of it back, and it stays the view's as its trail goes down into a sub-sequence. Every option off
 * at first.
 */
type SequenceViewOptions = {
  /** « Lock viewport to camera cuts »: the view looks through the camera on air at the head. */
  lockCuts: boolean
  /** Black bars around the picture, at `aspect`: what the cinema shows of the view. */
  letterbox: boolean
  /** The letterboxed picture's width over its height. */
  aspect: number
  /** The action-safe and title-safe frames over the picture (`SAFE_FRAMES`). */
  safeFrames: boolean
}

/** The shapes a person picks the letterbox from, widest first; an agent gives any. */
export const LETTERBOX_ASPECTS: readonly number[] = [2.39, 2, 1.85, 16 / 9, 4 / 3, 1]

/**
 * The share of the picture's width and height each safe frame keeps, as a broadcast's: action-safe
 * at 93 %, title-safe at 90 % (EBU R 95).
 */
export const SAFE_FRAMES = { action: 0.93, title: 0.9 }

export const useSequenceViewOptions = create<SequenceViewOptions>(() => ({
  lockCuts: false,
  letterbox: false,
  aspect: 2.39,
  safeFrames: false,
}))
