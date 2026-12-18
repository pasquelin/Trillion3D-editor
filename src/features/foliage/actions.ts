import { z } from 'zod'
import { GRASS_MODEL_DENSITY_MOST } from '#engine/packages/sdk-browser/src/modules/terrain/grass/varietyDefaults.ts'
import { folderField } from '@shared/domain/folderRole'
import { templateStem, UNNAMED } from '@/features/library/templateWords'
import { defined } from '@shared/guards'
import { TO_DEGREES } from '@shared/vec3'
import {
  defineAction,
  editContext,
  ofModule,
  runPart,
  type ActionDef,
} from '@/core/actions/registry'
import { newId } from '@/model/factory'
import { FOLIAGE_MODE } from '@/model/foliageModule'
import { sceneBuilt } from '@/model/sceneBuilt'
import { Vec3 } from '@/model/level'
import {
  DensityFalloff,
  FoliageInstanceSettings,
  FoliagePainting,
  FoliagePlacement,
  FoliageProcedural,
  GrassBladesVariety,
  GrassModelVariety,
  ProceduralSurfaces,
  type FoliageType,
} from '@/model/foliage'
import {
  addFoliageBlocking,
  addFoliageType,
  addFoliageVolume,
  addGrassType,
  foliageBlockingOf,
  patchFoliageBlocking,
  removeFoliageBlocking,
  grassTypeOf,
  patchGrassType,
  removeGrassType,
  foliageOf,
  foliageTypeOf,
  foliageVolumeOf,
  nextVolumeTag,
  patchFoliageType,
  patchFoliageVolume,
  removeFoliageType,
  removeFoliageVolume,
} from '@/model/foliageEdits'
import { BrushPath, GroundMaterialChannel, Point, Size, XZ } from '@/model/world'
import { isCompiledManifest, modelNameOf } from '@/model/compiledModel'
import { editLevel, noLevel, noLevelOpen, requireLevel, useLevelStore } from '@/stores/level'
import {
  FOLIAGE_TYPE_EXTENSION,
  foliageTypeAssetText,
  foliageTypeNameOf,
  isFoliageTypePath,
  parseFoliageTypeAsset,
  type SharedSettings,
} from '@/model/foliageAsset'
import { createFromTemplate, writeText } from '@/project/createFromTemplate'
import { useEditorStore } from '@/stores/editor'
import { noProject, projectFs } from '@/stores/project'
import { readText } from '@/vfs/types'
import { noteFoliageAsset } from './foliageAssetSync'
import { FOLIAGE_TEMPLATES, FoliageTemplate, templateSettings } from './foliageTemplates'
import { dabsOf, type XZ as GroundXZ } from '@/engine/brushStroke'
import { requireFoliageView } from '@/engine/foliageViewRegistry'
import { projectModules } from '@/engine/openProjectModules'
import {
  DEFAULT_SURFACES,
  FOLIAGE_BRUSH,
  foliageBlockingVolume,
  foliageType,
  foliageVolume,
  bladesVariety,
  grassType,
  grassVariety,
} from './foliageDefaults'
import { eachInstance, instanceCount } from '@/model/foliageInstances'
import type { StrokeInput, StrokeTool } from './foliageOps'
import {
  fieldsOff,
  FOLIAGE_MODULES,
  FoliageTool,
  groundJudgedModules,
  modulesWritten,
  ReapplyFlag,
  SinglePlacement,
  selectedCount,
  useFoliageStore,
} from './foliageStore'

// The brushes and the viewport's foliage load with their first run, out of the editor's boot.
const ops = () => import('./foliageOps')

/**
 * The Foliage mode as actions: the palette (foliage types and their settings), the brush
 * tools (Paint, Erase, Reapply, Single, Fill, Select, Lasso), the selection's edits, and the
 * procedural volumes. Every tool the viewport's column offers is one of these, so an agent dresses
 * a map alone. Distances are metres, angles degrees, densities a count per 10 m × 10 m.
 */

const Types = z
  .array(z.string())
  .min(1)
  .optional()
  .describe('Foliage type ids to work on; absent, the ones checked in the palette')
const Radius = z
  .number()
  .min(FOLIAGE_BRUSH.radius.min)
  .max(FOLIAGE_BRUSH.radius.max)
  .optional()
  .describe('Brush radius in metres; absent, the Foliage panel’s (default 2.5)')
const Mesh = z
  .string()
  .refine(
    isCompiledManifest,
    'A compiled model’s manifest.json, e.g. Models/Pine/native/full/manifest.json',
  )
  .describe('The compiled model each instance draws: its manifest.json project path')

const AssetPath = z
  .string()
  .refine(
    isFoliageTypePath,
    `A foliage type file’s project path, ending in ${FOLIAGE_TYPE_EXTENSION}`,
  )
  .describe('A FoliageType asset: its project path, e.g. Models/Foliage/Pine.foliage.json')

/** A brush tool run along `points` as one drag of it, with the panel’s radius when none is given. */
async function brushStroke(
  tool: StrokeTool,
  { points, radius, ...rest }: Omit<StrokeInput, 'tool' | 'dabs'> & { points: readonly GroundXZ[] },
  gesture = `foliage:${tool}:${newId('stroke')}`,
) {
  const { groundNow, strokeFoliage } = await ops()
  const ground = await groundNow()
  const reach = radius ?? useFoliageStore.getState().radius
  return strokeFoliage(
    ground,
    { ...rest, tool, dabs: dabsOf(points, reach), radius: reach },
    gesture,
  )
}

/** What a FoliageType asset holds, the scene's copy and the file agreeing from now on. */
async function readFoliageAsset(path: string): Promise<SharedSettings> {
  const settings = parseFoliageTypeAsset(await readText(projectFs(), path))
  noteFoliageAsset(path, settings)
  return settings
}

/**
 * A new FoliageType asset holding `settings`: refused over a file already there; unnamed, the first
 * free `stem`, in the models role's folder or `folder`. Made in the project it was asked in, never
 * in another opened meanwhile; the scene's copy and the file agreeing from now on. Its path.
 */
