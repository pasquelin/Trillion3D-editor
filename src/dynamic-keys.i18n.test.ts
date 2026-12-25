import { describe, expect, it } from 'vitest'
import { ANIMATION_GRAPH_VIEWS } from '@/features/animation/components/AnimationGraphDocument'
import { INPUT_MAP_VIEWS } from '@/features/input/components/InputMapDocument'
import { BUILDERS } from '@/features/compile/HlodLayerFields'
import { LOADING_PRESETS } from '@/features/compile/loadingDistances'
import { STAGE_NAMES } from '@/features/details/ScenePartitionSection'
import { HLOD_LAYER_VIEWS } from '@/features/hlod/HlodLayerDocument'
import { PartitionRefusal } from '@/features/level/partitionRule'
import { QUALITY_WORDS } from '@/features/quality/qualityWords'
import { BYTE_UNITS } from '@/helpers/format'
import { TRANSLATIONS } from '@/i18n'
import { LAYER_BLENDS } from '@/model/landscape'
import { CATEGORIES, VEHICLE_PARTS } from '@/features/details/engineCategories'
import { NEED_KEYS } from '@/features/details/fieldNeeds'
import { CHARACTER_NEED_KEYS } from '@/features/character/characterNeeds'
import { FIELD_WORDS, JOINT_MOTORS, SENSOR_CHOICES } from '@/features/details/propertyFields'
import { SKY_GROUPS } from '@/features/details/skyRows'
import { CUBE_CAPTURE_DEFAULTS } from '@/model/cubeCapture'
import { FOG_SPHERE_DEFAULTS } from '@/model/fogSphere'
import { PLANAR_REFLECTION_DEFAULTS } from '@/model/planarReflection'
import { WATER_DEFAULTS, WATER_PRESET_NAMES } from '@/model/water'
import {
  CubeCaptureShape,
  WaterExclusionMode,
  CAMERA_PROJECTIONS,
  LIGHTS,
  MATERIAL_KINDS,
  PHYSICAL_SLOTS,
  SHADING_MODELS,
  TEXTURE_SLOTS,
  TRIGGER_SHAPES,
  JOINT_KINDS,
  ModelAnimation,
  PlayerMode,
  SEQUENCE_PLAYER_ENDS,
  SEQUENCE_PLAYER_STARTS,
  SIX_DOF_AXES,
  ToneMapping,
  UV_MODES,
} from '@/model/level'
import { GROUND_MATERIAL_CHANNELS } from '@/model/world'
import { meshBodyShapes } from '@/model/engineFields'
import { FALLOFF_SHAPES } from '@/features/landscape/brushFalloff'
import { BrushKind } from '@/features/landscape/brushMask'
import { LAYER_SAYS } from '@/features/landscape/layerWaits'
import {
  HeightmapExportContent,
  HeightmapExportFormat,
  HeightmapFit,
} from '@/features/landscape/heightmapOptions'
import {
  BRUSH_KIND_SLIDERS,
  DETAIL_SLIDERS,
  MIRROR_SLIDERS,
  RAMP_SLIDERS,
  SCULPT_SELECTS,
  SCULPT_SLIDERS,
  SCULPT_TOGGLES,
  TERRACE_SLIDERS,
  WEIGHT_TARGET_SLIDERS,
} from '@/features/landscape/sculptFields'
import { GIZMO_ROWS } from '@/features/landscape/WorldToolsRegion'
import {
  FlattenMode,
  GroundMode,
  MirrorOperation,
  NoiseMode,
  RainMode,
} from '@/features/landscape/sculptSettings'
import { LOG_LEVELS, LOG_TOPICS } from '@/stores/editor'
import { START_STEPS } from '@/features/shell/editorStart'
import { START_TIPS } from '@/features/shell/startTips'
import { CLOUD_IDS } from '@shared/domain/aiCloud'
import { CLOUD_ASSET_TYPES } from '@shared/domain/cloudAsset'
import { JOB_STATUSES } from '@shared/domain/job'
import { CAPABILITIES_BY_FAMILY, ROLE_FAMILIES } from '@shared/domain/model'
import { UI_BINDABLE } from '@/runtime/ui/guiLayer'
import { GUI_SAID } from '@/features/gui/guiFieldRules'
import { SIZINGS } from '@/features/gui/guiTools'
import { Scope } from '@/features/settings/scope'
import { TextureColorSpace } from '@/model/materialAsset'
import { SCRIPT_TEMPLATE_IDS } from '@/templates/scripts'
import { TEMPLATES } from '@/templates/templates'
import { CREATABLES } from '@/features/document/creatable'
import { FILE_COLUMNS } from '@/features/content/fileColumns'
import { KIND_ICON } from '@/features/content/kindStyle'
import { FOLDER_SORTS } from '@/helpers/folderSort'
import { nodePropChoices } from '@/features/material/materialNodeProps'
import { SHAPE_LABELS } from '@/features/material/components/materialTools'
import { MATERIAL_TEMPLATES } from '@/features/material/materialTemplates'
import { ADJUSTMENT_FIELDS } from '@shared/domain/adjustments'
import { FACE_SIZES } from '@shared/domain/skybox'
import { SKYBOX_VIEW_LABELS } from '@/features/skybox/skyboxTools'
import {
  BLEND_MODES,
  BLENDABLE_LOCATIONS,
  GRAPH_SHADING_MODELS,
  MATERIAL_DOMAINS,
  PREVIEW_SHAPES,
} from '@/model/materialAsset'
import { RELIEF_NOISE_KINDS } from '@shared/domain/reliefNoise'
import { MaterialNodeTable, PALETTE_CATEGORIES, paletteKinds } from '@/model/materialNodeTable'
import materialTableJson from '../public/engine/material-graph.json'
import engineSchema from '../public/engine/schema.json'
import { DATA_TABLE_VIEWS } from '@/features/dataTable/components/DataTableDocument'
import { DATA_COLUMN_TYPES } from '@/model/dataTable'
import { DATA_TABLE_TEMPLATES } from '@/model/dataTableTemplates'
import { PARTICLE_SYSTEM_VIEWS } from '@/features/particles/components/ParticleSystemDocument'
import { MODULE_FIELD_NAMES, PARTICLE_NEEDS } from '@/features/particles/moduleFields'
import {
  KILL_REGIONS,
  PARTICLE_DRAW_AS,
  PARTICLE_MESH_FACINGS,
  PARTICLE_MESH_SHAPES,
  PARTICLE_SORTS,
  LOCATION_SHAPES,
  PARTICLE_RESPONSES,
  SPRITE_ALIGNMENTS,
  LOOP_BEHAVIORS,
  MODULE_TYPES,
  PARTICLE_BLENDS,
  PARTICLE_PARAMETER_TYPES,
  PARTICLE_PASSES,
  PARTICLE_STAGES,
} from '@/model/particleSystem'
import { entriesOf, familiesOf, familyKey, libraryKindsIn } from '@/features/library/libraryCatalog'
import { PARTICLE_TEMPLATES } from '@/model/particleTemplates'
import {
  CUT_BLENDS,
  EVENT_THEN_KINDS,
  FieldTarget,
  INTERPOLATIONS,
  LIGHT_COLOR,
  OWN_PROPERTIES,
  TANGENT_MODES,
  trackFacts,
  WEIGHT_MODES,
} from '@/model/sequence'
import { COMMAND_SCOPES } from '@shared/domain/command'
import { FLY_MODES, NAVIGATION_PRESETS } from '@shared/domain/navigationPreset'
import { REAPPLY_FLAGS, SinglePlacement } from '@/features/foliage/foliageStore'
import {
  BladesField,
  BladesRange,
  FoliageField,
  FoliageRange,
} from '@/features/foliage/foliageFields'
import { FoliageNeed } from '@/features/foliage/foliageWaits'
import { FoliageScaling } from '@/model/foliage'
import {
  UI_CLICK_KINDS,
  UiAlign,
  UiAnchor,
  UiCursor,
  UiElementType,
  UiFit,
  UiJustify,
  UiStackDirection,
  UiTextAlign,
} from '@shared/domain/ui'
import { UI_RESOLUTION_IDS } from '@shared/domain/uiResolution'
import { TONE_CHANNELS } from '@/engines/canvas/adjustmentParams'
import { TEXT_ALIGNS, TEXT_SIDES } from '@/engines/canvas/canvasState'
import { BACKDROPS } from '@/features/details/backdrop'
import { MIX_GROUPS } from '@/model/sound'
import { NOISE_DISTRIBUTIONS, OFFSET_EDGES } from '@/engines/canvas/pictureFilter'
import { UI_TEMPLATE_IDS } from '@shared/domain/uiTemplates'
import { isRecord } from '@shared/guards'
import { BODY_PARTS, HUMANOID_ROLES } from '@shared/domain/humanoid'
import { ANIMATION_PARAMETER_KINDS } from '@shared/domain/animationGraph'
import { CLIP_SOURCES, RootMotion } from '@shared/domain/sceneModel'
import { CHAIN_NAMES } from '@/runtime/animation/retargetChains'
import { LANGUAGES, type Language } from '@shared/i18n/languages'
import { MODULE_USAGE } from '@/features/modules/moduleUsage'

