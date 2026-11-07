import { createSoundAids } from '@/engine/soundAids'
import type { Viewport } from '@/engine/viewport'
import type { ActorOf, Level } from '@/model/level'
import { isSoundPath } from '@/model/project'
import { attenuationOf } from '@/model/sound'
import { poseOf } from '@/runtime/audio/gameSounds'
import { soundLoader } from '@/runtime/audio/pageContext'
import { pageMixer, setPageAudio } from '@/runtime/audio/pageMixer'
import { drawnBetween, volumeContains } from '@/runtime/audio/sessionSounds'
import { forgetSound } from '@/runtime/audio/soundBuffers'
import { createSoundWorld, type SoundWorld } from '@/runtime/audio/soundWorld'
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
 * While a game runs over the viewport they go quiet: the game plays its own.
 */
export function attachViewportSounds(viewport: Viewport): () => void {
  const aids = createSoundAids(viewport.world)
  const sounds = createSoundWorld({
    mixer: pageMixer,
    load: soundLoader(editorAssets),
    warn: text => writeLog('warning', 'engine', text),
    listener: () => poseOf(viewport.world.camera),
    // The editor's own bodies (this speaker's among them) are no walls.
    blocked: drawnBetween(viewport.engine, viewport.world, () => viewport.markers()),
  })
  let frame = 0
  let last = 0
  const tick = (stamp: number) => {
    sounds.frame(last ? Math.min(0.1, (stamp - last) / 1000) : 0)
    last = stamp
    frame = requestAnimationFrame(tick)
  }
  const run = (on: boolean) => {
    if (on === (frame !== 0)) return
    if (on) frame = requestAnimationFrame(tick)
    else {
      cancelAnimationFrame(frame)
      frame = 0
      last = 0
    }
  }

  const ambientOf = (level: Level) =>
    level.actors.flatMap(actor => {
      if (actor.kind !== 'ambientSound') return []
      const object = viewport.objectOf(actor.id)
      return object ? [{ actor: actor satisfies ActorOf<'ambientSound'>, object }] : []
    })

  const sync = () => {
    const { level, selection } = useLevelStore.getState()
    const { play, realtimeAudio } = useEditorStore.getState()
    const editing = play === 'editing'
    const placed = level ? ambientOf(level) : []
    aids.show(
      editing
        ? placed
            .filter(({ actor }) => selection.includes(actor.id))
            .map(({ actor, object }) => ({
              settings: attenuationOf(actor.attenuation),
              pose: poseOf(object),
            }))
        : [],
    )
    const hearing = editing && realtimeAudio && level !== null
    if (!hearing) {
      sounds.stopAll()
      heard = null
      return run(false)
    }
    sounds.syncAmbient(placed.map(({ actor, object }) => ({ actor, pose: () => poseOf(object) })))
    sounds.syncVolumes(
      level.actors.flatMap(actor => {
        const object = actor.kind === 'audioVolume' ? viewport.objectOf(actor.id) : null
        return actor.kind === 'audioVolume' && object
          ? [{ actor, contains: volumeContains(viewport.engine, object, actor.extent) }]
          : []
      }),
    )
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
    offProject()
    offFiles()
    run(false)
    sounds.dispose()
    aids.dispose()
    if (heard === sounds) heard = null
  }
}
