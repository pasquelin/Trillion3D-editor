import { onProjectModules, projectModules } from '@/engine/openProjectModules'
import { moduleOn, type ProjectModules } from '@/engine/projectModules'
import { holdPageAudio } from '@/runtime/audio/pageContext'
import { audioSwitched } from '@/runtime/audio/worldAudio'

/**
 * The editor's page silent while the open project switches the audio module off: an audio context
 * made before the switch held (suspended), and running again once the module is back. Every world
 * is told the switch (`audioSwitched`): while off, none keeps a sound — the viewport's, a
 * sequence's preview's, play mode's are stopped —; once back, each starts again what should sound,
 * where its world's clock says it stands. What would make a sound afresh asks `worldAudio`, which
 * makes none meanwhile. Returns what stops following.
 */
export function holdSoundWhileAudioOff(): () => void {
  const follow = (modules: ProjectModules) => {
    holdPageAudio(!moduleOn(modules, 'audio'), 'audioOff')
    audioSwitched()
  }
  follow(projectModules())
  return onProjectModules(follow)
}
