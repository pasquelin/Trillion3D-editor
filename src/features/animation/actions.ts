import { z } from 'zod'
import { UNNAMED } from '@/features/library/templateWords'
import {
  ANIMATION_GRAPH_EXTENSION,
  AnimationGraphFile,
  AnimationStateFile,
  AnimationTransitionFile,
  BUILT_IN_PARAMETERS,
  type AnimationLayer,
} from '@shared/domain/animationGraph'
import { withItemAt } from '@shared/collections'
import { defineAction, type ActionDef } from '@/core/actions/registry'
import { fileFamily } from '@/features/document/fileDocumentFamily'
import { noProject } from '@/stores/project'
import { animationGraphDocuments } from './animationGraphDocuments'
import { ANIMATION_GRAPH_TEMPLATES, AnimationGraphTemplate } from './animationLibrary'
import { layerOf, withLayer } from './components/animationGraphPresentation'
import { createAnimationGraphFile } from './createAnimationGraph'

/**
 * The animation-graph editor as agents drive it — AI Desktop Studio's `animationGraph.read` and
 * `animationGraph.write`, plus the gestures its Expert view makes: a state set, a transition set,
 * each one an undoable step of that graph, saved by `animationGraph.save`.
 */

const FORMAT_HINT = `An animation graph is a ${ANIMATION_GRAPH_EXTENSION} (AI Desktop Studio format) a model actor's animator plays (animator.graph = its path): { version: 1, id, parameters: [{ id, kind: "number" | "boolean" }] (your own; the game publishes ${Object.keys(BUILT_IN_PARAMETERS).join(', ')} on every step, which you may use without declaring), layers: [exactly ONE { id, part: "all" | "upper" | "lower", initial (a state id), states, transitions }] }. A state is { id, source: { kind: "bundled", name } (a clip the model ships: Idle, Walk, StrafeLeft, StrafeRight, Jump on the Hero) | { kind: "embedded", name } | { kind: "asset", assetId, name }, loop (default true), speed (0.1-4, default 1), speedFrom? (a number parameter multiplying speed, e.g. "speed"), rootMotion: "inPlace" (default) | "travel" | "auto", events?: [{ id, at (0-1 share of the clip), name }] (notifies), blend?: { param (a number parameter), paramY? (a second one: a Blend Space 2D), samples: [{ at, atY? (with paramY), source }] } — 1D: two clips at least, at rising; 2D: three at least, never two at one point; every clip counts by how near the reading stands }. A transition is { from ("" = any state), to, fade (seconds 0-1), when: [{ param, op: ">" | ">=" | "<" | "<=" | "==" | "!=", value }] (all must hold; a boolean compares by == or != against true/false), exitTime? (0-1 share of the clip before it may leave), priority (the highest open one is taken) }; it needs a condition or an exitTime.`

const PATH = z
  .string()
  .optional()
  .describe(
    `The animation graph, a ${ANIMATION_GRAPH_EXTENSION} project path such as "Animations/character.anim.json". Default: the graph whose tab is in front.`,
  )

const family = fileFamily({
  kind: 'animationGraph',
  documents: animationGraphDocuments,
  schema: AnimationGraphFile,
  extension: ANIMATION_GRAPH_EXTENSION,
  noun: 'animation graph',
})

const answer = (path: string) => ({ ...family.held(path), graph: family.value(path) })

/**
 * One undoable step of the graph's one layer — the whole of what a state or a transition edit
 * touches —, answered as `animationGraph.get` reads it.
 */
async function editLayer(
  path: string | undefined,
  change: (layer: AnimationLayer) => AnimationLayer,
) {
  const at = await family.edit(path, graph => {
    const layer = layerOf(graph)
    if (!layer) throw new Error(`${graph.id} holds no layer`)
    return family.checked(withLayer(graph, change(layer)))
  })
  return answer(at)
}

