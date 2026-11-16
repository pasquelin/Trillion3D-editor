import { moduleOn, type ProjectModules } from '@/engine/projectModules'
import { listeners } from '@/helpers/listeners'
import type { SoundGroup } from '@/model/sound'
import type { Mixer } from './mixer'
import { pageContext } from './pageContext'
import { pageMixer } from './pageMixer'

/**
 * The page's sound as one world reaches it — the editor's viewport, a sequence's preview, play
 * mode, the exported game —, under the project's word on the modules: the page's one audio context
 * and its sound classes, or, while the project switches the audio module off, none. Then the world
 * makes no audio context, decodes nothing and plays nothing: its Ambient Sounds, its Audio Volumes,
 * a sequence's sounds and a script's stay as the scene and the files hold them, a script's call
 * silent and thrown nothing. Read at each ask, so a world that outlives a switch follows it. The
 * one place where whether a world sounds is decided: each world kind asks it where it makes its
 * sound (`viewportSounds.ts`, `sequencePreview.ts`, `game.ts`).
 */
export type WorldAudio = {
  /** Whether the world sounds now: the project leaves the audio module on. */
  on(): boolean
  /** The page's one audio context, made at its first ask; none while the world is silent. */
  context(): AudioContext | null
  /** The page's sound classes on that context; none while the world is silent. */
  mixer(): Mixer | null
  /** Where a sound of class `group` plays into on those classes; none while the world is silent. */
  input(group: SoundGroup | null): AudioNode | null
  /**
   * Hears the world's sound go off or come back (`audioSwitched`), told whether it sounds now; the
   * result stops hearing. The one signal of the switch, the rule every player keeps by it: while
   * the sound is off, none is kept suspended — what plays is stopped —; once it is back, what
   * should sound is started again, where the world's clock says it stands.
   */
  onSwitch(heard: (on: boolean) => void): () => void
}

/** Every world's ear on the switch (`audioSwitched`). */
const switches = listeners()

/**
 * Tells the page's worlds that the project's word on the modules changed: each one whose sound
 * went off or came back hears it (`WorldAudio.onSwitch`), the others nothing. Said by who follows
 * the word (the editor's `holdSoundWhileAudioOff`); an exported game's never changes.
 */
export const audioSwitched = (): void => switches.emit()

export function worldAudio(modules: () => ProjectModules): WorldAudio {
  const on = () => moduleOn(modules(), 'audio')
  const audio: WorldAudio = {
    on,
    context: () => (on() ? pageContext() : null),
    mixer: () => (on() ? pageMixer() : null),
    input: group => audio.mixer()?.input(group) ?? null,
    onSwitch(heard) {
      let was = on()
      return switches.on(() => {
        const now = on()
        if (now === was) return
        was = now
        heard(now)
      })
    },
  }
  return audio
}
