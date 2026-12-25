import { z } from 'zod'
import { defineAction, type ActionDef } from '@/core/actions/registry'
import { loadEngineSchema, type EngineModule } from '@/engine/engineSchema'
import { projectModules } from '@/engine/openProjectModules'
import { moduleOn } from '@/engine/projectModules'
import { closeTabs, KEPT, LeavingAnswer } from '@/features/shell/Document/unsavedDocuments'
import { updateProject } from '@/project/projects'
import { noProject } from '@/stores/project'
import { moduleSwitch } from './moduleSwitch'
import { moduleTabs } from './moduleTabs'
import { projectContents, usedFor, usesOf, type ModuleUse } from './moduleUsage'

/** The engine's modules a project switches on or off (Edit › Modules). */

/** `uses` as an agent reads them: `bodies 3, constraints 1`. */
const said = (uses: readonly ModuleUse[]): string =>
  uses.map(({ use, count }) => `${use} ${count}`).join(', ')

/** Refuses a name no module of the engine has, naming those there are. */
function refuseUnknown(modules: readonly EngineModule[], name: string): void {
  if (modules.some(module => module.name === name)) return
  throw new Error(
    `No module named ${name}: the engine's are ${modules.map(module => module.name).join(', ')}`,
  )
}

export const MODULE_ACTIONS: ActionDef[] = [
  defineAction({
    name: 'modules.list',
    title: 'actions.modules.list',
    description:
      "Lists the engine's modules — whole features (the sky, the stats overlay, the physics…) a project switches on or off — in the engine's order: name, summary (the engine's sentence), requires (the modules it needs) and requiredBy (those that need it), whether the open project leaves it on (enabled: a module is on unless the project switched it off), and uses: what the project's scenes and files hold of it, counted over every scene (the physics: bodies, constraints, machines, ragdolls, ragdollAssets, and characters — the Player Starts, whose character stands still without it; the sky: skies, the scenes drawn under the engine's sky, hungSkies, those with a picture hung behind them, and skyFiles; the stats: none, a project holding nothing of theirs; the particles: effects, the Particle Effect actors, and particleSystems, the files; the audio: ambientSounds and audioVolumes, those actors, and soundFiles, the files; the terrain: landscapes, the scenes with a terrain, scatters, those with a scatter layer, and grass, those with grass grown on a terrain's paint; the image effects: bloomScenes, blurScenes and focusScenes, the scenes whose post-process sets a bloom, a motion blur or a depth of field, and focusCameras, the perspective camera actors whose lens focuses (cine.focusMethod manual or tracking); the foliage: plantedScenes, the scenes with placed foliage, unplantedScenes, those with nothing placed that hold a foliage type, a procedural volume or a blocking volume, and foliageTypes, the foliage type files; the fog: fogSpheres, the Fog Sphere actors; the planar reflections: mirrors, the Planar Reflection actors; the cube captures: cubeCaptures, the Cube Capture actors; the water: waters, the Water actors, and waterExclusions, the Water Exclusion actors; the animation: sequencePlayers, the scenes holding a Sequence Player (scenes, not actors), sequences, the Level Sequence files, animatedModels, the model actors that play a clip or a graph, the scenes' and the avatars' (.avatar.json), animationGraphs, the animation graph files, motions, the motion files under the animations' folder, and filmCameras, the perspective camera actors that name a lens).",
    input: z.object({}),
    risk: 'read',
    unavailable: noProject,
    run: async () => {
      const { modules } = await loadEngineSchema()
      const project = projectModules()
      const contents = await projectContents()
      return modules.map(({ name, summary, requires }) => ({
        name,
        summary,
        requires,
        requiredBy: modules.filter(one => one.requires.includes(name)).map(one => one.name),
        enabled: moduleOn(project, name),
        uses: Object.fromEntries(usesOf(name, contents).map(({ use, count }) => [use, count])),
      }))
    },
  }),
  defineAction({
    name: 'modules.set',
    title: 'actions.modules.set',
    description:
      "Switches an engine module on or off for the whole project (Edit › Modules), written in its .project.json: off, the engine neither loads nor runs it — in the scenes' views, the editor's previews, play and the exported game, the studio sky the editor's thumbnails and material previews light their subject with, and the particles a particle system file's thumbnail shows, aside — and every panel, menu row, Details section, Place Actors item, settings page and action of it is gone (an action of it is refused, saying so). Switched on, the modules it requires come on with it, and all of it comes back. Switched off, a module that modules still on require is refused unless withDependents is true, which switches them off with it; a module the project uses (modules.list gives the counts) is refused, the counts given, unless acknowledgeUse is true; and the open tabs of its documents (a ragdoll asset's, a sky's, a particle system's, a sound's, a Level Sequence's, an animation graph's) close, their unsaved work refused unless saveFirst or discardUnsaved says what to do with it. Nothing is ever deleted: what the project holds of a module stays saved, no longer takes effect nor shows in the panels, and comes back whole when the module is switched on again; its tabs are not reopened. Returns the words written: each module switched, true on, false off.",
    input: LeavingAnswer.extend({
      name: z.string().describe('The module, by its name in modules.list'),
      enabled: z.boolean().describe('true switches it on, false off'),
      withDependents: z
        .boolean()
        .optional()
        .describe('Switching off: switches off with it the modules still on that require it'),
      acknowledgeUse: z
        .boolean()
        .optional()
        .describe(
          'Switching off: what the project holds of it stays saved but no longer takes effect nor shows',
        ),
    }),
    risk: 'files',
    unavailable: noProject,
    run: async (
      { name, enabled, withDependents = false, acknowledgeUse = false, ...answer },
      source,
    ) => {
      const { modules } = await loadEngineSchema()
      refuseUnknown(modules, name)
      const { words, dependents } = moduleSwitch(modules, projectModules(), name, enabled)
      if (dependents.length > 0 && !withDependents)
        throw new Error(
          `${dependents.join(', ')} require ${name} and are on: pass withDependents true to switch them off with it`,
        )
      const names = Object.keys(words)
      const used = enabled || acknowledgeUse ? [] : usedFor(names, await projectContents())
      if (used.length > 0)
        throw new Error(
          `The project uses ${used.map(one => `${one.name} (${said(one.uses)})`).join('; ')}. Switched off, all of it stays saved, no longer takes effect nor shows in the panels, and comes back when the module is switched on again: pass acknowledgeUse true to switch it off`,
        )
      // Its tabs go before its surfaces do, their unsaved work settled as asked: none left open
      // on a module whose panels are gone.
      if (!enabled) {
        const closing = await closeTabs(moduleTabs(names), source, answer, () => null)
        if (closing.cancelled) return KEPT
      }
      await updateProject({ modules: words })
      return words
    },
  }),
]