function resolve(code: Language, key: string): unknown {
  // Widened, not cast: the bundle's inferred type has no index signature, and every key here is
  // composed from a registry rather than written down beside it.
  const bundle: unknown = TRANSLATIONS[code]
  return key
    .split('.')
    .reduce<unknown>((current, part) => (isRecord(current) ? current[part] : undefined), bundle)
}

/**
 * The keys the interface builds at runtime — `t(\`world.groundChannel_${channel}\`)` — from
 * the lists that own them. `known-keys.i18n.test.ts` reads literals only, and a template literal
 * is its blind spot: lose one of these from a bundle and the raw key lands where a word belongs.
 *
 * Ported from AI Desktop Studio's `renderer/src/dynamic-keys.i18n.test.ts` (`COMPOSED_KEYS`),
 * for the registries the editor shares with it.
 */
/** The engine's material graph, whose kinds, outputs and properties the material editor names. */
const MATERIAL_TABLE = MaterialNodeTable.parse(materialTableJson)
/** The node whose menus offer the most words: every other's are among them. */
const SPARSE_SAMPLE = {
  id: 'sample',
  kind: 'sparseVolumeTextureSample',
  x: 0,
  y: 0,
  props: {},
  inputs: {},
}

const COMPOSED_KEYS: readonly string[] = [
  // The three readings of a control map: the word on the segment, and what showing it gives.
  // One word per reading, shared by both script documents; the sentence beside it is each
  // format's own — « ce que la carte fait » is not « ce que le graphe joue ».
  ...INPUT_MAP_VIEWS.flatMap(view => [`game.scriptView.${view}`, `game.inputMap.viewHint.${view}`]),
  // The animation graph, whose editor speaks the same three views.
  ...ANIMATION_GRAPH_VIEWS.map(view => `game.animationGraph.viewHint.${view}`),
  // Its form's lists: where a clip comes from, how a state moves, which part of the body the graph
  // drives, what a parameter holds — the two explained ones with a sentence per value. How a state
  // moves is also how a transfer moves the hips (`CharacterRetargetSettings`), in the same words.
  ...CLIP_SOURCES.map(kind => `game.animationGraph.clipKinds.${kind}`),
  ...RootMotion.options.flatMap(motion => [
    `inspector.rootMotion_${motion}`,
    `inspector.rootMotion_${motion}Hint`,
  ]),
  ...BODY_PARTS.map(part => `inspector.clipPart_${part}`),
  ...ANIMATION_PARAMETER_KINDS.flatMap(kind => [
    `game.animationGraph.parameterKinds.${kind}`,
    `game.animationGraph.parameterKinds.${kind}Hint`,
  ]),
  // The titles `fileFamily` composes from a family's kind: save, undo and redo for every family,
  // and get for all but the Level Sequence, whose get opens its tab and is written by hand.
  ...[
    'inputMap',
    'animationGraph',
    'material',
    'skybox',
    'ragdollAsset',
    'hlodLayer',
    'particleSystem',
    'dataTable',
  ].flatMap(kind => ['get', 'save', 'undo', 'redo'].map(step => `actions.${kind}.${step}`)),
  ...['save', 'undo', 'redo'].map(step => `actions.levelSequence.${step}`),
  // The landscape panel, ADS's world panel.
  ...GROUND_MATERIAL_CHANNELS.map(channel => `world.groundChannel_${channel}`),
  ...LAYER_BLENDS.map(blend => `world.layerBlend_${blend}`),
  // A vehicle's sections in Details (`MachineSections`), each named and explained.
  ...VEHICLE_PARTS.flatMap(part => [
    `details.vehicleParts.${part}`,
    `details.vehiclePartHints.${part}`,
  ]),
  // What a greyed row of a world layer's Details waits on.
  ...LAYER_SAYS.map(say => `world.needs.${say}`),
  // The Foliage mode: its Details fields and ranges, the scalings, what Reapply rewrites.
  ...FoliageNeed.options.map(need => `foliage.needs.${need}`),
  ...FoliageField.options.flatMap(field => [`foliage.${field}`, `foliage.${field}Hint`]),
  ...FoliageRange.options.flatMap(range => [
    `foliage.${range}Min`,
    `foliage.${range}Max`,
    `foliage.${range}Hint`,
  ]),
  // A variety of blades' rows, the engine's own fields.
  ...BladesField.options.flatMap(field => [
    `foliage.blades.${field}`,
    `foliage.blades.${field}Hint`,
  ]),
  ...BladesRange.options.flatMap(range => [
    `foliage.blades.${range}Min`,
    `foliage.blades.${range}Max`,
    `foliage.blades.${range}Hint`,
  ]),
  ...FoliageScaling.options.flatMap(scaling => [
    `foliage.scaling_${scaling}`,
    `foliage.scaling_${scaling}Hint`,
  ]),
  ...REAPPLY_FLAGS.flatMap(flag => [`foliage.reapply_${flag}`, `foliage.reapply_${flag}Hint`]),
  ...SinglePlacement.options.map(placement => `foliage.single_${placement}`),
  // The sculpt tools: a word per falloff profile, flatten mode, noise and rain mode, mirror.
  ...FALLOFF_SHAPES.map(shape => `world.falloffShape_${shape}`),
  ...FlattenMode.options.map(mode => `world.flattenMode_${mode}`),
  ...NoiseMode.options.map(mode => `world.raiseMode_${mode}`),
  ...RainMode.options.map(mode => `world.rainMode_${mode}`),
  ...MirrorOperation.options.map(operation => `world.mirrorOperation_${operation}`),
  ...HeightmapFit.options.map(fit => `world.importFit_${fit}`),
  // The noises Generate draws a relief from (`WorldToolsGenerate`).
  ...RELIEF_NOISE_KINDS.map(kind => `world.noiseKind_${kind}`),
  ...GroundMode.options.map(mode => `world.groundMode_${mode}`),
  ...BrushKind.options.map(kind => `world.brushKind_${kind}`),
  ...['minusX', 'plusX', 'minusZ', 'plusZ'].map(edge => `world.grow_${edge}`),
  ...HeightmapExportFormat.options.map(format => `world.exportFormat_${format}`),
  ...HeightmapExportContent.options.map(content => `world.exportContent_${content}`),
  ...[...Object.values(SCULPT_SLIDERS), ...Object.values(BRUSH_KIND_SLIDERS)]
    .flat()
    .concat(
      TERRACE_SLIDERS,
      RAMP_SLIDERS,
      MIRROR_SLIDERS,
      WEIGHT_TARGET_SLIDERS,
      ...Object.values(DETAIL_SLIDERS),
    )
    .flatMap(slider => [slider.labelKey, slider.hintKey]),
  ...GIZMO_ROWS.flatMap(row => [row.label, `${row.label}Hint`]),
  ...[...SCULPT_TOGGLES, ...SCULPT_SELECTS].flatMap(setting => [
    `world.${setting}`,
    `world.${setting}Hint`,
  ]),
  // The GUI editor: one word per element type and per design resolution, the templates a new
  // interface opens on, and the properties a binding may drive.
  ...UiElementType.options.map(type => `guiTools.types.${type}`),
  ...UI_RESOLUTION_IDS.map(id => `guiTools.resolutions.${id}`),
  ...UI_TEMPLATE_IDS.flatMap(id => [
    `documents.uiTemplates.${id}`,
    `documents.uiTemplateHints.${id}`,
  ]),
  ...UI_BINDABLE.flatMap(property => [`gui.bindable.${property}`, `gui.bindable.${property}Hint`]),
  // An interface element's Details: the words of each choice, what those that differ do, and what
  // a greyed row waits on.
  ...GUI_SAID.map(need => `gui.needs.${need}`),
  ...UiAnchor.options.map(anchor => `gui.anchors.${anchor}`),
  ...UiCursor.options.map(cursor => `gui.cursors.${cursor}`),
  ...['nothing', ...UI_CLICK_KINDS].map(choice => `gui.clicks.${choice}`),
  ...UiTextAlign.options.map(align => `gui.textAligns.${align}`),
  // A caption's paragraph in the image editor, chosen in the same rows as a GUI text.
  ...TEXT_ALIGNS.map(align => `text.aligns.${align}`),
  ...['point', 'box'].map(flow => `text.flows.${flow}`),
  // A filter's list settings, in the image editor's filter dialogs (`ChoiceRow`).
  ...[...NOISE_DISTRIBUTIONS, ...OFFSET_EDGES].map(choice => `imageFilter.choices.${choice}`),
  // The channel a levels or curves adjustment edits.
  ...TONE_CHANNELS.map(channel => `adjustment.channel_${channel}`),
  ...UI_RESOLUTION_IDS.map(id => `guiTools.resolutionHints.${id}`),
  ...UiFit.options.flatMap(fit => [`gui.fits.${fit}`, `gui.fits.${fit}Hint`]),
  ...UiAlign.options.flatMap(align => [`gui.aligns.${align}`, `gui.aligns.${align}Hint`]),
  ...UiJustify.options.flatMap(justify => [
    `gui.justifies.${justify}`,
    `gui.justifies.${justify}Hint`,
  ]),
  ...['none', 'color', 'image'].flatMap(fill => [`gui.fills.${fill}`, `gui.fills.${fill}Hint`]),
  ...UiStackDirection.options.flatMap(way => [
    `gui.directions.${way}`,
    `gui.directions.${way}Hint`,
  ]),
  ...SIZINGS.flatMap(sizing => [`gui.sizings.${sizing}`, `gui.sizings.${sizing}Hint`]),
  // The « Nouveau document » window: a word and a heading per kind, the game templates a project
  // or a level opens on, and the starter scripts.
  ...[...CREATABLES, 'project'].map(kind => `documents.newByKind.${kind}`),
  ...CREATABLES.map(kind => `documents.kinds.${kind}`),
  // What a file is, in the Content Browser's tooltips and the Informations window.
  ...[...Object.keys(KIND_ICON), 'project'].map(kind => `content.kinds.${kind}`),
  // The picker window's title, by the one kind its field takes.
  ...Object.keys(KIND_ICON).map(kind => `assets.picker.titles.${kind}`),
  ...CLOUD_ASSET_TYPES.map(type => `assetTypes.${type}`),
  ...['file', 'folder'].map(kind => `fileInfo.kind.${kind}`),
  // The Content Browser's orders, and the list view's column titles with what each one does.
  ...FOLDER_SORTS.map(sort => `explorer.sort.${sort}`),
  ...['name', ...FILE_COLUMNS].flatMap(column => [
    `content.columns.${column}`,
    `content.columns.${column}Hint`,
  ]),
  ...TEMPLATES.flatMap(template => [template.title, template.description]),
  ...SCRIPT_TEMPLATE_IDS.flatMap(id => [
    `documents.scriptTemplates.${id}`,
    `documents.scriptTemplateHints.${id}`,
  ]),
  // The material editor: its templates, domains, blend modes, the engine's node kinds, the
  // outputs and the properties of its nodes, the palette's categories.
  ...MATERIAL_TEMPLATES.flatMap(id => [
    `documents.materialTemplates.${id}`,
    `documents.materialTemplateHints.${id}`,
  ]),
  ...MATERIAL_DOMAINS.map(domain => `material.domains.${domain}`),
  ...BLEND_MODES.map(mode => `material.blendModes.${mode}`),
  ...ToneMapping.options.map(curve => `details.post.toneMappings.${curve}`),
  ...BACKDROPS.map(backdrop => `details.settings.backdrops.${backdrop}`),
  ...TEXT_SIDES.map(side => `text.sides.${side}`),
  ...MIX_GROUPS.map(group => `sound.groups.${group}`),
  ...GRAPH_SHADING_MODELS.map(model => `material.shadingModels.${model}`),
  ...BLENDABLE_LOCATIONS.map(location => `material.blendableLocations.${location}`),
  ...PREVIEW_SHAPES.map(shape => SHAPE_LABELS[shape]),
  ...PALETTE_CATEGORIES.map(category => `material.categories.${category}`),
  'material.categories.recent',
  'material.categories.basic',
  ...paletteKinds(MATERIAL_TABLE, 'postProcess').flatMap(kind => [
    `material.nodeKinds.${kind}`,
    `material.nodeHints.${kind}`,
  ]),
  ...Object.keys(MATERIAL_TABLE.outputs).flatMap(output => [
    `material.outputs.${output}`,
    `material.outputHints.${output}`,
  ]),
  ...Object.values(MATERIAL_TABLE.nodes)
    .flatMap(spec => Object.keys(spec.props))
    .flatMap(prop => [`material.props.${prop}`, `material.propHints.${prop}`]),
  ...['scalar', 'vector', 'color', 'texture', 'switch'].map(
    type => `material.parameterHints.${type}`,
  ),
  ...TextureColorSpace.options.map(space => `material.colorSpaces.${space}`),
  // A node's menus, each word of the engine's own list or of `materialNodeProps.ts`.
  ...[...MATERIAL_TABLE.noiseFunctions, ...MATERIAL_TABLE.vectorNoiseFunctions].map(
    choice => `material.choices.noiseFunction.${choice}`,
  ),
  ...MATERIAL_TABLE.sceneTextures.map(choice => `material.choices.id.${choice}`),
  ...['mipMode', 'address', 'mode'].flatMap(prop =>
    (nodePropChoices(SPARSE_SAMPLE, prop) ?? []).map(
      choice => `material.choices.${prop}.${choice}`,
    ),
  ),
  // Shortcuts & mouse: the schemes, the fly modes, the scopes a key acts in.
  ...NAVIGATION_PRESETS.map(preset => `settings.navigationPreset.${preset}`),
  ...FLY_MODES.map(mode => `settings.navigationCustomFly.${mode}`),
  ...COMMAND_SCOPES.map(scope => `settings.scope.${scope}`),
  // A file's size, in the Content Browser and the image viewer.
  ...BYTE_UNITS.map(unit => `units.${unit}`),
  // The render quality panel: a label and a hint per preset, level, group and resolution mode.
  ...Object.entries({
    preset: QUALITY_WORDS.presets,
    level: QUALITY_WORDS.levels,
    group: QUALITY_WORDS.groups,
    mode: QUALITY_WORDS.modes,
  }).flatMap(([kind, names]) =>
    names.flatMap(name => [`quality.${kind}_${name}`, `quality.${kind}_${name}Hint`]),
  ),
  ...Scope.options.flatMap(scope => [`quality.scope_${scope}`, `quality.scope_${scope}Hint`]),
  // The start screen: each step of the scene's loading the engine names.
  ...Array.from(START_STEPS, step => `editorStart.steps.${step}`),
  // The start screen's tips: a title and two sentences each.
  ...START_TIPS.flatMap(tip => [`editorStart.tips.${tip}.title`, `editorStart.tips.${tip}.body`]),
  // The Output Log's filters: one word per level and per topic.
  ...LOG_LEVELS.map(level => `activity.levels.${level}`),
  ...LOG_TOPICS.map(topic => `activity.topics.${topic}`),
  // The generator: a cloud's name, a family's, an operation's, and a job's status.
  ...CLOUD_IDS.map(id => `aiClouds.${id}`),
  ...ROLE_FAMILIES.map(family => `families.${family}`),
  ...Object.values(CAPABILITIES_BY_FAMILY)
    .flat()
    .map(capability => `capabilities.${capability}`),
  ...JOB_STATUSES.map(status => `jobs.status.${status}`),
  // Details: a material's kinds and maps, a light's types, a camera's projections, and the
  // categories with the sentence under each.
  ...MATERIAL_KINDS.map(kind => `details.materialKinds.${kind}`),
  ...UV_MODES.map(mode => `details.uvModes.${mode}`),
  ...SHADING_MODELS.map(model => `details.shadingModels.${model}`),
  ...TRIGGER_SHAPES.map(shape => `details.triggerShapes.${shape}`),
  ...Object.keys(engineSchema.collision.profiles).map(
    profile => `details.collision.profiles.${profile}`,
  ),
  // A body's collision: what it takes part in, the channel it is, its shape (`auto`: the
  // geometry's own; the terrain's never offered).
  ...engineSchema.collision.enabled.map(mode => `details.collision.enabledModes.${mode}`),
  ...engineSchema.collision.engineChannels.map(channel => `details.collision.channels.${channel}`),
  ...['auto', ...meshBodyShapes(engineSchema.collision.shapes)].map(
    shape => `details.collision.shapes.${shape}`,
  ),
  // Edit › Modules: each module of the engine's table, its name and its sentence (the engine's
  // own where a bundle lacks them), and the words of what a project uses each module for.
  ...engineSchema.modules.flatMap(module => [
    `modules.names.${module.name}`,
    `modules.summaries.${module.name}`,
  ]),
  // The Settings window: each setting family of the engine's table, the title over its fields
  // (`EngineFamilies`, `fieldNeeds`, else its raw name; `qualityReading`, else spelled out).
  ...engineSchema.families.map(family => `settings.families.${family.name}`),
  ...Object.values(MODULE_USAGE)
    .flatMap(usage => usage({ levels: [], files: [] }))
    .flatMap(({ use }) => [`modules.uses.${use}_one`, `modules.uses.${use}_other`]),
  // How the game is played (the Game mode panel), and how a model animates.
  ...PlayerMode.options.map(mode => `details.settings.playerModes.${mode}`),
  ...ModelAnimation.shape.mode.options.map(mode => `character.actor.modes.${mode}`),
  ...JOINT_KINDS.map(joint => `details.jointKinds.${joint}`),
  ...JOINT_MOTORS.map(motor => `details.jointMotors.${motor}`),
  ...FIELD_WORDS.flatMap(words => [`inspector.fields.${words}`, `inspector.fieldHints.${words}`]),
  ...NEED_KEYS,
  ...SKY_GROUPS.flatMap(({ part, id }) => [
    `details.settings.skyGroups.${part}.${id}`,
    `details.settings.skyGroupHints.${part}.${id}`,
  ]),
  ...SIX_DOF_AXES.map(axis => `details.sixDofAxes.${axis}`),
  ...[...TEXTURE_SLOTS, ...PHYSICAL_SLOTS].map(slot => `inspector.fields.${slot}`),
  ...LIGHTS.flatMap(light => [`details.lights.${light}`, `lights.${light}Hint`]),
  ...CAMERA_PROJECTIONS.map(projection => `details.cameraProjections.${projection}`),
  ...SENSOR_CHOICES.map(sensor => `details.sensorPresets.${sensor}`),
  ...CATEGORIES.flatMap(category => [
    `details.categories.${category}`,
    `details.categoryHints.${category}`,
  ]),
  // Loading and HLOD: a layer file's views, the builders' notes, the loading distances, why the
  // scene's build leaves an actor out, and the simple stages.
  ...HLOD_LAYER_VIEWS.flatMap(view => [
    `game.scriptView.${view}`,
    `compile.hlodFile.viewHint.${view}`,
  ]),
  ...BUILDERS.map(builder => `compile.inspector.builderNotes.${builder}`),
  ...LOADING_PRESETS.map(preset => `compile.loading.presets.${preset.name}`),
  ...PartitionRefusal.options.map(reason => `details.partition.refused.${reason}`),
  ...STAGE_NAMES.flatMap(stage => [
    `details.hlod.stages.${stage}`,
    `details.hlod.stageHints.${stage}`,
  ]),
  // The particle system editor: its views, its stack's stages, modules and fields, the words of
  // their choices, and its templates in the « Nouveau… » window.
  ...PARTICLE_SYSTEM_VIEWS.flatMap(view => [
    `particles.document.view.${view}`,
    `particles.document.viewHint.${view}`,
  ]),
  ...PARTICLE_STAGES.flatMap(stage => [
    `particles.stages.${stage}`,
    `particles.stageHints.${stage}`,
  ]),
  ...MODULE_TYPES.flatMap(type => [`particles.modules.${type}`, `particles.moduleHints.${type}`]),
  ...MODULE_FIELD_NAMES.flatMap(name => [
    `particles.fields.${name}`,
    `particles.fieldHints.${name}`,
  ]),
  ...PARTICLE_NEEDS.map(need => `particles.needs.${need}`),
  ...LOOP_BEHAVIORS.flatMap(loop => [`particles.loops.${loop}`, `particles.loops.${loop}Hint`]),
  ...PARTICLE_BLENDS.flatMap(blend => [
    `particles.blends.${blend}`,
    `particles.blends.${blend}Hint`,
  ]),
  ...PARTICLE_PASSES.flatMap(pass => [`particles.passes.${pass}`, `particles.passes.${pass}Hint`]),
  ...LOCATION_SHAPES.flatMap(shape => [
    `particles.shapes.${shape}`,
    `particles.shapes.${shape}Hint`,
  ]),
  ...SPRITE_ALIGNMENTS.flatMap(one => [
    `particles.alignments.${one}`,
    `particles.alignments.${one}Hint`,
  ]),
  ...PARTICLE_RESPONSES.flatMap(one => [
    `particles.responses.${one}`,
    `particles.responses.${one}Hint`,
  ]),
  ...KILL_REGIONS.flatMap(one => [`particles.regions.${one}`, `particles.regions.${one}Hint`]),
  ...PARTICLE_DRAW_AS.flatMap(one => [`particles.drawAs.${one}`, `particles.drawAs.${one}Hint`]),
  ...PARTICLE_MESH_SHAPES.flatMap(one => [
    `particles.meshShapes.${one}`,
    `particles.meshShapes.${one}Hint`,
  ]),
  ...PARTICLE_MESH_FACINGS.flatMap(one => [
    `particles.meshFacings.${one}`,
    `particles.meshFacings.${one}Hint`,
  ]),
  ...PARTICLE_SORTS.flatMap(one => [`particles.sorts.${one}`, `particles.sorts.${one}Hint`]),
  ...PARTICLE_PARAMETER_TYPES.flatMap(type => [
    `particles.parameters.types.${type}`,
    `particles.parameters.typeHints.${type}`,
    `particles.parameters.stems.${type}`,
  ]),
  ...['starting', 'unsupported', 'failed'].map(status => `particles.preview.${status}`),
  // A model's Animation mode: where a motion is chosen from, a joint's role.
  ...['library', 'import', 'model'].flatMap(origin => [
    `character.document.origins.${origin}`,
    `character.document.originHints.${origin}`,
  ]),
  ...CHARACTER_NEED_KEYS,
  ...HUMANOID_ROLES.map(role => `character.retarget.roles.${role}`),
  // Its bone mapping: the two sides, the groups of roles, the retarget chains.
  ...['source', 'target'].flatMap(side => [
    `character.retarget.${side}`,
    `character.retarget.${side}BoneHint`,
    `character.retarget.${side}Alignment`,
  ]),
  ...['torso', 'arms', 'legs', 'fingers'].map(group => `character.retarget.groups.${group}`),
  ...CHAIN_NAMES.map(chain => `character.retarget.chainNames.${chain}`),
  // The library: a name and a sentence per starting point of every kind, a name per family.
  ...libraryKindsIn(undefined).flatMap(kind => [
    ...entriesOf(kind).flatMap(entry => [entry.caption, entry.hint]),
    ...familiesOf(kind).map(family => familyKey(family.id)),
  ]),
  ...['place', 'wear', 'open', 'palette'].map(note => `library.notes.${note}`),
  ...PARTICLE_TEMPLATES.flatMap(template => [
    `documents.particleTemplates.${template}`,
    `documents.particleTemplateHints.${template}`,
  ]),
  // The sky: its dials, each with the sentence that explains it, its projections, and the sizes
  // File › Export the sky offers.
  ...ADJUSTMENT_FIELDS.flatMap(field => [field.labelKey, field.hintKey]),
  ...Object.values(SKYBOX_VIEW_LABELS),
  ...FACE_SIZES.map(size => `skybox.exportFaces${size}`),
  // The data table editor: its views, a word and a line per column type, the templates, the bar's
  // tools and the row menu's, each a word and its hint.
  ...DATA_TABLE_VIEWS.flatMap(view => [
    `dataTable.document.view.${view}`,
    `dataTable.document.viewHint.${view}`,
  ]),
  ...DATA_COLUMN_TYPES.flatMap(type => [
    `dataTable.types.${type}`,
    `dataTable.typeHints.${type}`,
    `dataTable.columns.stems.${type}`,
  ]),
  ...DATA_TABLE_TEMPLATES.flatMap(template => [
    `documents.dataTableTemplates.${template}`,
    `documents.dataTableTemplateHints.${template}`,
  ]),
  ...['add', 'duplicate', 'remove', 'importCsv', 'exportCsv'].flatMap(tool => [
    `dataTable.bar.${tool}`,
    `dataTable.bar.${tool}Hint`,
  ]),
  ...['duplicate', 'moveUp', 'moveDown', 'copy', 'paste', 'remove'].flatMap(row => [
    `dataTable.menu.${row}`,
    `dataTable.menu.${row}Hint`,
  ]),
  'details.kinds.particleEffect',
  'place.descriptions.particleEffect',
  'place.categories.effects',
  // What a scene written as glTF loses, a line per family (`sceneActions.ts`).
  ...[
    ...['model', 'actor-kind', 'behaviour', 'light-files', 'light-kind', 'material-file'],
    ...['material-replaced', 'material-changed', 'picture', 'landscape', 'foliage'],
    ...['shadow', 'camera-look', 'scatter', 'surroundings', 'other'],
  ].map(family => `export.scene.losses.${family}`),
  // The Fog Sphere: its rows and what greys them.
  'details.kinds.fogSphere',
  'place.descriptions.fogSphere',
  ...Object.keys(FOG_SPHERE_DEFAULTS).flatMap(field => [
    `details.fogSphere.fields.${field}`,
    `details.fogSphere.fieldHints.${field}`,
  ]),
  // The Planar Reflection: its rows and what greys them.
  'details.kinds.planarReflection',
  'place.descriptions.planarReflection',
  ...Object.keys(PLANAR_REFLECTION_DEFAULTS).flatMap(field => [
    `details.planarReflection.fields.${field}`,
    `details.planarReflection.fieldHints.${field}`,
  ]),
  // The Cube Capture: its rows and its two shapes.
  'details.kinds.cubeCapture',
  'place.descriptions.cubeCapture',
  ...CubeCaptureShape.options.map(shape => `details.cubeCapture.shapes.${shape}`),
  ...Object.keys(CUBE_CAPTURE_DEFAULTS).flatMap(field => [
    `details.cubeCapture.fields.${field}`,
    `details.cubeCapture.fieldHints.${field}`,
  ]),
  // The Water: its looks, its sections, its rows and what greys them; and what cuts it.
  ...['water', 'waterExclusion'].flatMap(kind => [
    `details.kinds.${kind}`,
    `place.descriptions.${kind}`,
  ]),
  'engineFields.frameCost.costs',
  'engineFields.frameCost.saves',
  ...WATER_PRESET_NAMES.map(preset => `details.water.presets.${preset}`),
  ...[
    'main',
    'drawing',
    'drawingDetails',
    'quality',
    'waves',
    'floating',
    'camera',
    'advanced',
  ].flatMap(section => [
    `details.water.sections.${section}.title`,
    `details.water.sections.${section}.description`,
  ]),
  // Its two sides share one row, `details.water.size`.
  ...[...Object.keys(WATER_DEFAULTS), 'depth']
    .filter(field => field !== 'width' && field !== 'length')
    .flatMap(field => [`details.water.fields.${field}`, `details.water.fieldHints.${field}`]),
  ...WaterExclusionMode.options.map(mode => `details.waterExclusion.modes.${mode}`),
  'details.waterExclusion.fields.mode',
  'details.waterExclusion.fieldHints.mode',
  // The Sequence Player: placed among the cinematic actors, its starts, its ends and its rows.
  'details.kinds.sequencePlayer',
  'place.descriptions.sequencePlayer',
  'place.categories.cinematic',
  // The camera rail, placed among the cinematic actors, and its rows.
  'details.kinds.cameraRail',
  'place.descriptions.cameraRail',
  ...['mountPosition', 'lockOrientation'].flatMap(field => [
    `details.cameraRail.fields.${field}`,
    `details.cameraRail.fieldHints.${field}`,
  ]),
  // The camera crane, beside it, and its rows.
  'details.kinds.cameraCrane',
  'place.descriptions.cameraCrane',
  ...['armLength', 'armPitch', 'armYaw', 'lockMountPitch', 'lockMountYaw'].flatMap(field => [
    `details.cameraCrane.fields.${field}`,
    `details.cameraCrane.fieldHints.${field}`,
  ]),
  ...SEQUENCE_PLAYER_STARTS.map(start => `details.sequencePlayer.starts.${start}`),
  ...SEQUENCE_PLAYER_ENDS.map(end => `details.sequencePlayer.ends.${end}`),
  // An event's « then » says what it does by the same words.
  ...EVENT_THEN_KINDS.map(kind => `details.sequencePlayer.ends.${kind}`),
  ...['loop', 'playRate', 'pauseAtEnd', 'lockControls', 'hidePlayer', 'hideHud', 'skipKey'].flatMap(
    field => [
      `details.sequencePlayer.fields.${field}`,
      `details.sequencePlayer.fieldHints.${field}`,
    ],
  ),
  // The Sequence editor: a track's word and hint, and the name of each of its channels — a field's one
  // value is named after the field, a colour's channels are their own.
  ...OWN_PROPERTIES.flatMap(property => [
    `sequenceEditor.property.${property}`,
    `sequenceEditor.propertyHint.${property}`,
  ]),
  // « + Track » lists an actor's own tracks, then its settings under what holds each.
  ...['actor', ...FieldTarget.options].map(target => `sequenceEditor.targets.${target}`),
  ...[...OWN_PROPERTIES.map(property => ({ property })), LIGHT_COLOR].flatMap(kind =>
    trackFacts(kind).channels.flatMap(channel => [
      `sequenceEditor.channel.${channel}`,
      `sequenceEditor.channelHint.${channel}`,
    ]),
  ),
  ...INTERPOLATIONS.flatMap(value => [
    `sequenceEditor.interpolations.${value}`,
    `sequenceEditor.interpolations.${value}Hint`,
  ]),
  ...TANGENT_MODES.flatMap(value => [
    `sequenceEditor.tangentModes.${value}`,
    `sequenceEditor.tangentModes.${value}Hint`,
  ]),
  ...WEIGHT_MODES.flatMap(value => [
    `sequenceEditor.weightModes.${value}`,
    `sequenceEditor.weightModes.${value}Hint`,
  ]),
  ...CUT_BLENDS.flatMap(value => [
    `sequenceEditor.cutBlends.${value}`,
    `sequenceEditor.cutBlends.${value}Hint`,
  ]),
  // The key of a Details row, a sequence in front: not animated, animated, keyed at the head.
  ...['none', 'animated', 'keyed'].flatMap(state => [
    `sequenceEditor.fieldKey.${state}`,
    `sequenceEditor.fieldKey.${state}Hint`,
  ]),
]