async function createTypeAsset(
  naming: { name?: string; stem: string; folder?: string },
  settings: SharedSettings,
): Promise<string> {
  const { path } = await createFromTemplate({
    ...naming,
    role: 'models',
    extension: FOLIAGE_TYPE_EXTENSION,
    value: foliageTypeAssetText(settings),
    create: writeText,
  })
  noteFoliageAsset(path, settings)
  return path
}

/**
 * A settings group as a patch: every field optional and none filled in by its default — zod's
 * `partial()` keeps the defaults, which would write them over what the type holds.
 */
function patchOf<T extends z.ZodRawShape>(
  schema: z.ZodObject<T>,
): z.ZodType<Partial<z.output<z.ZodObject<T>>>> {
  const shape = Object.fromEntries(
    Object.entries(schema.shape).map(([key, field]) => [
      key,
      z.optional(field instanceof z.ZodDefault ? field.unwrap() : field),
    ]),
  )
  // The same fields as `schema`, each optional and without its default: its partial output.
  return z.object(shape) as unknown as z.ZodType<Partial<z.output<z.ZodObject<T>>>>
}

const TypeSettings = {
  painting: patchOf(FoliagePainting)
    .optional()
    .describe(
      'What the brush and Fill read, never a procedural volume: density (instances per 10 m × 10 m, default 100), radius (least metres between two instances of this type, 0), scaling (uniform: one draw, scaleX alone is read; free: each axis its own; lockXY, lockXZ, lockYZ: those two share a draw, the third has its own), scaleX / scaleY / scaleZ {min, max} (multiples of the model’s width, depth and height), densityAdjustmentFactor (what Reapply’s density flag multiplies the instances under the brush by, 1)',
    ),
  placement: patchOf(FoliagePlacement)
    .optional()
    .describe(
      'zOffset {min, max} m along the instance’s up, multiplied by its height scale, alignToNormal (tilt with the ground, default true), alignMaxAngle (most tilt the ground gives, degrees, 0 = no limit, past 180 no effect), averageNormal (brush and Fill only: the slope and the tilt read the ground’s normal averaged over averageNormalSampleCount more traces, 10, within the model’s foot; averageNormalSingleComponent, true, keeps only those that meet the same terrain or actor; false), randomYaw (true), randomPitchAngle (a tilt drawn from 0 to this, 0–359), groundSlopeAngle {min, max} degrees (0–45; 0 flat, 90 a wall, 180 under a ceiling), height {min, max} m (world altitude), landscapeLayers (paint channels r g b a it grows on, none = everywhere), minimumLayerWeight (0.5), exclusionLandscapeLayers, collisionWithWorld (brush and Fill only: refuse an instance whose box sinks into a box, sphere, cylinder or plane actor, or whose foot overhangs a ledge; false), collisionScale {x, y, z} (that box’s scale, Z the height, 0.9)',
    ),
  instance: patchOf(FoliageInstanceSettings)
    .optional()
    .describe(
      'cullDistance {min, max} m from the camera, per 32 m cell: thinning starts at min and nothing is drawn past max (max 0 = never culled, min unread); enableDensityScaling (Scale with quality: outside the Foliage mode and in the game, only the share foliageDensityScale of its instances is drawn (engine.schema family=foliage): the preset’s Foliage level gives 0, 0.4 or 0.8 at smooth, balanced or fine, 1 at max and cinematic; a value the project or the scene sets (engine.setSettings) replaces it at every level; a Foliage level set on its own (engine.setQuality groups.foliage) writes its share over both; false)',
    ),
  procedural: patchOf(FoliageProcedural)
    .optional()
    .describe(
      'What a procedural volume simulates, read only for a type a volume grows: collisionRadius / shadeRadius (m, times the plant’s scale), numSteps (0–100), initialSeedDensity (counts squared per 100 m²: 2 sows 4), averageSpreadDistance / spreadVariance (m), seedsPerStep (0–100), distributionSeed, maxInitialSeedOffset, canGrowInShade, spawnsInShade (with canGrowInShade: grown after the other types, removing none), maxInitialAge, maxAge (in steps), overlapPriority (the lower goes; if equal, the younger, then the smaller), proceduralScale {min, max} (replaces the painting scale for what a volume grows), scaleCurve (two or more keys {t, value}: t the age over maxAge 0–1, value the share of proceduralScale, linear between keys; default (0, 0)–(1, 1)), densityFalloff {useCurve (false), curve (keys {t, value}: t the distance from the volume’s centre over its largest half-extent 0–1, value the chance an instance is kept 0–1; default (0, 1)–(1, 0))}',
    ),
}

/** The modules a type's settings `placement` writes are of (`FOLIAGE_MODULES.placement`). */
const placementModules = ({ placement }: { placement?: object }): (string | undefined)[] =>
  modulesWritten(FOLIAGE_MODULES.placement, Object.keys(placement ?? {}))

const merge = <T extends object>(held: T, patch: Partial<T> | undefined): T | undefined =>
  patch ? { ...held, ...patch } : undefined

/** A type as an agent reads it: its settings and how many instances, not their bytes. */
function summary(type: FoliageType) {
  const { instances, ...rest } = type
  return { ...rest, instanceCount: instanceCount(instances) }
}

/**
 * The Foliage mode's listing and its view's numbers: of the foliage and of the terrain, which its
 * grass is of — refused once both are off, the foliage's part left out while it is.
 */
