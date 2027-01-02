import { z } from 'zod'
import {
  defineAction,
  editContext,
  RefusalForPerson,
  type ActionDef,
} from '@/core/actions/registry'
import { hideIn, isolating, NOTHING_ISOLATED } from '@/engines/scene/isolation'
import { currentViewport, requireViewport, viewportUnavailable } from '@/engine/viewportRegistry'
import { setTransforms } from '@/model/edits'
import { actorById, actorsById, topmost } from '@/model/hierarchy'
import { NO_HLOD_VIEW, useEditorStore } from '@/stores/editor'
import { actorsAsked, editLevel, noLevel, requireLevel, useLevelStore } from '@/stores/level'
import { i18n } from '@/i18n/i18n'
import { captureWait } from './captureWait'
import { isolationFor, isolationReport, toggledIsolation } from './levelIsolation'
import { SHOW_FLAG_MODULES, SHOW_FLAGS, ShowFlagsInput } from './showFlags'
import { kindSnap } from './snapping'
import { LENS_FOV, LENS_NEAR } from './viewLens'
import { loadEngineSchema } from '@/engine/engineSchema'
import { settingFacts } from '@/features/settings/gates/settingFacts'
import { useProjectStore } from '@/stores/project'
import { SURFACE_OFFSET } from '@shared/domain/settings'
import { useSettings } from '@/stores/appearance'
import { isMaximized, setMaximized } from '@/features/shell/maximize'

/**
 * How the level viewport is LOOKED at — what it hides, what it shows of the editor's drawing, its
 * lens — and the one placement that needs its eyes: Snap to floor.
 */

/** Why a viewport action cannot run now: the view itself, or no level for it to show. */
export const noViewport = () => viewportUnavailable(useLevelStore.getState().level !== null)

/**
 * What an action on the level through the view in front waits on — an edit, or a bookmark of the
 * scene's eye: the level's own commands, which a Level Sequence's stage in front holds.
 */
export const noViewportEdit = () => noLevel() ?? noViewport()

const report = () => isolationReport(useEditorStore.getState().isolation)

