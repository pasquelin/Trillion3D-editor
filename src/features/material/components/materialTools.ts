import {
  mdiCropFree,
  mdiCommentTextOutline,
  mdiCubeOutline,
  mdiCylinder,
  mdiFitToScreenOutline,
  mdiImageArea,
  mdiLayersOutline,
  mdiPanoramaOutline,
  mdiRotate360,
  mdiSphere,
  mdiSquareOutline,
  mdiVectorCircleVariant,
} from '@mdi/js'
import type { ToolbarItem, ToolMode } from '@/components/Toolbar/tools'
import {
  PREVIEW_SHAPES,
  type MaterialDomain,
  type MaterialPreview,
  type PreviewShape,
} from '@/model/materialAsset'

/**
 * The material editor's two bars: the preview's — AI Desktop Studio's `materialTools` (support,
 * background, spin, recentre: its glyphs and its texts) — and the graph's: « Zoom to fit », the
 * nodes' previews, a comment box and « Create Material Instance ».
 */

/** ADS's `SHAPE_ICONS`. */
const SHAPE_ICONS: Record<PreviewShape, string> = {
  sphere: mdiSphere,
  box: mdiCubeOutline,
  cylinder: mdiCylinder,
  plane: mdiSquareOutline,
  torusKnot: mdiVectorCircleVariant,
}

/** ADS's `SHAPE_LABELS`. */
export const SHAPE_LABELS: Record<PreviewShape, string> = {
  sphere: 'material.shapeSphere',
  box: 'material.shapeBox',
  cylinder: 'material.shapeCylinder',
  plane: 'material.shapePlane',
  torusKnot: 'material.shapeKnot',
}

const shapeModes = (): readonly ToolMode[] =>
  PREVIEW_SHAPES.map(shape => ({
    id: shape,
    labelKey: SHAPE_LABELS[shape],
    descriptionKey: 'material.previewShapeHint',
    icon: SHAPE_ICONS[shape],
  }))

type PreviewToolsInput = {
  preview: MaterialPreview
  /** A light function is seen through a light, on no shape; a volume always in its fog. */
  domain: MaterialDomain
}

/** The preview's bar: what the material is seen on, and from where. */
export function previewTools({ preview, domain }: PreviewToolsInput): ToolbarItem[] {
  const lightFunction = domain === 'lightFunction'
  return [
    {
      id: 'shape',
      labelKey: 'material.support',
      descriptionKey: 'material.supportHint',
      icon: SHAPE_ICONS[preview.shape],
      modes: shapeModes(),
      activeMode: preview.shape,
      unavailable: lightFunction,
    },
    {
      id: 'background',
      labelKey: 'material.showBackground',
      descriptionKey: 'material.showBackgroundHint',
      icon: mdiPanoramaOutline,
      separatorBefore: true,
      pressed: preview.background,
      unavailable: lightFunction || domain === 'volume',
    },
    {
      id: 'spin',
      labelKey: 'material.autoSpin',
      descriptionKey: 'material.autoSpinHint',
      icon: mdiRotate360,
      pressed: preview.spin,
      unavailable: lightFunction,
    },
    {
      id: 'frame',
      labelKey: 'material.frame',
      descriptionKey: 'material.frameHint',
      icon: mdiCropFree,
      separatorBefore: true,
    },
  ]
}

type GraphToolsInput = {
  /** Whether the graph's nodes draw their values. */
  previews: boolean
  /** A material function makes no instance: it is called, not worn. */
  inFunction: boolean
}

/** The graph's bar, beside the graph it acts on. */
export function graphTools({ previews, inFunction }: GraphToolsInput): ToolbarItem[] {
  return [
    {
      id: 'fitGraph',
      labelKey: 'material.fitGraph',
      descriptionKey: 'material.fitGraphHint',
      icon: mdiFitToScreenOutline,
      acts: true,
    },
    {
      id: 'nodePreviews',
      labelKey: 'material.nodePreviews',
      descriptionKey: 'material.nodePreviewsHint',
      icon: mdiImageArea,
      pressed: previews,
    },
    {
      id: 'addComment',
      labelKey: 'material.addComment',
      descriptionKey: 'material.addCommentHint',
      icon: mdiCommentTextOutline,
      shortcut: 'C',
      acts: true,
    },
    {
      id: 'createInstance',
      labelKey: 'material.createInstance',
      descriptionKey: 'material.createInstanceHint',
      icon: mdiLayersOutline,
      separatorBefore: true,
      acts: true,
      unavailable: inFunction,
    },
  ]
}

/** The bar hands back a plain string; this is where a shape row becomes one of ours again. */
export function shapeFrom(modeId: string): PreviewShape | null {
  return PREVIEW_SHAPES.find(shape => shape === modeId) ?? null
}

/** ADS's `nextIn`: a click on a group steps to its next entry, hovering shows them all. */
export function nextIn<T>(values: readonly T[], current: T): T {
  const at = values.indexOf(current)
  const next = values[(at + 1) % values.length]
  return next === undefined ? current : next
}