const LISTING: ActionDef[] = [
  defineAction({
    name: 'foliage.list',
    title: 'actions.foliage.list',
    description:
      'Lists the scene’s foliage, as the Foliage mode palette shows it: each foliage type (one compiled model and its Painting, Placement, Instance Settings and Procedural settings, with its instance count), each procedural foliage volume and blocking volume, the grass types, then the tool, the brush and the palette’s checked types. Start here before any foliage.* call. It lists what the scene’s world builds, each part by its module (modules.list), the scene keeping the rest: while the project switches the foliage module off, the types and volumes are left out and only the grass is listed; while it switches the terrain off, the grass is left out. tool.active and tool.current name only what is listed.',
    input: z.object({}),
    risk: 'read',
    unavailable: noLevelOpen,
    module: FOLIAGE_MODE,
    run: () => {
      // What a world builds, each part by its module (`sceneBuilt`): what the panel shows.
      const foliage = foliageOf(sceneBuilt(requireLevel(), projectModules()))
      const {
        tool,
        active,
        current,
        radius,
        paintDensity,
        eraseDensity,
        filters,
        single,
        reapply,
      } = useFoliageStore.getState()
      // The checked types and the one in Details as far as they are listed: none left out named.
      const ids = (entries: readonly { id: string }[]) => entries.map(entry => entry.id)
      const listed = new Set([
        ...ids(foliage.types),
        ...ids(foliage.volumes),
        ...ids(foliage.blockingVolumes ?? []),
        ...ids(foliage.grass ?? []),
      ])
      return {
        types: foliage.types.map(summary),
        volumes: foliage.volumes,
        blockingVolumes: foliage.blockingVolumes ?? [],
        grass: foliage.grass ?? [],
        tool: {
          tool,
          active: active.filter(id => listed.has(id)),
          current: current !== null && listed.has(current) ? current : null,
          radius,
          paintDensity,
          eraseDensity,
          filters,
          single,
          reapply,
        },
        selected: selectedCount(useFoliageStore.getState()),
      }
    },
  }),
  defineAction({
    name: 'foliage.stats',
    title: 'actions.foliage.stats',
    description:
      'How the viewport draws the foliage now: instances (placed in the scene), placements built (each instance near enough is one placement of its model), how many are visible after the cull distances and the density scaling, the budget past which the farthest cells are not built, and densityScale {foliageDensityScale, grassDensityScale}, the shares the foliage types and the grass types with enableDensityScaling are drawn at now (the engine’s, the grass’s up to 1: above it the grass grows denser; both 1 in the Foliage mode, which shows all while painting). While the project switches the foliage module off (modules.list), instances, placements and visible read 0: no world builds them.',
    input: z.object({}),
    risk: 'read',
    unavailable: noLevelOpen,
    // The grass's numbers are the terrain's: offered as the mode is.
    module: FOLIAGE_MODE,
    run: () => {
      const stats = requireFoliageView().stats()
      const built = sceneBuilt(requireLevel(), projectModules())
      const instances = foliageOf(built).types.reduce(
        (sum, type) => sum + instanceCount(type.instances),
        0,
      )
      return { instances, ...stats }
    },
  }),
]

