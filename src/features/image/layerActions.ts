import { z } from 'zod'
import { defined } from '@shared/guards'
import { clamp } from '@shared/numeric'
import { DEG } from '@shared/vec3'
import { BLEND_MODES } from '@shared/domain/canvasBlend'
import type { Command } from '@/core/history'
import { defineAction, type ActionDef } from '@/core/actions/registry'
import {
  allLayers,
  folds,
  isGroup,
  parentIdOf,
  pixelLayer,
  type CanvasState,
  type Layer,
  type Transform,
} from '@/engines/canvas/canvasState'
import {
  addLayer,
  groupLayers,
  moveBlock,
  renameLayer,
  setLayerBlend,
  setLayerClipped,
  setLayerFillOpacity,
  setLayerLocks,
  setLayerOpacity,
  setLayerTransform,
  setLayerVisible,
  ungroupLayer,
} from '@/engines/canvas/commands'
import {
  duplicateKeeping,
  flattenKeeping,
  mergeDownKeeping,
  mergeLayersKeeping,
  removeLayerKeeping,
} from '@/engines/canvas/commandsSurfaces'
import { applySelection, deselectAll, rangeBetween } from '@/helpers/selection'
import { newId } from '@/helpers/ids'
import { i18n } from '@/i18n/i18n'
import { foldCanvasLayers } from '@/stores/canvases'
import { noProject } from '@/stores/project'
import {
  editing,
  engineOf,
  LAYER_ID,
  layerOf,
  layersOf,
  namedLayers,
  operands,
  pickedOf,
  pickLayers,
  report,
  SOME_LAYERS,
  stackOf,
  together,
  withPath,
} from './actionSupport'
import { flatLayerName } from './imageFiles'
import { layerNodes, levelIndexOf, levelSize } from './layerNodes'
import { blendRefusal, cleared, namesOf, throwRefusal } from './layerRules'
import { FLOAT_BLENDS } from '@/engines/canvas/floatRules'

/**
 * The Layers panel as agents drive it — ADS's layer stack: add, delete, duplicate, rename,
 * reorder, show, lock, fade, blend, group, merge down and flatten. Each one is ONE undo step of the
 * picture, and the panel's buttons call these very actions.
 */

/**
 * Where a step sends a layer standing at `now` of a level whose top place, once it has left it, is
 * `last`. Within its own level, up and down move it one place; from another level (`now` null) it
 * has no place there to step from, so up and top land it on top, down and bottom at the bottom.
 */
function steppedIndex(
  now: number | null,
  last: number,
  step: 'up' | 'down' | 'top' | 'bottom',
): number {
  const rising = step === 'up' || step === 'top'
  if (now === null || step === 'top' || step === 'bottom') return rising ? last : 0
  return clamp(now + (rising ? 1 : -1), 0, last)
}

/** Where several layers would sit already, as one block at `index` of the level `parentId`. */
function blockAt(
  state: CanvasState,
  layers: readonly Layer[],
  parentId: string | null,
  index: number,
): boolean {
  const places = layers.map(layer => levelIndexOf(state, layer.id, parentId))
  const first = places[0]
  return (
    first !== null &&
    first !== undefined &&
    first === index &&
    places.every((place, step) => place === first + step)
  )
}

const SET_LAYER = withPath({
  layerId: LAYER_ID,
  layerIds: SOME_LAYERS.layerIds,
  visible: z.boolean().optional(),
  opacity: z.number().min(0).max(1).optional(),
  fillOpacity: z.number().min(0).max(1).optional(),
  blend: z.enum(BLEND_MODES).optional(),
  clipped: z.boolean().optional(),
  locked: z
    .object({ pixels: z.boolean(), position: z.boolean(), alpha: z.boolean() })
    .partial()
    .optional()
    .describe(
      'pixels: nothing paints on it; position: nothing moves it; alpha (lock transparent pixels): every tool that writes pixels — brush, pencil, eraser, bucket, gradient, clone stamp, healing brushes, blur, sharpen, by hand or by call — changes only the colour where the layer has something, each pixel keeping its alpha; the eraser and a clear lay the background colour there',
    ),
  x: z.number().optional(),
  y: z.number().optional(),
  rotation: z.number().optional().describe('Degrees'),
  scaleX: z.number().optional(),
  scaleY: z.number().optional(),
})