export const VIEW_ACTIONS: ActionDef[] = [
  defineAction({
    name: 'viewport.hide',
    title: 'actions.viewport.hide',
    description:
      'Hides actors (ids, default the selection) from the editor viewport only, as AI Desktop Studio does (key: H): the scene document is not changed, nothing is undone or saved, and the game still shows them. They cannot be clicked while hidden. viewport.showAll brings them back. Returns { isolated, hidden }.',
    input: z.object({ ids: z.array(z.string()).min(1).optional() }),
    risk: 'read',
    unavailable: noLevel,
    run: ({ ids }) => {
      const hidden = actorsAsked(ids, 'hide')
      useEditorStore.setState(state => ({ isolation: hideIn(state.isolation, hidden) }))
      return report()
    },
  }),
  defineAction({
    name: 'viewport.isolate',
    title: 'actions.viewport.isolate',
    description:
      "Leaves only some actors on screen in the editor viewport (ids, default the selection), with their children and the parents they hang from, as AI Desktop Studio's isolate (/). on: true isolates, false leaves the isolation (and every viewport hide), absent toggles. The scene document is never changed: leaving gives back exactly what it declares, actors it hides included. Returns { isolated, hidden }.",
    input: z.object({
      ids: z.array(z.string()).min(1).optional(),
      on: z.boolean().optional(),
    }),
    risk: 'read',
    unavailable: noLevel,
    run: ({ ids, on }) => {
      const held = useEditorStore.getState().isolation
      const level = requireLevel()
      const next =
        on === false
          ? NOTHING_ISOLATED
          : on === true
            ? isolationFor(level, actorsAsked(ids, 'isolate'), held)
            : toggledIsolation(held, level, isolating(held) ? [] : actorsAsked(ids, 'isolate'))
      useEditorStore.setState({ isolation: next })
      return report()
    },
  }),
  defineAction({
    name: 'viewport.showAll',
    title: 'actions.viewport.showAll',
    description:
      'Gives back every actor viewport.hide and viewport.isolate took off the editor viewport (the Show all command). Actors the scene document itself declares hidden (visible: false) stay hidden. Returns { isolated, hidden }.',
    input: z.object({}),
    risk: 'read',
    unavailable: noLevel,
    run: () => {
      useEditorStore.setState({ isolation: NOTHING_ISOLATED })
      return report()
    },
  }),
  defineAction({
    name: 'viewport.setGameView',
    title: 'actions.viewport.setGameView',
    description:
      "Game view: the editor viewport shows the level as the game will, without the grid, the bodies of lamps, cameras and player starts, the volumes, the selection outline or the transform handles, and streamed at the game's loading distances — outside it, the edit view loads farther as its camera backs away, so a scene zoomed out shows whole. on: true or false, absent toggles. Kept for the visit. Returns { gameView }.",
    input: z.object({ on: z.boolean().optional() }),
    risk: 'read',
    run: ({ on }) => {
      useEditorStore.setState(state => ({ gameView: on ?? !state.gameView }))
      return { gameView: useEditorStore.getState().gameView }
    },
  }),
  defineAction({
    name: 'viewport.showHlodLevel',
    title: 'actions.viewport.showHlodLevel',
    description:
      "Shows one HLOD stage in the editor viewport, whatever the distance — what the eye of a stage in Details › HLOD does. Without actor (the scene's eyes), wherever the view reaches: level 0 the objects themselves, n (1 to 255) the stand-ins of HLOD level n alone; a model with no level n draws none of its streamed parts. Before the scene's HLOD is built (level.buildHlod) the engine draws the stand-ins of one model, the first loaded with HLOD; once built, those of the whole scene. With actor (a model actor's eyes): that actor's stand-in alone, on the cell of the built scene that holds it at that level (0 its objects as they are) — every other streamed cell drawing nothing meanwhile, the objects in no cell still drawn; the stand-ins of buildings sharing a cell are merged, so its neighbours in that cell show with it. It needs the scene's HLOD built and up to date: standIn says whether the built scene holds the actor at that level now. -1 gives each level back its distance, as the game does. stage: the stage row that asks (0 the objects, n + 1 HLOD level n — « Grouped » is level 0, drawn as the objects), the one eye lit; by default the level's own row. A way of looking: the scene and the project are not changed, and it is let go when a scene opens or a game starts. Returns { hlodLevel, stage, actor, standIn }.",
    input: z.object({
      level: z.number().int().min(-1).max(255),
      stage: z.number().int().min(0).max(256).optional(),
      actor: z.string().min(1).optional().describe('A model actor id (level.get lists them)'),
    }),
    risk: 'read',
    run: async ({ level, stage, actor }) => {
      if (level < 0) {
        useEditorStore.setState({ hlodView: NO_HLOD_VIEW })
        return { hlodLevel: -1, stage: null, actor: null, standIn: null }
      }
      if (stage !== undefined && Math.max(0, stage - 1) !== level)
        throw new Error(`Stage ${stage} shows level ${Math.max(0, stage - 1)}, not ${level}`)
      if (actor !== undefined && actorById(requireLevel(), actor)?.kind !== 'model')
        throw new Error(`${actor} is no model actor of the open scene: only a model has stand-ins`)
      const view = { level, stage: stage ?? (level === 0 ? 0 : level + 1), actor: actor ?? null }
      useEditorStore.setState({ hlodView: view })
      const levels = actor === undefined ? null : await currentViewport()?.hlodLevelsOf(actor)
      return {
        hlodLevel: level,
        stage: view.stage,
        actor: view.actor,
        standIn: levels ? levels.includes(level) : null,
      }
    },
  }),
  defineAction({
    name: 'viewport.setProjection',
    title: 'actions.viewport.setProjection',
    description:
      "AI Desktop Studio's Projection (O): the level viewport draws in perspective, where receding lines converge, or orthographic, where parallels stay parallel — to judge an alignment by eye. The switch keeps the view where it stands: the same place, the same direction, as wide at the orbit target. Orthographic, the drags orbit, pan and zoom it as the quad layout's views. projection: 'perspective' or 'orthographic', absent toggles. Kept for the visit. Returns { projection }.",
    input: z.object({ projection: z.enum(['perspective', 'orthographic']).optional() }),
    risk: 'read',
    run: ({ projection }) => {
      useEditorStore.setState(state => ({
        projection:
          projection ?? (state.projection === 'perspective' ? 'orthographic' : 'perspective'),
      }))
      return { projection: useEditorStore.getState().projection }
    },
  }),
  defineAction({
    name: 'viewport.setShowFlags',
    title: 'actions.viewport.setShowFlags',
    description:
      'The show flags of the editor viewport, each true (shown) or false: icons, volumes, bounds, fog, postProcess, axes (the corner readout of each view: world axes, camera position, yaw and pitch). Fields left out keep their value; the grid and the engine statistics are viewport.setTool { grid } and the View menu. Changes only what the editor draws, never the level or the game. Kept for the visit. Returns every flag.',
    input: ShowFlagsInput,
    risk: 'read',
    // A flag of a module switched off (the fog, the sky's) is refused, as its menu row is gone.
    module: patch =>
      SHOW_FLAGS.flatMap(flag => (patch[flag] === undefined ? [] : [SHOW_FLAG_MODULES[flag]])),
    run: patch => {
      useEditorStore.setState(state => ({ showFlags: { ...state.showFlags, ...patch } }))
      return useEditorStore.getState().showFlags
    },
  }),
  defineAction({
    name: 'viewport.setSurfaceSnap',
    title: 'actions.viewport.setSurfaceSnap',
    description:
      "AI Desktop Studio's surface snap: while the move handles drag, what they carry is dropped onto the first surface below it, so a prop slides along the floor, the terrain or a table. on arms or disarms it (for the visit; the same switch as viewport.setTool { snaps: { surface } }); align lays it along the slope it meets (else it stays upright and only drops); offset is the metres it floats above the surface, 0 to 1. align and offset are kept in this browser for every project. Returns the state now in force.",
    input: z.object({
      on: z.boolean().optional(),
      align: z.boolean().optional(),
      offset: z.number().min(SURFACE_OFFSET.min).max(SURFACE_OFFSET.max).optional(),
    }),
    risk: 'read',
    run: async ({ on, align, offset }) => {
      if (on !== undefined) useEditorStore.setState(state => kindSnap(state, 'surface', on))
      if (align !== undefined || offset !== undefined)
        await useSettings.getState().write({
          three: {
            ...(align !== undefined && { snapSurfaceAlign: align }),
            ...(offset !== undefined && { snapSurfaceOffset: offset }),
          },
        })
      const { snapping, snaps } = useEditorStore.getState()
      const { snapSurfaceAlign, snapSurfaceOffset } = useSettings.getState().settings.three
      return { on: snapping && snaps.surface, align: snapSurfaceAlign, offset: snapSurfaceOffset }
    },
  }),
  defineAction({
    name: 'viewport.setLens',
    title: 'actions.viewport.setLens',
    description:
      "The editor camera's lens: fov, the vertical field of view in degrees (5 to 170), and near, the near clip plane in metres (0.01 to 10) — what is closer is not drawn. null gives a field back to the engine's own. Kept for the visit, never in the level. Returns the lens now drawn.",
    input: z.object({
      fov: z.number().min(LENS_FOV.min).max(LENS_FOV.max).nullable().optional(),
      near: z.number().min(LENS_NEAR.min).max(LENS_NEAR.max).nullable().optional(),
    }),
    risk: 'read',
    unavailable: noViewport,
    run: async ({ fov, near }) => {
      useEditorStore.setState(state => ({
        lens: {
          fov: fov === undefined ? state.lens.fov : fov,
          near: near === undefined ? state.lens.near : near,
        },
      }))
      return (await requireViewport()).lens()
    },
  }),
  defineAction({
    name: 'viewport.setImmersive',
    title: 'actions.viewport.setImmersive',
    description:
      'Immersive view: the level viewport fills the whole editor window, its tool column and snap bar with it, every panel and the menu bar out of sight. on: true or false, absent toggles. Kept for the visit. Returns { immersive }.',
    input: z.object({ on: z.boolean().optional() }),
    risk: 'read',
    unavailable: noViewport,
    run: ({ on }) => {
      useEditorStore.setState(state => ({ immersive: on ?? !state.immersive }))
      return { immersive: useEditorStore.getState().immersive }
    },
  }),
  defineAction({
    name: 'viewport.follow',
    title: 'actions.viewport.follow',
    description:
      "AI Desktop Studio's « Suivre la sélection » (⇧F): frames the selection and keeps it framed — whatever moves takes the camera along, at the angle and distance already chosen; another selection is followed from where the view stands. on: true or false, absent toggles. Changes no document. Returns { following }.",
    input: z.object({ on: z.boolean().optional() }),
    risk: 'read',
    unavailable: () =>
      noViewport() ??
      (useLevelStore.getState().selection.length === 0 && !useEditorStore.getState().following
        ? 'Nothing selected to follow'
        : null),
    run: ({ on }) => {
      useEditorStore.setState(state => ({ following: on ?? !state.following }))
      return { following: useEditorStore.getState().following }
    },
  }),
  defineAction({
    name: 'viewport.pilot',
    title: 'actions.viewport.pilot',
    description:
      'Pilot an actor / eject (⇧⌘P): the editor camera jumps to an actor (id, default the last selected), looking the way its -Z faces, and from then on the actor goes wherever the camera is flown or orbited — a camera or a lamp aimed by eye. The whole flight is one undo step. id null ejects; absent toggles between piloting the selection and ejecting. Returns { piloting }.',
    input: z.object({ id: z.string().nullable().optional() }),
    risk: 'edit',
    unavailable: noViewportEdit,
    run: ({ id }) => {
      const current = useEditorStore.getState().piloting
      const anchor = useLevelStore.getState().selection.at(-1) ?? null
      const next = id === undefined ? (current ? null : anchor) : id
      if (next !== null && !actorById(requireLevel(), next))
        throw new Error(next ? `No actor with id ${next}` : 'Select an actor to pilot')
      useEditorStore.setState({ piloting: next })
      return { piloting: next }
    },
  }),
  defineAction({
    name: 'viewport.snapToView',
    title: 'actions.viewport.snapToView',
    description:
      'Puts actors (ids, default the selection) where the editor camera stands, turned the way it looks (their -Z along the view), as a camera or a lamp is set from what one sees. One undo step. Returns the new transforms.',
    input: z.object({ ids: z.array(z.string()).min(1).optional() }),
    risk: 'edit',
    unavailable: noViewportEdit,
    run: async ({ ids }) => {
      const roots = topmost(requireLevel(), actorsAsked(ids, 'move to the camera'))
      const within = editContext()
      const moves = (await requireViewport()).cameraMoves(roots)
      if (moves.size > 0)
        within(() =>
          editLevel(`toView:${[...moves.keys()].join(',')}`, level => setTransforms(level, moves)),
        )
      return Object.fromEntries(moves)
    },
  }),
  defineAction({
    name: 'viewport.setMaximized',
    title: 'actions.viewport.setMaximized',
    description:
      'Maximize the viewport (⇧Space): every dock zone around the document area is put away, so the viewport takes the room while the header, the rails and the status bar stay; the panels come back as they were. on: true or false, absent toggles. viewport.setImmersive goes further, over the whole window. Returns { maximized }.',
    input: z.object({ on: z.boolean().optional() }),
    risk: 'read',
    run: ({ on }) => ({ maximized: setMaximized(on ?? !isMaximized()) }),
  }),
  defineAction({
    name: 'viewport.snapToFloor',
    title: 'actions.viewport.snapToFloor',
    description:
      'Snap to floor (End): drops actors (ids, default the selection) straight down until they rest on what is under them in the viewport — another actor, a terrain —, a mesh, model, group or volume by its lowest point, any other actor by its origin. An actor with nothing under it stays. One undo step. Returns the actors that moved, with their new transforms.',
    input: z.object({ ids: z.array(z.string()).min(1).optional() }),
    risk: 'edit',
    unavailable: noViewportEdit,
    run: async ({ ids }) => {
      const roots = topmost(requireLevel(), actorsAsked(ids, 'snap to the floor'))
      const moves = await (await requireViewport()).floorMoves(roots)
      if (moves.size > 0)
        editLevel(`floor:${[...moves.keys()].join(',')}`, level => setTransforms(level, moves))
      return Object.fromEntries(moves)
    },
  }),
  defineAction({
    name: 'viewport.captureReflections',
    title: 'actions.viewport.captureReflections',
    description:
      'Captures the reflections of the scene\'s Cube Captures again (ids, default every one of the scene), as the Capture button of Details does. The engine captures them on its own when the scene opens and changes: this asks for it at once. The scene document is not changed. The old reflections stay on screen until the new ones are whole, a few frames later. Returns { captured, skipped: [{ id, why }] }: why is "hidden" (it, or a parent, is hidden in the scene or from the view: viewport.showAll) or "dark" (its brightness is 0). Refused when all are skipped, and while the setting cubeCaptures is off (engine.setSettings { "values": { "cubeCaptures": true } }).',
    input: z.object({ ids: z.array(z.string()).min(1).optional() }),
    risk: 'read',
    module: 'cubeCaptures',
    unavailable: noViewportEdit,
    run: async ({ ids }) => {
      const level = requireLevel()
      const captures = level.actors.flatMap(one => (one.kind === 'cubeCapture' ? [one.id] : []))
      const asked = ids ? actorsAsked(ids, 'capture') : captures
      const other = asked.find(id => !captures.includes(id))
      if (other)
        throw new Error(
          `${other} is not a Cube Capture. level.find { kind: "cubeCapture" } lists them.`,
        )
      if (asked.length === 0)
        throw new Error(
          'The scene has no Cube Capture: place one with level.addActor { kind: "cubeCapture" }',
        )
      const { setting } = settingFacts(await loadEngineSchema(), {
        project: useProjectStore.getState().project,
        level,
        staged: {},
        hardwareGroups: null,
        lines: {},
        editor: {},
      })
      if (setting('cubeCaptures') === false)
        throw new Error(
          'The engine setting cubeCaptures is off: nothing is captured. Turn it on with engine.setSettings { "values": { "cubeCaptures": true } }',
        )
      const view = await requireViewport()
      const actors = actorsById(level)
      const { isolation } = useEditorStore.getState()
      const waits = new Map(
        asked.map(id => {
          const actor = actors.get(id)
          return [id, actor?.kind === 'cubeCapture' && captureWait(actor, actors, isolation)]
        }),
      )
      const captured = view.captureReflections(asked.filter(id => !waits.get(id)))
      // One the scene shows and the view did not capture is hidden there: a sequence's track.
      const skipped = asked.flatMap(id =>
        captured.includes(id) ? [] : [{ id, why: waits.get(id) || 'hidden' }],
      )
      if (captured.length === 0)
        throw new RefusalForPerson(
          `Nothing was captured: ${skipped.map(({ id, why }) => `${id} is ${why}`).join(', ')}. Show it, its parents too (level.updateActor, viewport.showAll), and give it a brightness above 0`,
          [i18n.t('details.cubeCapture.nothing')],
        )
      return { captured, skipped }
    },
  }),
]
