import type { ProjectAudio } from '@/model/sound'
import { createMixer, type Mixer } from './mixer'
import { pageContext, wakePageAudio } from './pageContext'

/**
 * The page's sound classes, on its one audio context: the editor's viewport, its Sequence editor, the
 * play mode and an exported game all play through them, so a class's volume holds everywhere.
 */
let mixer: Mixer | null = null
/** The classes as the open project sets them, kept until the mixer is made. */
let settings: ProjectAudio | undefined

/** The gestures a browser lets a page start its sound on. */
const GESTURES = ['pointerdown', 'keydown', 'touchend'] satisfies (keyof DocumentEventMap)[]

export function pageMixer(): Mixer | null {
  if (mixer) return mixer
  const context = pageContext()
  if (!context) return null
  mixer = createMixer(context, wakePageAudio)
  mixer.apply(settings)
  // A context made before any gesture stays suspended: the next gesture lets it run.
  if (typeof document !== 'undefined') {
    const once = () => {
      wakePageAudio()
      if (context.state !== 'running') return
      for (const kind of GESTURES) document.removeEventListener(kind, once, true)
    }
    for (const kind of GESTURES) document.addEventListener(kind, once, true)
  }
  return mixer
}

/**
 * The page's sound classes if they were made, read without making them nor a context: what a
 * game's end lets go of whatever the project says of the audio (`gameSounds.ts`).
 */
export const madePageMixer = (): Mixer | null => mixer

/**
 * The project's classes, held for the page: applied now when the page already plays sound, and
 * when it first does otherwise — no audio context is made for them alone.
 */
export function setPageAudio(audio: ProjectAudio | undefined): void {
  settings = audio
  mixer?.apply(audio)
}