/** The palette, the brush and the selection: the foliage's (`ofModule`, `FOLIAGE_ACTIONS`). */
const PALETTE_AND_BRUSH: ActionDef[] = [
  defineAction({
    name: 'foliage.addType',
    title: 'actions.foliage.addType',
    description: `Adds a foliage type to the palette (as a model or a FoliageType asset dropped on the palette does): either a compiled model (mesh) with the default settings, kept in this scene, or a FoliageType asset (asset, a ${FOLIAGE_TYPE_EXTENSION} file) whose model and settings every scene holding it shares — an edit of them is written back to the file. Any setting given overrides them. It is checked for painting and shown in Details. Returns it.`,
    input: z
      .object({
        mesh: Mesh.optional(),
        asset: AssetPath.optional(),
        name: z.string().optional(),
        ...TypeSettings,
      })
      .refine(input => (input.mesh === undefined) !== (input.asset === undefined), {
        message: 'Give mesh (a compiled model) or asset (a foliage type file), one of them',
      }),
    risk: 'edit',
    unavailable: noLevel,
    module: placementModules,
    run: async ({ mesh, asset, name, painting, placement, instance, procedural }) => {
      const within = editContext()
      const shared = asset ? await readFoliageAsset(asset) : null
      if (asset && foliageOf(requireLevel()).types.some(type => type.asset === asset))
        throw new Error(`${asset} is already in the palette`)
      const type = foliageType({
        id: newId('foliage'),
        mesh: shared?.mesh ?? mesh ?? '',
        asset,
        name: name ?? (asset ? foliageTypeNameOf(asset) : modelNameOf(mesh ?? '')),
        painting: { ...shared?.painting, ...painting },
        placement: { ...shared?.placement, ...placement },
        instance: { ...shared?.instance, ...instance },
        procedural: { ...shared?.procedural, ...procedural },
      })
      // A write a ⌘Z took back throws there (`GestureCancelled`): nothing is armed.
      within(() => editLevel(`foliage:add:${type.id}`, level => addFoliageType(level, type)))
      useFoliageStore.setState(state => ({ active: [...state.active, type.id], current: type.id }))
      return summary(type)
    },
  }),
  defineAction({
    name: 'foliage.createTypeAsset',
    title: 'actions.foliage.createTypeAsset',
    description: `Creates a FoliageType asset: <name>${FOLIAGE_TYPE_EXTENSION} in the folder of the models role (Models by default) or in folder, from a template — ${FOLIAGE_TEMPLATES.join(', ')} (default is the plain defaults; each other one starts from typical density, spacing, scale, slope, height, cull distances and growth for what it names, and holds settings only: it draws no model until a compiled one is given) — drawing mesh (a compiled model) or no model yet. With a scene open and addToPalette (default), it is added to the palette, as foliage.addType { asset } does, and shown in Details. Refuses an existing file. Returns its path.`,
    input: z.object({
      name: z
        .string()
        .min(1)
        .optional()
        .describe(`File name without extension, e.g. "Pine". ${UNNAMED}`),
      template: FoliageTemplate.default('default'),
      mesh: Mesh.optional(),
      folder: folderField('models'),
      addToPalette: z.boolean().default(true),
    }),
    risk: 'files',
    unavailable: noProject,
    run: async ({ name, template, mesh, folder, addToPalette }, source) => {
      const path = await createTypeAsset(
        { name, stem: templateStem('foliageType', template), folder },
        templateSettings(template, mesh),
      )
      if (!addToPalette || !useLevelStore.getState().level) return { path }
      const added = await runPart('foliage.addType', { asset: path }, source)
      useEditorStore.setState({ mode: 'foliage' })
      return { path, type: added }
    },
  }),
  defineAction({
    name: 'foliage.saveTypeAsset',
    title: 'actions.foliage.saveTypeAsset',
    description: `Saves a palette type’s model and settings as a FoliageType asset (« Save as shared type »): <name>${FOLIAGE_TYPE_EXTENSION} in the models role’s folder or in folder, the type then sharing them with every scene that holds the file. Name defaults to the type’s. Refuses an existing file. Returns the path.`,
    input: z.object({
      id: z.string(),
      name: z.string().min(1).optional(),
      folder: folderField('models'),
    }),
    risk: 'files',
    unavailable: noLevel,
    run: async ({ id, name, folder }) => {
      const type = foliageTypeOf(requireLevel(), id)
      const path = await createTypeAsset({ name: name ?? type.name, stem: type.name, folder }, type)
      editLevel(`foliage:${id}:asset`, level =>
        patchFoliageType(level, id, { asset: path, name: foliageTypeNameOf(path) }),
      )
      return { path }
    },
  }),
  defineAction({
    name: 'foliage.updateType',
    title: 'actions.foliage.updateType',
    description:
      'Changes a foliage type: name, enabled (drawn), locked (no tool touches it), mesh, and any of its settings groups (merged into what it holds). Already placed instances keep their pose: run foliage.reapply over them to apply new rules.',
    input: z.object({
      id: z.string(),
      name: z.string().optional(),
      enabled: z.boolean().optional(),
      locked: z.boolean().optional(),
      mesh: Mesh.optional(),
      ...TypeSettings,
    }),
    risk: 'edit',
    unavailable: noLevel,
    module: placementModules,
    run: ({ id, painting, placement, instance, procedural, ...patch }) => {
      const held = foliageTypeOf(requireLevel(), id)
      const groups = {
        painting: merge(held.painting, painting),
        placement: merge(held.placement, placement),
        instance: merge(held.instance, instance),
        procedural: merge(held.procedural, procedural),
      }
      const changed = defined({ ...patch, ...groups })
      const next = editLevel(`foliage:${id}:${Object.keys(changed).join(',')}`, level =>
        patchFoliageType(level, id, changed),
      )
      return summary(foliageTypeOf(next, id))
    },
  }),
  defineAction({
    name: 'foliage.removeType',
    title: 'actions.foliage.removeType',
    description:
      'Removes a foliage type from the palette with all its instances (Remove from Palette). Undoable.',
    input: z.object({ id: z.string() }),
    risk: 'edit',
    unavailable: noLevel,
    run: ({ id }) => {
      editLevel(`foliage:remove:${id}`, level => removeFoliageType(level, id))
      useFoliageStore.setState(state => {
        const selection = { ...state.selection }
        delete selection[id]
        return {
          active: state.active.filter(one => one !== id),
          current: state.current === id ? null : state.current,
          selection,
        }
      })
      return { removed: id }
    },
  }),
  defineAction({
    name: 'foliage.setTool',
    title: 'actions.foliage.setTool',
    description:
      'Sets up the Foliage mode for a person, as its tool column and panel do: tool (paint, erase, reapply, single, fill, select, lasso; null puts it down), active (the palette types a stroke works on), current (the type, volume or grass Details shows), radius, paintDensity and eraseDensity (0–1, shares of each type’s density), filters {landscape, staticMesh, translucent} (what a stroke lands on: terrains, box / sphere / cylinder / plane actors, and of those the see-through ones — opacity under 1, or a translucent, additive, modulate, alphaComposite or alphaHoldout material file; off by default), single (all: one of each type a click; cycle: one type after the other), reapply (what Reapply rewrites: scale, zOffset, alignToNormal, randomYaw, randomPitch, groundSlope, height, landscapeLayers, radius, density, collisionWithWorld). Changes no document.',
    input: z.object({
      tool: FoliageTool.nullable().optional(),
      active: z.array(z.string()).optional(),
      current: z.string().nullable().optional(),
      radius: Radius,
      paintDensity: z.number().min(0).max(1).optional(),
      eraseDensity: z.number().min(0).max(1).optional(),
      filters: z
        .object({ landscape: z.boolean(), staticMesh: z.boolean(), translucent: z.boolean() })
        .partial()
        .optional(),
      single: SinglePlacement.optional(),
      reapply: z.array(ReapplyFlag).optional(),
    }),
    risk: 'read',
    // A filter or a Reapply flag of a module switched off; Reapply armed over a terrain unread.
    module: ({ tool, filters, reapply }) => [
      ...modulesWritten(FOLIAGE_MODULES.filters, Object.keys(filters ?? {})),
      ...modulesWritten(FOLIAGE_MODULES.reapply, reapply),
      ...(tool === 'reapply' ? groundJudgedModules() : []),
    ],
    run: ({ filters, reapply, ...input }) => {
      // A flag of a module switched off is hidden, not unticked: kept beside the flags given (none
      // of them such a flag: `module` refuses it), it acts again with its module.
      const hidden = fieldsOff(FOLIAGE_MODULES.reapply, projectModules())
      useFoliageStore.setState(state => ({
        ...defined(input),
        ...(filters ? { filters: { ...state.filters, ...filters } } : {}),
        ...(reapply ? { reapply: [...reapply, ...state.reapply.filter(f => hidden.has(f))] } : {}),
      }))
      const { selection: _selection, ...state } = useFoliageStore.getState()
      return state
    },
  }),
  defineAction({
    name: 'foliage.paint',
    title: 'actions.foliage.paint',
    description:
      'Paints foliage along points, as a drag of the Paint tool: under each dab, every type fills up to its density × paintDensity, at random spots that pass its slope, height, landscape layer, radius and world collision rules, standing on the surfaces the filters allow. Painting over the same spot again adds nothing once it is full. pressure (0–1, a pen’s) scales what each dab adds. One undo step. Returns how many instances were added.',
    input: z.object({
      points: BrushPath,
      types: Types,
      radius: Radius,
      paintDensity: z.number().min(0).max(1).optional(),
      pressure: z.number().min(0).max(1).optional(),
    }),
    risk: 'edit',
    unavailable: noLevel,
    run: input => brushStroke('paint', input),
  }),
  defineAction({
    name: 'foliage.erase',
    title: 'actions.foliage.erase',
    description:
      'Erases foliage along points (the Erase tool, or Shift with Paint): under each dab, every type is thinned down to its density × eraseDensity (0 removes them all). pressure (0–1, a pen’s) scales what each dab takes. One undo step. Returns how many were removed.',
    input: z.object({
      points: BrushPath,
      types: Types,
      radius: Radius,
      eraseDensity: z.number().min(0).max(1).optional(),
      pressure: z.number().min(0).max(1).optional(),
    }),
    risk: 'edit',
    unavailable: noLevel,
    run: input => brushStroke('erase', input),
  }),
  defineAction({
    name: 'foliage.reapply',
    title: 'actions.foliage.reapply',
    description:
      'Reapplies a type’s current settings to the instances along points (the Reapply tool): flags pick what is drawn again (scale, zOffset, alignToNormal, randomYaw, randomPitch), which rules remove what no longer passes (groundSlope, height, landscapeLayers, radius, collisionWithWorld), and density adds or removes instances to match each type’s densityAdjustmentFactor (above 1 adds, below 1 thins; once per instance a stroke). One undo step.',
    input: z.object({
      points: BrushPath,
      flags: z.array(ReapplyFlag).min(1),
      types: Types,
      radius: Radius,
    }),
    risk: 'edit',
    unavailable: noLevel,
    // It judges what stands against the ground: never over a terrain the ground cannot read.
    module: ({ flags }) => [
      ...groundJudgedModules(),
      ...modulesWritten(FOLIAGE_MODULES.reapply, flags),
    ],
    run: input => brushStroke('reapply', input),
  }),
  defineAction({
    name: 'foliage.placeSingle',
    title: 'actions.foliage.placeSingle',
    description:
      'Places single instances at a point (the Single tool): one of each checked type, or with single: cycle the next one in turn, if the point passes its rules and radius. One undo step. Returns how many were placed.',
    input: z.object({ at: Point, types: Types }),
    risk: 'edit',
    unavailable: noLevel,
    run: async ({ at, types }) => {
      const { groundNow, placeSingleAt } = await ops()
      const ground = await groundNow()
      return { placed: placeSingleAt(ground, at, `foliage:single:${newId('click')}`, { types }) }
    },
  }),
  defineAction({
    name: 'foliage.fill',
    title: 'actions.foliage.fill',
    description:
      'Fills a whole terrain, or a box or plane actor, with foliage (the Fill tool, a paint bucket on an actor): on a terrain each type at its density × paintDensity over its area through its rules; on an actor (actorId) every face its slope range allows — a box’s six, a plane’s front — at density × paintDensity over the face’s area, standing along the face, the height, radius and world collision rules applied. A see-through actor is refused while the translucent filter is off. remove: true takes every instance on that terrain, or standing on that actor, away instead (Shift+click). One undo step.',
    input: z
      .object({
        terrainId: z
          .string()
          .optional()
          .describe('A terrain id (terrain.list); absent with no actorId, the first one'),
        actorId: z.string().optional().describe('A box or plane actor id (level.list)'),
        types: Types,
        remove: z.boolean().optional(),
      })
      .refine(input => !(input.terrainId && input.actorId), {
        message: 'Give terrainId or actorId, not both',
      }),
    risk: 'edit',
    unavailable: noLevel,
    // A terrain filled is the terrain's; a box or a plane, of no module.
    module: ({ actorId }) => [actorId ? undefined : 'terrain'],
    run: async ({ terrainId, actorId, types, remove }) => {
      const gesture = `foliage:fill:${newId('click')}`
      const { fillActor, fillTerrain, groundNow, terrainArea } = await ops()
      if (actorId) return fillActor(await groundNow(), actorId, gesture, { types, remove })
      const area = terrainArea(requireLevel(), null, terrainId)
      if (!area) throw new Error('No enabled terrain to fill; add one with terrain.create')
      const ground = await groundNow()
      return fillTerrain(ground, area, gesture, { types, remove })
    },
  }),
  defineAction({
    name: 'foliage.select',
    title: 'actions.foliage.select',
    description:
      'Selects foliage instances of the checked types (or types): at (the nearest within reach metres of a point, as a click; add keeps the rest and toggles it), points (every instance under the brush along them, as Lasso; deselect takes them out), all, invalid (instances no surface holds any more: floating or buried after the ground changed), or none. Returns how many are selected.',
    input: z.object({
      mode: z.enum(['at', 'points', 'all', 'invalid', 'none']),
      at: Point.optional(),
      reach: z.number().positive().default(1),
      add: z.boolean().default(false),
      points: BrushPath.optional(),
      deselect: z.boolean().default(false),
      types: Types,
      radius: Radius,
    }),
    risk: 'read',
    unavailable: noLevel,
    // The invalid ones are judged against the ground: never over a terrain it cannot read.
    module: ({ mode }) => (mode === 'invalid' ? groundJudgedModules() : []),
    run: async ({ mode, at, reach, add, points, deselect, types, radius }) => {
      const { groundNow, selectAt, selectWhich } = await ops()
      if (mode === 'at') {
        if (!at) throw new Error('mode at needs at: [x, z]')
        selectAt(at, reach, add, types)
      } else if (mode === 'points') {
        if (!points) throw new Error('mode points needs points')
        await brushStroke('lasso', { points, types, deselect, radius }, 'foliage:lasso')
      } else selectWhich(mode, mode === 'invalid' ? await groundNow() : null, types)
      return { selected: selectedCount(useFoliageStore.getState()) }
    },
  }),
  defineAction({
    name: 'foliage.removeSelected',
    title: 'actions.foliage.removeSelected',
    description:
      'Deletes the selected foliage instances (the Delete tool, or the Delete key). One undo step.',
    input: z.object({}),
    risk: 'edit',
    unavailable: noLevel,
    run: async () => ({
      removed: (await ops()).removeSelected(`foliage:removeSelected:${newId('click')}`),
    }),
  }),
  defineAction({
    name: 'foliage.transformSelected',
    title: 'actions.foliage.transformSelected',
    description:
      'Moves the selected instances by offset [x, y, z] metres, turns each about its own up by yaw degrees, scales each by scale, and with snapToGround drops each onto the surface under it, re-aligned to it (End in the viewport). One undo step. Returns how many moved.',
    input: z.object({
      offset: Vec3.optional(),
      yaw: z.number().optional(),
      scale: z.number().positive().optional(),
      snapToGround: z.boolean().optional(),
    }),
    risk: 'edit',
    unavailable: noLevel,
    // Dropped onto the ground: never onto what lies under a terrain it cannot read.
    module: ({ snapToGround }) => (snapToGround ? groundJudgedModules() : []),
    run: async ({ offset, yaw, scale, snapToGround }) => {
      const { groundNow, transformSelected } = await ops()
      const ground = snapToGround ? await groundNow() : null
      const moved = transformSelected(
        {
          ...(offset ? { offset: { x: offset[0], y: offset[1], z: offset[2] } } : {}),
          ...(yaw ? { yaw } : {}),
          ...(scale ? { scale } : {}),
          snap: snapToGround,
        },
        ground,
        `foliage:transform:${newId('click')}`,
      )
      return { moved }
    },
  }),
  defineAction({
    name: 'foliage.instances',
    title: 'actions.foliage.instances',
    description:
      'Reads a foliage type’s instances: how many, and the first ones (position, rotation in degrees XYZ, scale, the volume tag that placed it or 0 when painted).',
    input: z.object({ id: z.string(), limit: z.number().int().min(0).max(5000).default(50) }),
    risk: 'read',
    unavailable: noLevelOpen,
    run: ({ id, limit }) => {
      const type = foliageTypeOf(requireLevel(), id)
      const first: unknown[] = []
      eachInstance(type.instances, instance => {
        if (first.length >= limit) return
        first.push({
          position: [instance.x, instance.y, instance.z],
          rotation: [instance.rx, instance.ry, instance.rz].map(angle => angle * TO_DEGREES),
          scale: [instance.sx, instance.sy, instance.sz],
          tag: instance.tag,
        })
      })
      return { count: instanceCount(type.instances), instances: first }
    },
  }),
]