/** The fields of `image.setLayer`, each a command of its own, run together as one step. */
function layerChanges(
  layer: Layer,
  given: Omit<z.infer<typeof SET_LAYER>, 'path' | 'layerId' | 'layerIds'>,
): Command<CanvasState>[] {
  const { id } = layer
  const parts: Command<CanvasState>[] = []
  if (given.visible !== undefined) parts.push(setLayerVisible(id, given.visible))
  if (given.opacity !== undefined) parts.push(setLayerOpacity(id, given.opacity))
  if (given.fillOpacity !== undefined) parts.push(setLayerFillOpacity(id, given.fillOpacity))
  if (given.blend !== undefined) parts.push(setLayerBlend(id, given.blend))
  if (given.clipped !== undefined) parts.push(setLayerClipped(id, given.clipped))
  if (given.locked) parts.push(setLayerLocks(id, { ...layer.locked, ...given.locked }))
  const { x, y, rotation, scaleX, scaleY } = given
  const moved: Partial<Transform> = defined({
    x,
    y,
    rotation: rotation === undefined ? undefined : rotation * DEG,
    scaleX,
    scaleY,
  })
  if (Object.keys(moved).length > 0)
    parts.push(setLayerTransform(id, { ...layer.transform, ...moved }))
  return parts
}

/** What `image.addLayer` answers an agent still passing `adjustment`, which it no longer takes. */
const staleAdjustment = (issue: z.core.$ZodRawIssue): string | undefined =>
  issue.code === 'unrecognized_keys' && issue.keys.includes('adjustment')
    ? 'image.addLayer adds a pixel layer only: a grading is an adjustment a layer carries — call image.addAdjustment with its layerId and kind'
    : undefined