const ANIMATION_GRAPH_READ_ACTIONS: ActionDef[] = [
  defineAction({
    name: 'animationGraph.list',
    title: 'actions.animationGraph.list',
    description: `Lists the animation graphs (${ANIMATION_GRAPH_EXTENSION}) of the project: path, id, initial state, state ids, whether a tab holds unsaved changes. Also the starting points animationGraph.create takes.`,
    input: z.object({}),
    risk: 'read',
    unavailable: noProject,
    run: async () => ({
      graphs: await family.list(graph => {
        const layer = layerOf(graph)
        return {
          id: graph.id,
          initial: layer?.initial,
          states: layer?.states.map(state => state.id) ?? [],
        }
      }),
      presets: ANIMATION_GRAPH_TEMPLATES,
    }),
  }),
  defineAction({
    name: 'animationGraph.get',
    title: 'actions.animationGraph.get',
    description: `Reads an animation graph as the editor holds it (unsaved edits included): the graph, whether it is dirty, and the problem a save would report. ${FORMAT_HINT}`,
    input: z.object({ path: PATH }),
    risk: 'read',
    unavailable: noProject,
    run: async ({ path }) => answer(await family.target(path, false)),
  }),
]

const ANIMATION_GRAPH_EDIT_ACTIONS: ActionDef[] = [
  defineAction({
    name: 'animationGraph.create',
    title: 'actions.animationGraph.create',
    description: `Creates an animation graph from a starting point in <name>.anim.json of the folder of the animations role (Animations by default, found by its role marker, laid down if missing) or of folder, opens it in the animation graph editor and returns its path and graph. character: idle, walk, stepLeft, stepRight and jump on the Hero's shipped clips, driven by speed, strafe, grounded and jumped. The others are made of the same pieces, on the clips the app ships (${ANIMATION_GRAPH_TEMPLATES.join(', ')}): idleOnly, idleBreathing, idleBriefcase, idleHappy, idleSad, idleShift, walkOnly and jumpOnly loop one clip on any character; idleVariety goes round three idles on any character; the rest read what the character controller publishes, so they answer only on a model under the Player Start: idleWalk, idleWalkStrafe, idleWalkJump (the character less its side steps or its jump), walkStartStop (WalkStart and WalkStop around the walk), runningJump (RunningJump past 2 m/s), strafeBlend and directionalBlend (Blend Spaces of Walk, StrafeLeft, StrafeRight; no clip walks backwards), footsteps (a "footstep" event per foot, heard with game.on), ledgeFall (the Jump clip on walking off a ledge), completeCharacter (the character with footsteps, runningJump and ledgeFall). Point a model actor's animator.graph at the path to play it. ${FORMAT_HINT}`,
    input: z.object({
      preset: AnimationGraphTemplate.default('character'),
      name: z
        .string()
        .min(1)
        .optional()
        .describe(`File name without extension, e.g. "hero". ${UNNAMED}`),
      folder: z
        .string()
        .optional()
        .describe('Project folder; default the animations role\'s, "Animations"'),
      open: z.boolean().default(true),
    }),
    risk: 'files',
    unavailable: noProject,
    run: async ({ preset, name, folder, open }) => {
      const { path, graph } = await createAnimationGraphFile({ preset, name, folder })
      if (open) family.open(path)
      return { path, graph }
    },
  }),
  defineAction({
    name: 'animationGraph.set',
    title: 'actions.animationGraph.set',
    description: `Replaces an animation graph whole with the one given, validated against the format (one undoable step; save with animationGraph.save). A file that did not parse is written at once instead. ${FORMAT_HINT}`,
    input: z.object({
      path: z.string().min(1).describe('The .anim.json path'),
      graph: AnimationGraphFile,
    }),
    risk: 'edit',
    unavailable: noProject,
    run: async ({ path, graph }) => ({ ...(await family.replace(path, graph)), graph }),
  }),
  defineAction({
    name: 'animationGraph.setState',
    title: 'actions.animationGraph.setState',
    description: `Adds a state to an animation graph, or replaces the one of that id (rename: its new id, the transitions and the initial state following it). One undoable step; save with animationGraph.save. ${FORMAT_HINT}`,
    input: z.object({
      path: PATH,
      state: AnimationStateFile,
      rename: z.string().min(1).optional(),
    }),
    risk: 'edit',
    unavailable: noProject,
    run: ({ path, state, rename }) =>
      editLayer(path, layer => {
        const id = rename ?? state.id
        const renamed = (one: string) => (one === state.id ? id : one)
        const next = { ...state, id }
        const known = layer.states.some(one => one.id === state.id)
        return {
          ...layer,
          initial: renamed(layer.initial),
          states: known
            ? layer.states.map(one => (one.id === state.id ? next : one))
            : [...layer.states, next],
          transitions: layer.transitions.map(one => ({
            ...one,
            from: renamed(one.from),
            to: renamed(one.to),
          })),
        }
      }),
  }),
  defineAction({
    name: 'animationGraph.removeState',
    title: 'actions.animationGraph.removeState',
    description:
      'Removes a state from an animation graph, with every transition into or out of it. Refused for the initial state: name another one initial first (animationGraph.set or setState). One undoable step; save with animationGraph.save.',
    input: z.object({ path: PATH, id: z.string().min(1) }),
    risk: 'edit',
    unavailable: noProject,
    run: ({ path, id }) =>
      editLayer(path, layer => {
        if (!layer.states.some(one => one.id === id)) throw new Error(`No state "${id}"`)
        if (layer.initial === id) throw new Error(`"${id}" is the initial state`)
        return {
          ...layer,
          states: layer.states.filter(one => one.id !== id),
          transitions: layer.transitions.filter(one => one.from !== id && one.to !== id),
        }
      }),
  }),
  defineAction({
    name: 'animationGraph.setTransition',
    title: 'actions.animationGraph.setTransition',
    description: `Replaces the transition at index (0-based, as animationGraph.get lists them), or adds one at the end without index. One undoable step; save with animationGraph.save. ${FORMAT_HINT}`,
    input: z.object({
      path: PATH,
      index: z.number().int().min(0).optional(),
      transition: AnimationTransitionFile,
    }),
    risk: 'edit',
    unavailable: noProject,
    run: ({ path, index, transition }) =>
      editLayer(path, layer => {
        if (index !== undefined && !layer.transitions[index])
          throw new Error(`No transition at ${index}: there are ${layer.transitions.length}`)
        return {
          ...layer,
          transitions:
            index === undefined
              ? [...layer.transitions, transition]
              : withItemAt(layer.transitions, index, transition),
        }
      }),
  }),
  defineAction({
    name: 'animationGraph.removeTransition',
    title: 'actions.animationGraph.removeTransition',
    description:
      'Removes the transition at index (0-based, as animationGraph.get lists them). One undoable step; save with animationGraph.save.',
    input: z.object({ path: PATH, index: z.number().int().min(0) }),
    risk: 'edit',
    unavailable: noProject,
    run: ({ path, index }) =>
      editLayer(path, layer => {
        if (!layer.transitions[index])
          throw new Error(`No transition at ${index}: there are ${layer.transitions.length}`)
        return { ...layer, transitions: withItemAt(layer.transitions, index, null) }
      }),
  }),
  ...family.historyActions({
    path: PATH,
    save: 'Writes an animation graph to its .anim.json. Refused, with the reason, when the graph (or the JSON typed in its tab) does not pass the format the game plays.',
    undo: 'Undoes the last edit of an animation graph (its own history, apart from the scene).',
    redo: 'Redoes the last undone edit of an animation graph.',
  }),
]

export const ANIMATION_GRAPH_ACTIONS: ActionDef[] = [
  ...ANIMATION_GRAPH_READ_ACTIONS,
  ...ANIMATION_GRAPH_EDIT_ACTIONS,
]
