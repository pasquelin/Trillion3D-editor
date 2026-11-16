import { onProjectModules, projectModules } from '@/engine/openProjectModules'
import { createSoundAids } from '@/engine/soundAids'
import type { Viewport } from '@/engine/viewport'
import type { Level } from '@/model/level'
import { isSoundPath } from '@/model/project'
import { attenuationOf } from '@/model/sound'
import { followPose } from '@/runtime/audio/gameSounds'
import { soundLoader } from '@/runtime/audio/pageContext'
import { setPageAudio } from '@/runtime/audio/pageMixer'
import { forgetSound } from '@/runtime/audio/soundBuffers'
import { createSoundWorld, type SoundWorld } from '@/runtime/audio/soundWorld'
import { worldAudio } from '@/runtime/audio/worldAudio'
import {
  ambientEntries,
  drawnBetween,
  earsFor,
  hearingFor,
  volumeEntries,
} from '@/runtime/audio/worldEars'
import { useEditorStore, writeLog } from '@/stores/editor'
import { useLevelStore } from '@/stores/level'
import { onFileChange, useProjectStore } from '@/stores/project'
import { editorAssets } from '@/vfs/projectUrls'

/** The viewport's sounds while they play, for `sound.status`; none while silent. */
let heard: SoundWorld | null = null

export const viewportSounds = (): SoundWorld | null => heard

/**
 * The level's sounds in the editor's viewport, as the level editor treats them: the selected
 * Ambient Sound's attenuation drawn round it (the « Audio Radius » show flag), and, only while
 * real-time audio is on (`sound.setRealtime`, Window › Son en temps réel), every auto-activated
 * one heard from the viewport's camera, through the Audio Volumes, at the project's class volumes.
 * While a game runs over the viewport they go quiet: the game plays its own. While the project
 * switches the audio module off (`worldAudio`), neither is: nothing drawn round a sound, no sound
 * made, none decoded — the actors kept, heard again once the module is back.
 */
export function attachViewportSounds(viewport: Viewport): () => void {
  const audio = worldAudio(projectModules)
  const aids = createSoundAids(viewport.world)
  // The editor's own bodies (this speaker's among them) are no walls.
  const ears = earsFor(viewport.world, { extra: () => viewport.markers() })
  const sounds = createSoundWorld({
    mixer: audio.mixer,
    load: soundLoader(editorAssets),
    warn: text => writeLog('warning', 'engine', text),
    listener: ears.pose,
    beforeFrame: ears.refresh,
    blocked: drawnBetween(viewport.engine, viewport.world, ears.skip),
    hearing: hearingFor(viewport.world),
  })
  let frame = 0
  const tick = () => {
    sounds.frame()
    frame = requestAnimationFrame(tick)
  }
  const run = (on: boolean) => {
    if (on === (frame !== 0)) return
    if (on) frame = requestAnimationFrame(tick)
    else {
      cancelAnimationFrame(frame)
      frame = 0
    }
  }

  /** The level's sound actors (Ambient Sounds, Audio Volumes) that stand in the viewport, with
   *  their nodes: the kind is looked at before the node is asked for. */
  const placedOf = (level: Level) =>
    level.actors.flatMap(actor => {
      if (actor.kind !== 'ambientSound' && actor.kind !== 'audioVolume') return []
      const object = viewport.objectOf(actor.id)
      return object ? [{ actor, object }] : []
    })

  const sync = () => {
    const { level, selection } = useLevelStore.getState()
    const { play, realtimeAudio } = useEditorStore.getState()
    // Nothing of a sound while a game runs over the view, nor while the audio is switched off.
    const editing = play === 'editing' && audio.on()
    const placed = level && editing ? placedOf(level) : []
    aids.show(
      placed.flatMap(({ actor, object }) =>
        actor.kind === 'ambientSound' && selection.includes(actor.id)
          ? [{ settings: attenuationOf(actor.attenuation), pose: followPose(object)() }]
          : [],
      ),
    )
    const hearing = editing && realtimeAudio && level !== null
    if (!hearing) {
      sounds.stopAll()
      heard = null
      return run(false)
    }
    sounds.syncAmbient(ambientEntries(placed))
    sounds.syncVolumes(volumeEntries(viewport.engine, placed))
    heard = sounds
    run(true)
  }
  // After the viewport's own sync, which builds the node a sound stands at.
  const later = () => queueMicrotask(sync)
  later()
  const offLevel = useLevelStore.subscribe(later)
  const offEditor = useEditorStore.subscribe((state, previous) => {
    if (state.play !== previous.play || state.realtimeAudio !== previous.realtimeAudio) later()
  })
  const offModules = onProjectModules(later)
  setPageAudio(useProjectStore.getState().project?.audio)
  const offProject = useProjectStore.subscribe((state, previous) => {
    if (state.project?.audio !== previous.project?.audio) setPageAudio(state.project?.audio)
  })
  // A sound written again (« Appliquer », a file replaced) is heard as it is now, here and in a
  // sequence's preview.
  const offFiles = onFileChange(({ path, kind }) => {
    if (kind !== 'write' || !isSoundPath(path)) return
    forgetSound(path)
    if (sounds.soundChanged(path)) later()
  })

  return () => {
    offLevel()
    offEditor()
    offModules()
    offProject()
    offFiles()
    run(false)
    sounds.dispose()
    aids.dispose()
    if (heard === sounds) heard = null
  }
}
