import {
  mdiAccountOutline,
  mdiCircleDouble,
  mdiCircleHalfFull,
  mdiCone,
  mdiCube,
  mdiCreation,
  mdiArrowTopRightThin,
  mdiBone,
  mdiCrane,
  mdiCubeScan,
  mdiCylinder,
  mdiFolderOutline,
  mdiLightbulbGroupOutline,
  mdiLightbulbOn,
  mdiLightbulbOutline,
  mdiLinkVariant,
  mdiMirrorRectangle,
  mdiPanoramaSphereOutline,
  mdiMovieOpenPlayOutline,
  mdiPill,
  mdiShapeOutline,
  mdiSphere,
  mdiSpeaker,
  mdiSpotlightBeam,
  mdiSurroundSound,
  mdiSquareOutline,
  mdiTarget,
  mdiTelevisionAmbientLight,
  mdiVectorCurve,
  mdiVideoOutline,
  mdiWaterOff,
  mdiWaves,
  mdiWeatherFog,
  mdiWeatherSunny,
} from '@mdi/js'
import type { Actor, ActorKind, LightType, Shape } from '@/model/level'

/**
 * AI Desktop Studio's glyphs (`meshPrimitives.ts`, `lightTypes.ts`, `nodeKinds.ts`): the same in
 * the Outliner, Place Actors and the viewport's Add menus. The cone and the trigger are the
 * editor's own — the studio has neither.
 */
export const SHAPE_ICONS: Record<Shape, string> = {
  box: mdiCube,
  sphere: mdiSphere,
  cylinder: mdiCylinder,
  cone: mdiCone,
  torus: mdiCircleDouble,
  plane: mdiSquareOutline,
  capsule: mdiPill,
}

export const LIGHT_ICONS: Record<LightType, string> = {
  directional: mdiWeatherSunny,
  point: mdiLightbulbOn,
  spot: mdiSpotlightBeam,
  rectArea: mdiTelevisionAmbientLight,
  ambient: mdiLightbulbGroupOutline,
  hemisphere: mdiCircleHalfFull,
}

/** One per kind; a shape and a light are drawn by their own glyph, these name the family. */
export const KIND_ICONS: Record<ActorKind, string> = {
  mesh: mdiShapeOutline,
  light: mdiLightbulbOutline,
  camera: mdiVideoOutline,
  group: mdiFolderOutline,
  bone: mdiBone,
  // The arm as the view draws it: a red line out to where its camera hangs.
  armCamera: mdiArrowTopRightThin,
  // The rail as the view draws it: a curve through its points.
  cameraRail: mdiVectorCurve,
  // The crane as the view draws it: an arm swung out over its base.
  cameraCrane: mdiCrane,
  bodyCapsule: mdiPill,
  playerStart: mdiAccountOutline,
  trigger: mdiTarget,
  model: mdiCubeScan,
  constraint: mdiLinkVariant,
  particleEffect: mdiCreation,
  ambientSound: mdiSpeaker,
  audioVolume: mdiSurroundSound,
  fogSphere: mdiWeatherFog,
  planarReflection: mdiMirrorRectangle,
  cubeCapture: mdiPanoramaSphereOutline,
  water: mdiWaves,
  waterExclusion: mdiWaterOff,
  sequencePlayer: mdiMovieOpenPlayOutline,
}

/**
 * Each kind's hue, the author's choice over the studio's neutral glyphs: the glyph's ink, and the
 * soft fill of the tile Place Actors sets it on. One table, so a kind wears one colour everywhere.
 * Written out whole: Tailwind reads class names from the source, never assembled ones.
 */
export const KIND_TINTS: Record<ActorKind, { ink: string; tile: string }> = {
  mesh: { ink: 'text-domain-3d', tile: 'bg-domain-3d/15' },
  light: { ink: 'text-warning', tile: 'bg-warning/15' },
  camera: { ink: 'text-domain-video', tile: 'bg-domain-video/15' },
  group: { ink: 'text-muted', tile: 'bg-muted/15' },
  // A model's own part, as a mesh of its file is.
  bone: { ink: 'text-domain-model', tile: 'bg-domain-model/15' },
  // The view's colours for the two: the arm's red line, the body's blue capsule.
  armCamera: { ink: 'text-danger', tile: 'bg-danger/15' },
  // A cinematic rig, in the sequences' hue as the view draws it.
  cameraRail: { ink: 'text-domain-sequences', tile: 'bg-domain-sequences/15' },
  cameraCrane: { ink: 'text-domain-sequences', tile: 'bg-domain-sequences/15' },
  bodyCapsule: { ink: 'text-info', tile: 'bg-info/15' },
  playerStart: { ink: 'text-accent-ink', tile: 'bg-accent-ink/15' },
  trigger: { ink: 'text-domain-skyboxes', tile: 'bg-domain-skyboxes/15' },
  // The two that show an asset wear its kind's hue (`KIND_INK`): a model, a particle system.
  model: { ink: 'text-domain-model', tile: 'bg-domain-model/15' },
  constraint: { ink: 'text-success', tile: 'bg-success/15' },
  particleEffect: { ink: 'text-domain-effects', tile: 'bg-domain-effects/15' },
  ambientSound: { ink: 'text-domain-audio', tile: 'bg-domain-audio/15' },
  audioVolume: { ink: 'text-domain-audio', tile: 'bg-domain-audio/15' },
  fogSphere: { ink: 'text-domain-effects', tile: 'bg-domain-effects/15' },
  planarReflection: { ink: 'text-domain-effects', tile: 'bg-domain-effects/15' },
  cubeCapture: { ink: 'text-domain-effects', tile: 'bg-domain-effects/15' },
  water: { ink: 'text-domain-effects', tile: 'bg-domain-effects/15' },
  waterExclusion: { ink: 'text-domain-effects', tile: 'bg-domain-effects/15' },
  // What it plays wears its hue: a Level Sequence's.
  sequencePlayer: { ink: 'text-domain-sequences', tile: 'bg-domain-sequences/15' },
}

/** The studio's `iconOf`: what a row of this actor shows. */
export function iconOf(actor: Actor): string {
  if (actor.kind === 'mesh') return SHAPE_ICONS[actor.shape]
  if (actor.kind === 'light') return LIGHT_ICONS[actor.light]
  return KIND_ICONS[actor.kind]
}
