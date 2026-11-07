import {
  mdiAxisArrow,
  mdiCalculatorVariantOutline,
  mdiEarth,
  mdiFunctionVariant,
  mdiImageOutline,
  mdiNumeric,
  mdiPaletteSwatchOutline,
  mdiShapeOutline,
  mdiSineWave,
  mdiTuneVariant,
  mdiVectorLine,
  mdiWrenchOutline,
} from '@mdi/js'
import { categoryOf } from '@/model/materialNodeTable'

/**
 * How a family of nodes is told apart: its glyph and its hue, one of the theme's own, each family
 * its own. The palette's rows wear them on a tile (`IconTile`), its menu on the glyph, and the
 * graph's nodes as their header's tint: a node found in the palette is the colour it lands in. None
 * wears the violet of the material's own node, nor `info`, which is the selection's accent blue.
 * Spelled out in full because Tailwind only draws the classes it can read in the source.
 */
export type FamilyLook = { icon: string; ink: string; tile: string; header: string }

/** What belongs to no family keeps the neutral grey: it is the one hue that says nothing. */
const OTHER: FamilyLook = {
  icon: mdiShapeOutline,
  ink: 'text-muted',
  tile: 'bg-muted/15',
  header: 'bg-muted/30',
}

const FAMILY_LOOK: Record<string, FamilyLook> = {
  parameters: {
    icon: mdiTuneVariant,
    ink: 'text-success',
    tile: 'bg-success/15',
    header: 'bg-success/30',
  },
  functions: {
    icon: mdiFunctionVariant,
    ink: 'text-domain-animation',
    tile: 'bg-domain-animation/15',
    header: 'bg-domain-animation/30',
  },
  constants: {
    icon: mdiNumeric,
    ink: 'text-warning',
    tile: 'bg-warning/15',
    header: 'bg-warning/30',
  },
  textures: {
    icon: mdiImageOutline,
    ink: 'text-error',
    tile: 'bg-error/15',
    header: 'bg-error/30',
  },
  coordinates: {
    icon: mdiAxisArrow,
    ink: 'text-domain-input',
    tile: 'bg-domain-input/15',
    header: 'bg-domain-input/30',
  },
  world: {
    icon: mdiEarth,
    ink: 'text-domain-skyboxes',
    tile: 'bg-domain-skyboxes/15',
    header: 'bg-domain-skyboxes/30',
  },
  math: {
    icon: mdiCalculatorVariantOutline,
    ink: 'text-domain-data',
    tile: 'bg-domain-data/15',
    header: 'bg-domain-data/30',
  },
  waves: {
    icon: mdiSineWave,
    ink: 'text-domain-gui',
    tile: 'bg-domain-gui/15',
    header: 'bg-domain-gui/30',
  },
  vectors: {
    icon: mdiVectorLine,
    ink: 'text-domain-code',
    tile: 'bg-domain-code/15',
    header: 'bg-domain-code/30',
  },
  color: {
    icon: mdiPaletteSwatchOutline,
    ink: 'text-domain-effects',
    tile: 'bg-domain-effects/15',
    header: 'bg-domain-effects/30',
  },
  utility: {
    icon: mdiWrenchOutline,
    ink: 'text-domain-model',
    tile: 'bg-domain-model/15',
    header: 'bg-domain-model/30',
  },
  other: OTHER,
}

/** The look of the family a node kind belongs to. */
export const familyLook = (kind: string): FamilyLook => FAMILY_LOOK[categoryOf(kind)] ?? OTHER
