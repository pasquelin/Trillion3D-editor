import { z } from 'zod'
import { defineAction, ofModule, type ActionDef } from '@/core/actions/registry'
import { runningGame } from '@/features/play/play'
import { ConcurrencyRule, groupSettingsOf, MIX_GROUPS, MixGroup } from '@/model/sound'
import { updateProject } from '@/project/projects'
import { pageMixer } from '@/runtime/audio/pageMixer'
import { useEditorStore } from '@/stores/editor'
import { noProject, useProjectStore } from '@/stores/project'
import { viewportSounds } from './viewportSounds'

/** The game's sound as the editor drives it: its classes, and the viewport's real-time audio. */

/** Each class as Project Settings › Audio holds it, its defaults filled in. */
function classes() {
  const audio = useProjectStore.getState().project?.audio
  return Object.fromEntries(MIX_GROUPS.map(group => [group, groupSettingsOf(audio, group)]))
}

/** Every one of them the audio's: what plays, and how loud, has no sense while none does. */
export const SOUND_ACTIONS: ActionDef[] = ofModule('audio', [
  defineAction({
    name: 'sound.setRealtime',
    title: 'actions.sound.setRealtime',
    description:
      "Real-time audio: on, the open scene's Ambient Sounds play in the viewport while editing, heard from the viewport's camera through the Audio Volumes; off (the default), the viewport is silent. Play mode and exported games always play their sounds, unless the project switches the audio module off (modules.set), when nothing anywhere makes a sound and every sound.* action is refused.",
    input: z.object({ on: z.boolean() }),
    risk: 'read',
    run: ({ on }) => {
      useEditorStore.setState({ realtimeAudio: on })
      return { realtimeAudio: on }
    },
  }),
  defineAction({
    name: 'sound.setClass',
    title: 'actions.sound.setClass',
    description:
      "Sets a sound class of Project Settings › Audio — Master and its children music, sfx, voice: its volume (0 to 1), how many of its sounds play at once (maxCount; Master's is the whole game's, 32 by default) and which one gives way past that (rule: stopFarthestThenOldest by default, preventNew, stopOldest, stopFarthestThenPreventNew, stopQuietest). Applied in the viewport, in play and in the exported game. null puts a field back to its default. Written to the project file.",
    input: z.object({
      group: MixGroup,
      volume: z.number().min(0).max(1).nullable().optional(),
      maxCount: z.number().int().min(1).max(256).nullable().optional(),
      rule: ConcurrencyRule.nullable().optional(),
    }),
    risk: 'files',
    unavailable: noProject,
    run: async ({ group, ...fields }) => {
      const audio = useProjectStore.getState().project?.audio
      const own = { ...audio?.groups?.[group] }
      for (const [key, value] of Object.entries(fields)) {
        if (value === undefined) continue
        if (value === null) Reflect.deleteProperty(own, key)
        else Object.assign(own, { [key]: value })
      }
      const project = await updateProject({
        audio: { ...audio, groups: { ...audio?.groups, [group]: own } },
      })
      return { group, ...groupSettingsOf(project.audio, group) }
    },
  }),
  defineAction({
    name: 'sound.status',
    title: 'actions.sound.status',
    description:
      "What is heard now: whether real-time audio is on, the page's audio context, each sound class's settings and the volume it plays at, the listener, and every sound playing in the viewport and in the running game with the gain its attenuation gives, its distance, its low-pass cutoff (Hz), its volume and pitch multipliers and where its panner stands; and, in the viewport, the Audio Volumes' rooms and how loud each plays.",
    input: z.object({}),
    risk: 'read',
    run: () => {
      const mixer = pageMixer()
      const viewport = viewportSounds()
      return {
        realtimeAudio: useEditorStore.getState().realtimeAudio,
        context: mixer
          ? { state: mixer.context.state, sampleRate: mixer.context.sampleRate }
          : null,
        classes: Object.fromEntries(
          Object.entries(classes()).map(([group, settings]) => [
            group,
            { ...settings, playingAt: mixer?.volumeOf(MixGroup.parse(group)) ?? null },
          ]),
        ),
        viewport: viewport
          ? { listener: viewport.listener, sounds: viewport.readings(), rooms: viewport.rooms() }
          : null,
        game: runningGame()?.sounds() ?? null,
      }
    },
  }),
])