/** The grass, the terrain's alone: it works with the foliage off. */
const GRASS: ActionDef[] = [
  defineAction({
    name: 'foliage.addGrass',
    title: 'actions.foliage.addGrass',
    description:
      'Adds a grass type wired to a paint layer: wherever the terrains’ layer (channel r, g, b or a of their weights picture) is painted, its varieties grow again around the camera, never stored, so painting or sculpting changes them at once. mesh adds a first variety of copies of that compiled model with the defaults (400 per 10 m × 10 m, shown to 100 m); blades: true adds a first variety of blades the engine’s GPU draws, no model needed, at the engine’s defaults (2500 per 10 m × 10 m, 0.25 to 0.6 m tall, thinned out from 60 m to 100 m). Returns it.',
    input: z.object({
      layer: GroundMaterialChannel,
      mesh: Mesh.optional(),
      blades: z.boolean().optional(),
      name: z.string().optional(),
    }),
    risk: 'edit',
    unavailable: noLevel,
    // Grown on the terrains' paint: the terrain's, as each grass action is.
    module: 'terrain',
    run: ({ layer, mesh, blades, name }) => {
      const grass = grassType({
        id: newId('grass'),
        layer,
        ...(name ? { name } : {}),
        varieties: [
          ...(mesh ? [grassVariety({ mesh })] : []),
          ...(blades ? [bladesVariety()] : []),
        ],
      })
      editLevel(`foliage:grass:add:${grass.id}`, level => addGrassType(level, grass))
      useFoliageStore.setState({ current: grass.id })
      return grass
    },
  }),
  defineAction({
    name: 'foliage.updateGrass',
    title: 'actions.foliage.updateGrass',
    description:
      'Changes a grass type: name, enabled, layer (r, g, b, a), enableDensityScaling (Scale with quality, on by default: outside the Foliage mode and in the game, drawn at the share grassDensityScale (engine.schema family=foliage), and grown that many times denser above 1: the preset’s Foliage level gives 0, 0.4 or 0.8 at smooth, balanced or fine, 1 at max and cinematic; a value the project or the scene sets (engine.setSettings) replaces it at every level; a Foliage level set on its own (engine.setQuality groups.foliage) writes its share over both), varieties (the whole list, each of one kind. kind "model" (the default when left out): copies of a compiled model the editor places, mesh, density per 10 m × 10 m 0–' +
      GRASS_MODEL_DENSITY_MOST +
      ' (400), useGrid, placementJitter 0–1, cullDistance {min, max} m (max 0 grows it up to 200 m), scaling, scaleX/Y/Z {min, max}, randomRotation, alignToSurface, allowedDensityRange [low, high] of layer weights (0–1: a copy grows where the weight is above the first, up to the second), castShadow (true). kind "blades": blades the engine’s GPU draws from their fields, no model, the engine’s own variety of blades (terrain.grass): density per 10 m × 10 m 0–500000 (2500; the quality changes only this number), startCullDistance (60 m), where the blades begin to thin out, and endCullDistance (100 m; 0 draws none), where they are gone (a start past the end is read as the end, a sharp cut), allowedDensityRange [low, high] of layer weights (0–1), castShadow (true), clearUnderObjects (true: the fixed, opaque objects over the blades clear the blades under them; an object’s own grassUnder, engine.setActorFields, says “clear” or “keep” over it), groundCover 0–1 (0.85: the share of the ground a fine grass hides under the blades, at any distance; farther, where the blades are no longer drawn one by one, the backdrop covers more, up to the whole ground; 0 is no fine grass, the backdrop still filling in the blades no longer drawn far away), nearCover 0–1 (0.6: the share of the ground the blades hide near the eye, the density rising toward the eye and back to normal where a blade is a pixel thin; 0 adds none; the blades’ size never changes), tuftCards (false: far off, where a blade is 8 to 4 pixels tall, the blades are drawn as tufts, one card for four blades, with fewer vertices and a coarser grain; set by hand alone, no quality turns it on), enableDensityScaling (left out: the type’s), and blades {height [min, max] m (0.25–0.6), width [min, max] m at the root (0.004–0.009), tipTaper (0.8), bend (0.35), lean (0.15), twist (0.2), stiffness (0.5), trampleHold and trampleDuration (seconds a trodden blade stays laid, and after which its wake is gone, each from 0 to the engine’s most, GRASS_TRAMPLE_MOST_SECONDS; a duration under the hold is read as it), trampleDepth (how far a trodden blade lies, 0 upright to 1 flat), clumping (0.5), heightVariation {scale m (25), amount 0–1 (0.3)}, heightLayer (a channel r, g, b or a whose painted weight multiplies the height; none by default, ignored on a terrain that does not paint it), rootColor, tipColor, dryColor (linear [r, g, b] 0–1), dryness (0.1), drynessVariation (0.3), colorVariation (0.15), groundTint (0.6), roughness (0.7), transmission (0.5), opacity (0.6), each 0–1, shadowDistance m (30)}; missing fields take the defaults).',
    input: z.object({
      id: z.string(),
      name: z.string().optional(),
      enabled: z.boolean().optional(),
      enableDensityScaling: z.boolean().optional(),
      layer: GroundMaterialChannel.optional(),
      varieties: z
        .array(
          z.union([
            GrassBladesVariety,
            // The engine's most refused, never read down to it as an older scene's is.
            GrassModelVariety.partial().extend({
              mesh: Mesh,
              density: z.number().min(0).max(GRASS_MODEL_DENSITY_MOST).optional(),
            }),
          ]),
        )
        .optional(),
    }),
    risk: 'edit',
    unavailable: noLevel,
    module: 'terrain',
    run: ({ id, varieties, ...patch }) => {
      const changed = {
        ...defined(patch),
        ...(varieties
          ? {
              varieties: varieties.map(variety =>
                variety.kind === 'blades' ? variety : grassVariety(variety),
              ),
            }
          : {}),
      }
      const next = editLevel(`foliage:grass:${id}:${Object.keys(changed).join(',')}`, level =>
        patchGrassType(level, id, changed),
      )
      return grassTypeOf(next, id)
    },
  }),
  defineAction({
    name: 'foliage.removeGrass',
    title: 'actions.foliage.removeGrass',
    description: 'Removes a grass type: what it grew goes with it. Undoable.',
    input: z.object({ id: z.string() }),
    risk: 'edit',
    unavailable: noLevel,
    module: 'terrain',
    run: ({ id }) => {
      editLevel(`foliage:grass:remove:${id}`, level => removeGrassType(level, id))
      useFoliageStore.setState(state => ({ current: state.current === id ? null : state.current }))
      return { removed: id }
    },
  }),
]

