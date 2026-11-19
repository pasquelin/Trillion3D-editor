import { z } from 'zod'
import { bytesToBase64 } from '@shared/base64'
import { defineAction, type ActionDef } from '@/core/actions/registry'
import { clearPlaySave } from '@/runtime/gameSave'
import { noScene } from '@/stores/level'
import { noProject, useProjectStore } from '@/stores/project'
import {
  dilatePlay,
  isPlaying,
  pausePlay,
  playState,
  runningGame,
  startPlay,
  stopPlay,
  untilSettled,
} from './play'

/** Play mode, as agents and the Play menu run it. */

/** The first visit of the page measures the GPU for several seconds before the first frame. */
const START_WAIT = 30_000

/** Waits for the game to have started, applies `change` to it (false: there is none), and says
 *  where it stands: what `play.pause` and `play.timeDilation` share (`play.resume` needs no
 *  wait). */
async function onceStarted(change: () => boolean) {
  await untilSettled(START_WAIT)
  if (!change()) throw new Error('The game is not running yet')
  return playState()
}

const notPlaying = () => (isPlaying() ? null : 'No game is running; call play.start')

export const PLAY_ACTIONS: ActionDef[] = [
  defineAction({
    name: 'play.start',
    title: 'actions.play.start',
    description:
      'Runs the open scene as a game over the scene viewport, from the scene as it is now (unsaved edits included): physics, the player (first-person character at the Player Start, else the main camera), the components and the scripts. Waits until it has started and returns play.state; script errors appear in errors and in the Output Log (editor.readLog). On a paused game it resumes it instead. Stop it with play.stop.',
    input: z.object({}),
    risk: 'read',
    unavailable: noScene,
    run: async () => {
      startPlay()
      await untilSettled(START_WAIT)
      return playState()
    },
  }),
  defineAction({
    name: 'play.stop',
    title: 'actions.play.stop',
    description:
      'Stops the running game and returns to editing. The scene is as it was before Play: nothing a game does is kept.',
    input: z.object({}),
    risk: 'read',
    run: () => {
      stopPlay()
      return playState()
    },
  }),
  defineAction({
    name: 'play.restart',
    title: 'actions.play.restart',
    description:
      'Starts the scene the running game is in again — the scene being edited as it was when Play was pressed, another (game.loadScene) from its saved file — at the Player Start it was entered by, scripts read again from their files. game.saved keeps its values (play.clearSave forgets them).',
    input: z.object({}),
    risk: 'read',
    unavailable: notPlaying,
    run: async () => {
      await runningGame()?.restart()
      return playState()
    },
  }),
  defineAction({
    name: 'play.pause',
    title: 'actions.play.pause',
    description:
      "Pauses the running game, as a script's game.pause() does: the world's clock stands (world.clock), and with it the scripts' onUpdate and game.after, the player, the physics, the animations, the sequences, the particles (those in flight too), the materials' time and every sound (the page's audio context is suspended); the world is still drawn, the interfaces and their gestures go on. Resume it with play.resume (or play.start), step it with play.step. Returns play.state.",
    input: z.object({}),
    risk: 'read',
    unavailable: notPlaying,
    run: () => onceStarted(() => pausePlay(true)),
  }),
  defineAction({
    name: 'play.resume',
    title: 'actions.play.resume',
    description: 'Resumes a paused game where it stood, its sounds with it. Returns play.state.',
    input: z.object({}),
    risk: 'read',
    unavailable: notPlaying,
    run: () => {
      if (!pausePlay(false)) throw new Error('The game is not running yet')
      return playState()
    },
  }),
  defineAction({
    name: 'play.step',
    title: 'actions.play.step',
    description:
      'Runs a paused game for that many frames (1 to 120), then holds it again: scripts, physics, the player and the animations advance, the sounds stay suspended. Use it to read the game between two frames (play.screenshot, sound.status). Refused unless the game is paused (play.pause). Returns the frames run and play.state.',
    input: z.object({ frames: z.number().int().min(1).max(120).default(1) }),
    risk: 'read',
    unavailable: () =>
      notPlaying() ?? (runningGame()?.paused ? null : 'The game is not paused; call play.pause'),
    run: async ({ frames }) => {
      const game = runningGame()
      if (!game?.paused) throw new Error('The game is not paused; call play.pause')
      const ran = await game.step(frames)
      return { frames: ran, ...playState() }
    },
  }),
  defineAction({
    name: 'play.timeDilation',
    title: 'actions.play.timeDilation',
    description:
      "Sets the running game's pace against the real time, as a script's game.timeDilation does (see the scripts' reference): 0.25 is a slow motion, 1 the normal pace, 2 twice as fast, within the engine's bounds for world.clock.timeDilation (an error names them). Returns play.state, which reads it (timeDilation).",
    // The bounds are the engine's: its clock refuses a value outside them with a TypeError that
    // names them (`world.clock.timeDilation must be a number from 0.0001 to 20, not …`).
    input: z.object({ dilation: z.number() }),
    risk: 'read',
    unavailable: notPlaying,
    run: ({ dilation }) => onceStarted(() => dilatePlay(dilation)),
  }),
  defineAction({
    name: 'play.state',
    title: 'actions.play.state',
    description:
      'Whether a game runs, whether it is paused, its time dilation, whether it has started, seconds since Play (elapsed) and of game time, and the last script errors (newest last).',
    input: z.object({}),
    risk: 'read',
    run: playState,
  }),
  defineAction({
    name: 'play.clearSave',
    title: 'actions.play.clearSave',
    description:
      "Forgets what the editor's Play has saved for the open project: every game.saved value (the editor's Play always begins on the scene being edited, it resumes none). A game running forgets them too. The exported game keeps its own save, in its players' browsers, untouched.",
    input: z.object({}),
    risk: 'destructive',
    unavailable: noProject,
    run: () => {
      const project = useProjectStore.getState().project
      if (!project) throw new Error('No project is open')
      clearPlaySave(project.id)
      // A game running keeps its save in memory: it forgets it too, or it would write it back.
      runningGame()?.forgetSave(project.id)
      return { cleared: true }
    },
  }),
  defineAction({
    name: 'play.clearMarks',
    title: 'actions.play.clearMarks',
    description:
      "Lets every tyre mark of the running game go at once (the engine's world.clearMarks): the rubber the vehicles' sliding tyres left and the prints they pressed into soft ground; the vehicles lay new ones as they drive on. The marks' settings are the tyre marks family of the engine settings (engine.schema), and each vehicle's own its marks field (engine.setActorFields target vehicle). Returns play.state.",
    input: z.object({}),
    risk: 'read',
    module: 'marks',
    unavailable: notPlaying,
    run: async () => {
      await untilSettled(START_WAIT)
      const world = runningGame()?.world
      if (!world) throw new Error('The game is not running yet')
      world.clearMarks()
      return playState()
    },
  }),
  defineAction({
    name: 'play.screenshot',
    title: 'actions.play.screenshot',
    description:
      'Renders what the running game shows (its 3D view; HUD texts are not in it) and returns the picture. Use it to check a game while it plays.',
    input: z.object({
      width: z.number().int().min(64).max(2048).default(1024),
      height: z.number().int().min(64).max(2048).default(576),
    }),
    risk: 'read',
    unavailable: notPlaying,
    run: async ({ width, height }) => {
      await untilSettled(START_WAIT)
      const game = runningGame()
      if (!game) throw new Error('The game is not running yet')
      const blob = await game.screenshot(width, height, 'image/jpeg')
      return {
        image: {
          data: bytesToBase64(new Uint8Array(await blob.arrayBuffer())),
          mimeType: 'image/jpeg',
        },
      }
    },
  }),
]