export const LAYER_ACTIONS: ActionDef[] = [
  defineAction({
    name: 'image.addLayer',
    title: 'actions.image.addLayer',
    description:
      'Adds a transparent pixel layer to a picture, just above the active one (or above), and makes it the active layer — a grading is an adjustment a layer carries, image.addAdjustment’s. One undo step. Returns its id and what image.get returns.',
    // Strict: it once took `adjustment`, and an agent that still passes it must learn where it
    // went.
    input: z.strictObject(
      withPath({
        name: z.string().min(1).optional().describe('Default « Layer n »'),
        above: z
          .string()
          .optional()
          .describe('The id of the layer it goes above. Default the active one'),
      }).shape,
      { error: staleAdjustment },
    ),
    risk: 'edit',
    unavailable: noProject,
    run: async ({ path, name, above }) => {
      const edit = await editing(path)
      const state = edit.stack()
      const id = newId()
      const count = allLayers(state.layers).filter(layer => !isGroup(layer)).length + 1
      const layer = pixelLayer(id, name ?? i18n.t('layers.untitled', { n: count }))
      edit.step(() => addLayer(layer, above), 'The layer could not be added')
      return { layerId: id, ...(await report(edit.at())) }
    },
  }),
  defineAction({
    name: 'image.removeLayer',
    title: 'actions.image.removeLayer',
    description:
      'Deletes layers of a picture — a group with everything in it — by default the selected ones: never the last layer with pixels. ⌘Z gives them back with their pixels. One undo step.',
    input: withPath(SOME_LAYERS),
    risk: 'edit',
    unavailable: noProject,
    run: async ({ path, layerId, layerIds }) => {
      const edit = await editing(path)
      const layers = operands('remove', edit.at(), layerId, layerIds)
      edit.step(
        () =>
          together(
            'layer:remove',
            layers,
            layers.map(layer => removeLayerKeeping(layer.id, edit.port)),
          ),
        `${namesOf(layers)} could not be deleted`,
      )
      return report(edit.at())
    },
  }),
  defineAction({
    name: 'image.duplicateLayer',
    title: 'actions.image.duplicateLayer',
    description:
      'Copies layers of a picture, by default the selected ones, each just above itself, pixels included (a group with copies of everything in it); the copies become the selected layers, the topmost one active. One undo step. Returns the copies’ ids.',
    input: withPath({
      ...SOME_LAYERS,
      name: z.string().min(1).optional().describe('One layer’s copy only. Default « <name> copy »'),
    }),
    risk: 'edit',
    unavailable: noProject,
    run: async ({ path, layerId, layerIds, name }) => {
      const edit = await editing(path)
      const layers = operands('duplicate', edit.at(), layerId, layerIds)
      if (name !== undefined && layers.length > 1)
        throw new Error('name names one copy: duplicate one layer to name its copy')
      // Bottom first, so the last copy made — the one armed — is the topmost.
      const copies = layers.map(layer => ({
        source: layer.id,
        id: newId(),
        name: name ?? i18n.t('layers.copyName', { name: layer.name }),
      }))
      edit.step(
        () =>
          together(
            'layer:duplicate',
            layers,
            copies.map(copy => duplicateKeeping(copy.source, copy.id, copy.name, newId, edit.port)),
          ),
        `${namesOf(layers)} could not be duplicated`,
      )
      const ids = copies.map(copy => copy.id)
      pickLayers(edit.at(), ids)
      return { layerId: ids.at(-1), layerIds: ids, ...(await report(edit.at())) }
    },
  }),
  defineAction({
    name: 'image.renameLayer',
    title: 'actions.image.renameLayer',
    description: 'Renames a layer of a picture. One undo step.',
    input: withPath({ layerId: LAYER_ID, name: z.string().min(1) }),
    risk: 'edit',
    unavailable: noProject,
    run: async ({ path, layerId, name }) => {
      const edit = await editing(path)
      const chosen = edit.at()
      const layer = layerOf(chosen, layerId)
      if (layer.name === name) return report(edit.at())
      edit.step(() => renameLayer(layer.id, name), `${layer.name} could not be renamed`)
      return report(edit.at())
    },
  }),
  defineAction({
    name: 'image.moveLayer',
    title: 'actions.image.moveLayer',
    description:
      'Moves a layer in the stack of a picture: a step (up, down, top, bottom of its level), or a place — parentId the group it goes into (null: the top level) and index its position there, 0 the bottom, counted once it has left its old place (an index past the top is the top). Into another level, up and top land it on top of that level, down and bottom at its bottom; with parentId and no step or index, on top. layerIds moves several as one block, in the order they are drawn, to parentId (default the topmost one’s level) and index (default the top), counted once they have all left it. A group cannot go into itself. One undo step.',
    input: withPath({
      layerId: LAYER_ID,
      layerIds: SOME_LAYERS.layerIds,
      step: z.enum(['up', 'down', 'top', 'bottom']).optional(),
      parentId: z.string().nullable().optional(),
      index: z.number().int().min(0).optional(),
    }),
    risk: 'edit',
    unavailable: noProject,
    run: async ({ path, layerId, layerIds, step: towards, parentId, index }) => {
      const edit = await editing(path)
      const chosen = edit.at()
      const state = edit.stack()
      if (layerIds !== undefined && towards !== undefined)
        throw new Error('step moves one layer: place several with parentId and index')
      const layers =
        layerIds === undefined ? [layerOf(chosen, layerId)] : layersOf(chosen, layerId, layerIds)
      const top = layers.at(-1)
      if (!top) throw new Error('layerIds names no layer of the picture')
      const parent = parentId === undefined ? parentIdOf(state, top.id) : parentId
      // The top place of the level once they have left it; an index past it is the top, clamped
      // first so « already there » is seen.
      const room =
        levelSize(state, parent) -
        layers.filter(layer => levelIndexOf(state, layer.id, parent) !== null).length
      const at =
        index === undefined
          ? steppedIndex(
              levelIndexOf(state, top.id, parent),
              room,
              towards ?? (parentId === undefined && layerIds === undefined ? 'up' : 'top'),
            )
          : Math.min(index, room)
      // Already standing so: a step that would change nothing is not pushed.
      if (blockAt(state, layers, parent, at)) return report(edit.at())
      edit.step(
        () =>
          moveBlock(
            layers.map(layer => layer.id),
            parent,
            at,
          ),
        `${namesOf(layers)} cannot go there: a group does not go into itself, and parentId must name a group`,
      )
      return report(edit.at())
    },
  }),
  defineAction({
    name: 'image.setLayer',
    title: 'actions.image.setLayer',
    description: `Sets what a layer of a picture is: shown or hidden (visible), its opacity and fill opacity (0 to 1), its blend mode (${BLEND_MODES.join(', ')}; on a float picture — a .hdr, a .exr — only ${FLOAT_BLENDS.join(', ')}, the others reading tones between 0 and 1), clipped to the layer under it, its locks (pixels: no paint; position: no move; alpha: transparency kept), its place (x, y in picture pixels, rotation in degrees, scaleX, scaleY). An adjustment layer’s settings are image.setAdjustment’s. What is left out is kept. With layerIds, every field given is set on each of them. Every field given is ONE undo step together.`,
    input: SET_LAYER,
    risk: 'edit',
    unavailable: noProject,
    run: async ({ path, layerId, layerIds, ...given }) => {
      const edit = await editing(path)
      const chosen = edit.at()
      // Each one named, a group and a layer inside it alike: hiding both is what was asked. Left
      // out, the active layer — what Details shows — never the whole pick.
      const layers = layerIds ? namedLayers(chosen, layerId, layerIds) : [layerOf(chosen, layerId)]
      if (given.blend !== undefined)
        throwRefusal(
          blendRefusal(edit.stack(), given.blend),
          layers.length === 1 ? (layers[0] ?? null) : layers,
        )
      const parts = layers.flatMap(layer => layerChanges(layer, given))
      if (parts.length === 0) return report(edit.at())
      // One part keeps its own id, so a slider dragged through this action merges its steps.
      const command = together('layer:set', layers, parts)
      edit.step(() => command, `${namesOf(layers)} already is so`)
      return report(edit.at())
    },
  }),
  defineAction({
    name: 'image.selectLayers',
    title: 'actions.image.selectLayers',
    description:
      'Chooses the selected layers of a picture — the active one, which the brush, the fill and Details act on, is the last — as a click, ⌘-click and ⇧-click do in the Layers panel: replace (these, the last one active), add (these too, the last one active), remove (these no longer; the last one left becomes active), range (from the active layer to the first one named, as the panel lists them), all (every layer, the active one kept). Deleting, duplicating, grouping, ungrouping, merging and nudging act on the selected layers; Details sets opacity and blend on all of them. Not an undo step.',
    input: withPath({
      layerIds: z.array(z.string()).optional().describe('Left out only with mode all'),
      mode: z
        .enum(['replace', 'add', 'remove', 'range', 'all'])
        .optional()
        .describe('Default replace'),
    }),
    risk: 'read',
    unavailable: noProject,
    run: async ({ path, layerIds = [], mode = 'replace' }) => {
      const chosen = (await engineOf(path)).at()
      const state = stackOf(chosen)
      const named = layerIds.map(id => layerOf(chosen, id).id)
      if (named.length === 0 && mode !== 'all')
        throw new Error(
          `layerIds names the layers to ${mode === 'remove' ? 'leave out' : 'select'}`,
        )
      const picked = pickedOf(chosen)
      const listed = layerNodes(state.layers).map(node => node.id)
      const active = state.activeLayerId ?? undefined
      const next =
        mode === 'all'
          ? [...listed.filter(id => id !== active), ...(active ? [active] : [])]
          : mode === 'range'
            ? rangeBetween(listed, active, named[0] ?? '')
            : mode === 'remove'
              ? deselectAll(picked, new Set(named))
              : mode === 'add'
                ? [...picked.filter(id => !named.includes(id)), ...named]
                : applySelection(picked, named, 'replace')
      if (next.length === 0)
        throw new Error(
          'A picture keeps one layer active: select another before leaving this one out',
        )
      pickLayers(chosen, next)
      return report(chosen)
    },
  }),
  defineAction({
    name: 'image.foldLayer',
    title: 'actions.image.foldLayer',
    description:
      'Folds a group of a picture in the Layers panel, hiding its layers, adjustments and styles from the list, or a layer’s adjustments and styles, or opens them (collapsed: false) — what its arrow does. all true, without layerId: every group and every layer with adjustments or styles at once — the panel’s Fold all / Unfold all; those already so are left alone, and a picture where none folds is refused. Nothing drawn changes: what is folded still shows on the picture. image.get says whether each is folded (collapsed). Not an undo step.',
    input: withPath({
      layerId: LAYER_ID,
      collapsed: z.boolean(),
      all: z.boolean().optional().describe('true: every layer that folds, at once'),
    }).refine(input => !(input.all && input.layerId !== undefined), {
      message: 'Give layerId, or all: true, not both: all folds every layer that folds',
    }),
    risk: 'read',
    unavailable: noProject,
    run: async ({ path, layerId, collapsed, all }) => {
      const chosen = (await engineOf(path)).at()
      const one = all ? null : layerOf(chosen, layerId)
      const layers = one ? [one] : allLayers(stackOf(chosen).layers)
      // The panel greys its Fold all then, and its tooltip says the same.
      throwRefusal(layers.some(folds) ? null : 'nothingFolds', one)
      foldCanvasLayers(
        chosen,
        layers.map(layer => layer.id),
        collapsed,
      )
      return report(chosen)
    },
  }),
  defineAction({
    name: 'image.mergeDown',
    title: 'actions.image.mergeDown',
    description:
      'Merges layers of a picture (⌘E), by default the selected ones. One layer goes into the layer just under it at its level, which keeps its name. Several become one where the topmost of them stood, under its name — as they were seen, each drawn over those under it. A hidden layer never goes into a merge: picked with others, it stays where it is, as it is. Groups and adjustment layers do not merge. ⌘Z separates them again, pixels included. One undo step.',
    input: withPath(SOME_LAYERS),
    risk: 'edit',
    unavailable: noProject,
    run: async ({ path, layerId, layerIds }) => {
      const edit = await editing(path)
      const layers = operands('mergeDown', edit.at(), layerId, layerIds)
      const [only] = layers
      edit.step(
        () =>
          only && layers.length === 1
            ? mergeDownKeeping(only.id, edit.port)
            : mergeLayersKeeping(
                layers.map(layer => layer.id),
                edit.port,
              ),
        // Its rules were read above (`operands`): what is left is the engine's own readiness.
        `${namesOf(layers)} could not be merged: their pixels were not all up in the picture’s tab yet — try again in a moment`,
      )
      return report(edit.at())
    },
  }),
  defineAction({
    name: 'image.flatten',
    title: 'actions.image.flatten',
    description:
      'Flattens a picture: every layer composed into one, as it is seen (hidden layers are dropped). ⌘Z gives every layer back. One undo step.',
    input: withPath({}),
    risk: 'edit',
    unavailable: noProject,
    run: async ({ path }) => {
      const edit = await editing(path)
      const chosen = edit.at()
      cleared('flatten', chosen, edit.stack())
      const id = newId()
      // Named as reading its file names it: a flattened picture saves without an `.ora`.
      const name = flatLayerName(chosen)
      edit.step(() => flattenKeeping(id, name, edit.port), 'The picture could not be flattened')
      return { layerId: id, ...(await report(edit.at())) }
    },
  }),
  defineAction({
    name: 'image.groupLayers',
    title: 'actions.image.groupLayers',
    description:
      'Puts layers of a picture, by default the selected ones, into one new group where the topmost of them stood, wherever each one was (⌘G). One undo step. Returns the group’s id.',
    input: withPath(SOME_LAYERS),
    risk: 'edit',
    unavailable: noProject,
    run: async ({ path, layerId, layerIds }) => {
      const edit = await editing(path)
      const layers = operands('group', edit.at(), layerId, layerIds)
      const groupId = newId()
      edit.step(
        () =>
          groupLayers(
            layers.map(layer => layer.id),
            groupId,
            i18n.t('layers.groupName'),
          ),
        `${namesOf(layers)} could not be grouped`,
      )
      return { layerId: groupId, ...(await report(edit.at())) }
    },
  }),
  defineAction({
    name: 'image.ungroupLayer',
    title: 'actions.image.ungroupLayer',
    description:
      'Takes the layers of groups of a picture, by default the selected ones, out where each group stood, and removes the groups (⇧⌘G). Every group named comes apart, one inside another too; a layer named inside a group named comes out with it, any other must be a group. One undo step.',
    input: withPath(SOME_LAYERS),
    risk: 'edit',
    unavailable: noProject,
    run: async ({ path, layerId, layerIds }) => {
      const edit = await editing(path)
      const layers = operands('ungroup', edit.at(), layerId, layerIds)
      edit.step(
        () =>
          together(
            'layer:ungroup',
            layers,
            layers.map(layer => ungroupLayer(layer.id)),
          ),
        `${namesOf(layers)} could not be ungrouped`,
      )
      return report(edit.at())
    },
  }),
]