/** The camera on the selection, and the procedural volumes: the foliage's. */
const VIEW_AND_VOLUMES: ActionDef[] = [
  defineAction({
    name: 'foliage.frame',
    title: 'actions.foliage.frame',
    description:
      'Points the editor camera at the selected foliage instances (F in the Foliage mode), keeping its heading. Fails when no instance is selected.',
    input: z.object({}),
    risk: 'read',
    unavailable: noLevel,
    run: () => {
      if (!requireFoliageView().frameSelection()) throw new Error('No foliage instance is selected')
      return { framed: true }
    },
  }),
  defineAction({
    name: 'foliage.addVolume',
    title: 'actions.foliage.addVolume',
    description:
      'Adds a Procedural Foliage Volume: a box on the ground (origin = min corner, size in metres) that grows the listed foliage types by an ecosystem simulation (each type’s procedural settings) when foliage.resimulate runs. Defaults: seed 42, 100 × 100 m centred on the origin, landscapes and meshes allowed.',
    input: z.object({
      name: z.string().optional(),
      origin: XZ.optional(),
      size: Size.optional(),
      seed: z.number().int().optional(),
      types: z.array(z.string()).optional(),
      surfaces: ProceduralSurfaces.partial().optional(),
    }),
    risk: 'edit',
    unavailable: noLevel,
    run: ({ surfaces, ...input }) => {
      const level = requireLevel()
      for (const id of input.types ?? []) foliageTypeOf(level, id)
      const volume = foliageVolume({
        id: newId('volume'),
        tag: nextVolumeTag(level),
        ...input,
        ...(surfaces ? { surfaces: { ...DEFAULT_SURFACES, ...surfaces } } : {}),
      })
      editLevel(`foliage:volume:add:${volume.id}`, current => addFoliageVolume(current, volume))
      return volume
    },
  }),
  defineAction({
    name: 'foliage.updateVolume',
    title: 'actions.foliage.updateVolume',
    description:
      'Changes a procedural foliage volume: name, origin, size, seed, types (the foliage type ids it grows), surfaces, tileSize (kept in the file and changes nothing: the whole volume simulates as one tile). What it grew stays until foliage.resimulate.',
    input: z.object({
      id: z.string(),
      name: z.string().optional(),
      origin: XZ.optional(),
      size: Size.optional(),
      seed: z.number().int().optional(),
      tileSize: z.number().positive().optional(),
      types: z.array(z.string()).optional(),
      surfaces: ProceduralSurfaces.partial().optional(),
    }),
    risk: 'edit',
    unavailable: noLevel,
    run: ({ id, surfaces, ...patch }) => {
      const level = requireLevel()
      const held = foliageVolumeOf(level, id)
      for (const typeId of patch.types ?? []) foliageTypeOf(level, typeId)
      const changed = {
        ...defined(patch),
        ...(surfaces ? { surfaces: { ...held.surfaces, ...surfaces } } : {}),
      }
      const next = editLevel(`foliage:volume:${id}:${Object.keys(changed).join(',')}`, current =>
        patchFoliageVolume(current, id, changed),
      )
      return foliageVolumeOf(next, id)
    },
  }),
  defineAction({
    name: 'foliage.resimulate',
    title: 'actions.foliage.resimulate',
    description:
      'Runs a procedural foliage volume’s simulation (its Resimulate button): what it grew before is replaced, the painted instances are left alone. One undo step. Returns the instances placed per type.',
    input: z.object({ id: z.string() }),
    risk: 'edit',
    unavailable: noLevel,
    // Grown again on the ground: never over a terrain it cannot read, which would lose its plants.
    module: () => groundJudgedModules(),
    run: async ({ id }) => {
      const { groundNow, resimulate } = await ops()
      return {
        placed: resimulate(await groundNow(), id, `foliage:resimulate:${id}:${newId('run')}`),
      }
    },
  }),
  defineAction({
    name: 'foliage.removeVolume',
    title: 'actions.foliage.removeVolume',
    description:
      'Removes a procedural foliage volume and the instances it grew (keepInstances: true leaves them as painted ones); a blocking volume that named it blocks every volume from then on. One undo step.',
    input: z.object({ id: z.string(), keepInstances: z.boolean().default(false) }),
    risk: 'edit',
    unavailable: noLevel,
    run: async ({ id, keepInstances }) => {
      const gesture = `foliage:volume:remove:${id}`
      const removed = keepInstances ? 0 : (await ops()).clearVolume(id, gesture)
      editLevel(gesture, level => removeFoliageVolume(level, id))
      return { removed: id, instancesRemoved: removed }
    },
  }),
  defineAction({
    name: 'foliage.addBlockingVolume',
    title: 'actions.foliage.addBlockingVolume',
    description:
      'Adds a Procedural Foliage Blocking Volume: a box on the ground (origin = min corner, size in metres; default 10 × 10 m centred on the origin) where a procedural volume grows nothing at its next foliage.resimulate. volume names the one procedural volume it blocks (null, the default, blocks every one). densityFalloff {useCurve, curve}: with the curve on, a plant inside is kept with the chance the curve gives at its distance from the box’s centre over its largest half-extent (keys {t, value}, linear; the default (0, 1)–(1, 0) keeps the middle and clears the edge). Returns it.',
    input: z.object({
      name: z.string().optional(),
      origin: XZ.optional(),
      size: Size.optional(),
      volume: z.string().nullable().optional(),
      densityFalloff: DensityFalloff.optional(),
    }),
    risk: 'edit',
    unavailable: noLevel,
    run: input => {
      const level = requireLevel()
      if (input.volume) foliageVolumeOf(level, input.volume)
      const blocking = foliageBlockingVolume({ id: newId('blocking'), ...input })
      editLevel(`foliage:blocking:add:${blocking.id}`, current =>
        addFoliageBlocking(current, blocking),
      )
      useFoliageStore.setState({ current: blocking.id })
      return blocking
    },
  }),
  defineAction({
    name: 'foliage.updateBlockingVolume',
    title: 'actions.foliage.updateBlockingVolume',
    description:
      'Changes a procedural foliage blocking volume: name, origin, size, volume (the procedural volume it blocks, null for every one), densityFalloff {useCurve, curve} (merged). The forest changes at the next foliage.resimulate.',
    input: z.object({
      id: z.string(),
      name: z.string().optional(),
      origin: XZ.optional(),
      size: Size.optional(),
      volume: z.string().nullable().optional(),
      densityFalloff: DensityFalloff.partial().optional(),
    }),
    risk: 'edit',
    unavailable: noLevel,
    run: ({ id, densityFalloff, ...patch }) => {
      const level = requireLevel()
      const held = foliageBlockingOf(level, id)
      if (patch.volume) foliageVolumeOf(level, patch.volume)
      const changed = {
        ...defined(patch),
        ...(densityFalloff
          ? { densityFalloff: { ...held.densityFalloff, ...densityFalloff } }
          : {}),
      }
      const next = editLevel(`foliage:blocking:${id}:${Object.keys(changed).join(',')}`, current =>
        patchFoliageBlocking(current, id, changed),
      )
      return foliageBlockingOf(next, id)
    },
  }),
  defineAction({
    name: 'foliage.removeBlockingVolume',
    title: 'actions.foliage.removeBlockingVolume',
    description:
      'Removes a procedural foliage blocking volume; the procedural volumes grow there again at their next foliage.resimulate. Undoable.',
    input: z.object({ id: z.string() }),
    risk: 'edit',
    unavailable: noLevel,
    run: ({ id }) => {
      editLevel(`foliage:blocking:remove:${id}`, level => removeFoliageBlocking(level, id))
      useFoliageStore.setState(state => ({ current: state.current === id ? null : state.current }))
      return { removed: id }
    },
  }),
]

/**
 * The Foliage mode as actions, in its order. Its own work is the foliage's (`ofModule`): refused
 * while the project switches it off, the scene keeping every type and instance; its grass, the
 * terrain's, works on.
 */
export const FOLIAGE_ACTIONS: ActionDef[] = [
  ...LISTING,
  ...ofModule('foliage', PALETTE_AND_BRUSH),
  ...GRASS,
  ...ofModule('foliage', VIEW_AND_VOLUMES),
]