/** Every component of the editor, as text: where a row's `prefix` is written. */
const COMPONENTS: Record<string, string> = import.meta.glob(['./**/*.tsx', '!./**/*.test.tsx'], {
  query: '?raw',
  import: 'default',
  eager: true,
})

describe('every key the editor composes', () => {
  it.each(LANGUAGES.map(language => language.code))('is in the %s bundle', code => {
    const missing = COMPOSED_KEYS.filter(key => typeof resolve(code, key) !== 'string')

    expect(missing).toEqual([])
  })

  // A list that came back empty would leave the check above green over nothing.
  it('reads every registry it names', () => {
    expect(COMPOSED_KEYS.length).toBeGreaterThan(60)
  })

  // A row's words are composed under its `prefix`, an explained row's sentences too (`…Hint`): a
  // prefix this list never names ships raw keys with every check above green. Each literal prefix
  // a component writes is held here by a word right under it — not by a deeper key (`roles.x`),
  // nor by a sentence alone. Which values a row lists is the code's, so a list's own line above
  // stays what holds each of its words.
  it('holds every prefix a choice row composes its words under', () => {
    const PREFIX = /\bprefix="([a-zA-Z][\w.]*[._])"/
    const code = Object.values(COMPONENTS)
    // Every literal prefix, then the explained ones: a choice row's props in any order.
    const rows = [
      ...code.flatMap(one =>
        [...one.matchAll(new RegExp(PREFIX, 'g'))].map(([, prefix]) => ({
          prefix,
          explained: false,
        })),
      ),
      ...code.flatMap(one =>
        [...one.matchAll(/<ChoiceRow\b[^]*?\/>/g)].flatMap(([element]) => {
          const prefix = PREFIX.exec(element)?.[1]
          return prefix && /\bexplained\b/.test(element) ? [{ prefix, explained: true }] : []
        }),
      ),
    ]
    const under = (prefix: string, sentence: boolean) =>
      COMPOSED_KEYS.some(key => {
        const rest = key.slice(prefix.length)
        return key.startsWith(prefix) && !rest.includes('.') && rest.endsWith('Hint') === sentence
      })
    const unheld = rows.flatMap(({ prefix, explained }) => [
      ...(under(prefix, false) ? [] : [prefix]),
      ...(explained && !under(prefix, true) ? [`${prefix}…Hint`] : []),
    ])

    expect(rows.length).toBeGreaterThan(30)
    expect(new Set(unheld)).toEqual(new Set())
  })
})
