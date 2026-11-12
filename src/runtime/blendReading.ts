import type { GraphBlend, GraphReadingOptions } from 'trillion3d'
import type { BlendMode, MaterialFile } from '@/model/materialAsset'

/**
 * Each blend mode as the engine has it: how its passes read it (`reading`: opaque, cut by its mask,
 * held out or composed as such, or mixed) and the `blending` a see-through surface is drawn with.
 */
const MODES: Record<BlendMode, { reading: GraphBlend; blending?: string }> = {
  opaque: { reading: 'opaque' },
  masked: { reading: 'mask' },
  translucent: { reading: 'blend', blending: 'normal' },
  additive: { reading: 'blend', blending: 'additive' },
  modulate: { reading: 'blend', blending: 'multiply' },
  alphaComposite: { reading: 'alphaComposite', blending: 'alphaComposite' },
  alphaHoldout: { reading: 'alphaHoldout', blending: 'alphaHoldout' },
}

/** The `blending` a see-through mode is drawn with; none for the opaque and the cut-out. */
export const blendingOf = (mode: BlendMode): string | undefined => MODES[mode].blending

/** What a file's blend is read from: its blend mode, and its surface's kind where it is known
 *  (an instance whose parent cannot be read has none: no shadow catcher is assumed). */
type BlendedFile = {
  surface?: Pick<MaterialFile['surface'], 'kind'>
  properties: Pick<MaterialFile['properties'], 'blendMode'>
}

/** Whether the blend mode counts: a shadow catcher is always blended (`blendFields`). */
export const blendsOwnWay = (file: Pick<BlendedFile, 'surface'>): boolean =>
  file.surface?.kind !== 'shadow'

type BlendKind = { kind: GraphBlend | 'shadow'; reading: GraphBlend }

/**
 * How a file's blend is read, the one place of the shadow catcher's rule: it is always blended
 * whatever its mode says (`kind` says `'shadow'`, `reading` `'blend'`); any other is its mode's.
 */
export const blendKindOf = (file: BlendedFile): BlendKind => {
  if (!blendsOwnWay(file)) return { kind: 'shadow', reading: 'blend' }
  const { reading } = MODES[file.properties.blendMode]
  return { kind: reading, reading }
}

/** How the engine's passes read a file's blend. */
export const blendReadingOf = (file: BlendedFile): GraphBlend => blendKindOf(file).reading

/** Whether a surface of `kind` is lit: `basic` is the engine's unlit one. */
export const isLit = (kind: MaterialFile['surface']['kind']): boolean => kind !== 'basic'

/** How a surface wearing the file reads its graph (`GraphReadingOptions`). */
export const readingOf = (
  file: BlendedFile & { surface: Pick<MaterialFile['surface'], 'kind'> },
): GraphReadingOptions => ({
  blend: blendReadingOf(file),
  lit: isLit(file.surface.kind),
})

/** Whether a file draws over what is behind it, in the transparent pass: any blend but the opaque
 *  and the cut-out, a shadow catcher included. */
export const drawsSeeThrough = (file: BlendedFile): boolean => {
  const blend = blendReadingOf(file)
  return blend !== 'opaque' && blend !== 'mask'
}
