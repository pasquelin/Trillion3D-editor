import { z } from 'zod'
import type { FoliagePainting, FoliageProcedural, FoliageType, Interval } from '@/model/foliage'
import type { SharedSettings } from '@/model/foliageAsset'
import { familiesFrom, idsOf, mergedFamilies, type IdIn } from '@/model/templateFamily'
import { foliageType } from './foliageDefaults'

type Patch = Pick<
  Parameters<typeof foliageType>[0],
  'painting' | 'placement' | 'instance' | 'procedural'
>

const range = (min: number, max: number): Interval => ({ min, max })

/** A plant that keeps its proportions across and draws its height apart: Z is up. */
const taller = (across: Interval, up: Interval): Partial<FoliagePainting> => ({
  scaling: 'lockXY',
  scaleX: across,
  scaleY: across,
  scaleZ: up,
})

/** Small things seen near: thinned with the engine's view distance quality, gone by `far` metres. */
const near = (start: number, far: number): Patch['instance'] => ({
  cullDistance: range(start, far),
  enableDensityScaling: true,
})

/** A tree in a procedural volume: slow, wide apart, shading what grows under it. */
const forestTree = (
  reach: number,
  rest: Partial<FoliageProcedural> = {},
): Partial<FoliageProcedural> => ({
  collisionRadius: reach / 2,
  shadeRadius: reach,
  numSteps: 6,
  initialSeedDensity: 0.5,
  averageSpreadDistance: reach * 2,
  spreadVariance: reach,
  seedsPerStep: 2,
  maxInitialAge: 10,
  maxAge: 20,
  overlapPriority: 1,
  proceduralScale: range(0.5, 1.4),
  ...rest,
})

/** What grows in the shade of a procedural volume's trees, under them in priority. */
const UNDERGROWTH: Partial<FoliageProcedural> = {
  collisionRadius: 0.2,
  shadeRadius: 0.2,
  canGrowInShade: true,
  spawnsInShade: true,
  overlapPriority: -1,
  proceduralScale: range(0.6, 1.2),
}

/**
 * What a new FoliageType asset opens on, from the « Nouveau… » window: `default` is the defaults
 * alone; the others are starting points on the same settings, set as the usual samples set them:
 * trees stand upright and apart, grass is dense, aligned and culled near, as a grass type's
 * varieties (400 a 10 m × 10 m, gone by 100 m); bushes and rocks sit between, rocks tilted and
 * sunk a little into the ground. None holds a model: the author drops a compiled one.
 */
const FAMILIES = {
  essentials: {
    default: {},
    tree: {
      painting: { density: 2, radius: 4, scaleX: { min: 0.8, max: 1.2 } },
      placement: { alignToNormal: false, groundSlopeAngle: { min: 0, max: 30 } },
    },
    bush: {
      painting: { density: 20, radius: 1, scaleX: { min: 0.7, max: 1.3 } },
      placement: { alignMaxAngle: 20, groundSlopeAngle: { min: 0, max: 40 } },
    },
    grass: {
      painting: { density: 400, scaleX: { min: 0.8, max: 1.2 } },
      placement: { groundSlopeAngle: { min: 0, max: 50 } },
      instance: { cullDistance: { min: 60, max: 100 } },
    },
    rock: {
      painting: { density: 5, radius: 1, scaleX: { min: 0.5, max: 2 } },
      placement: { randomPitchAngle: 15, zOffset: { min: -0.2, max: 0 } },
    },
  },
  trees: {
    conifer: {
      painting: { density: 3, radius: 3, scaleX: range(0.8, 1.4) },
      placement: {
        alignToNormal: false,
        randomPitchAngle: 2,
        groundSlopeAngle: range(0, 35),
        zOffset: range(-0.2, 0),
      },
      procedural: forestTree(4),
    },
    broadleaf: {
      painting: { density: 1.5, radius: 5, scaleX: range(0.8, 1.3) },
      placement: {
        alignToNormal: false,
        randomPitchAngle: 3,
        groundSlopeAngle: range(0, 25),
        zOffset: range(-0.15, 0),
      },
      procedural: forestTree(6),
    },
    palm: {
      painting: { density: 1, radius: 4, scaleX: range(0.8, 1.3) },
      placement: { alignToNormal: false, randomPitchAngle: 8, groundSlopeAngle: range(0, 20) },
      procedural: forestTree(3, { seedsPerStep: 1 }),
    },
    deadTree: {
      painting: { density: 0.3, radius: 8, scaleX: range(0.7, 1.2) },
      placement: {
        alignToNormal: false,
        randomPitchAngle: 12,
        groundSlopeAngle: range(0, 40),
        zOffset: range(-0.3, 0),
      },
    },
    sapling: {
      painting: { density: 8, radius: 1.5, scaleX: range(0.3, 0.7) },
      placement: { alignToNormal: false, randomPitchAngle: 4, groundSlopeAngle: range(0, 40) },
      instance: near(120, 180),
      procedural: { canGrowInShade: true, proceduralScale: range(0.3, 0.7) },
    },
    bamboo: {
      painting: { density: 60, radius: 0.5, ...taller(range(0.8, 1.2), range(0.8, 1.4)) },
      placement: { alignToNormal: false, randomPitchAngle: 4, groundSlopeAngle: range(0, 30) },
      instance: near(150, 220),
      procedural: {
        collisionRadius: 0.3,
        shadeRadius: 0.6,
        seedsPerStep: 6,
        averageSpreadDistance: 0.8,
        spreadVariance: 0.4,
      },
    },
  },
  shrubs: {
    hedge: {
      painting: { density: 40, radius: 0.6, ...taller(range(0.9, 1.1), range(0.8, 1.1)) },
      placement: { alignToNormal: false, randomYaw: false, groundSlopeAngle: range(0, 20) },
      instance: near(150, 220),
    },
    fern: {
      painting: { density: 60, radius: 0.4, scaleX: range(0.6, 1.2) },
      placement: { alignMaxAngle: 25, groundSlopeAngle: range(0, 50) },
      instance: near(50, 80),
      procedural: UNDERGROWTH,
    },
    desertScrub: {
      painting: { density: 6, radius: 1.5, scaleX: range(0.5, 1.2) },
      placement: { alignMaxAngle: 15, groundSlopeAngle: range(0, 35) },
      instance: near(120, 180),
    },
    cactus: {
      painting: { density: 1.2, radius: 3, scaleX: range(0.7, 1.4) },
      placement: { alignToNormal: false, randomPitchAngle: 3, groundSlopeAngle: range(0, 25) },
    },
    pricklyPear: {
      painting: { density: 5, radius: 1.2, scaleX: range(0.6, 1.2) },
      placement: { alignMaxAngle: 15, groundSlopeAngle: range(0, 35) },
      instance: near(100, 150),
    },
  },
  flowers: {
    wildflowers: {
      painting: { density: 250, radius: 0.1, scaleX: range(0.7, 1.2) },
      placement: { groundSlopeAngle: range(0, 40) },
      instance: near(50, 90),
    },
    flowerBed: {
      painting: { density: 500, radius: 0.12, scaleX: range(0.85, 1.1) },
      placement: { groundSlopeAngle: range(0, 15) },
      instance: near(40, 70),
    },
    tallFlowers: {
      painting: { density: 40, radius: 0.35, ...taller(range(0.9, 1.1), range(0.9, 1.4)) },
      placement: { alignToNormal: false, randomPitchAngle: 5, groundSlopeAngle: range(0, 25) },
      instance: near(60, 100),
    },
  },
  grasses: {
    tallGrass: {
      painting: { density: 300, ...taller(range(0.9, 1.2), range(0.9, 1.6)) },
      placement: { alignMaxAngle: 20, groundSlopeAngle: range(0, 45) },
      instance: near(50, 90),
    },
    lawnGrass: {
      painting: { density: 1200, scaleX: range(0.8, 1) },
      placement: { groundSlopeAngle: range(0, 40) },
      instance: near(30, 60),
    },
    dryGrass: {
      painting: { density: 120, radius: 0.15, ...taller(range(0.8, 1.2), range(0.6, 1.2)) },
      placement: { alignMaxAngle: 20, groundSlopeAngle: range(0, 45) },
      instance: near(50, 90),
    },
  },
  crops: {
    wheat: {
      painting: { density: 1500, scaleX: range(0.9, 1.05) },
      placement: { alignToNormal: false, groundSlopeAngle: range(0, 12) },
      instance: near(60, 110),
    },
    corn: {
      painting: { density: 70, radius: 0.45, ...taller(range(0.95, 1.05), range(0.85, 1.15)) },
      placement: { alignToNormal: false, groundSlopeAngle: range(0, 10) },
      instance: near(80, 130),
    },
    vineyard: {
      painting: { density: 25, radius: 1, scaleX: range(0.9, 1.1) },
      placement: { alignToNormal: false, randomYaw: false, groundSlopeAngle: range(0, 25) },
      instance: near(120, 180),
    },
  },
  groundCover: {
    mushrooms: {
      painting: { density: 12, radius: 0.25, scaleX: range(0.5, 1.6) },
      placement: { randomPitchAngle: 8, groundSlopeAngle: range(0, 35) },
      instance: near(25, 45),
      procedural: UNDERGROWTH,
    },
    moss: {
      painting: { density: 150, radius: 0.2, scaleX: range(0.7, 1.6) },
      placement: { zOffset: range(-0.02, 0), groundSlopeAngle: range(0, 70) },
      instance: near(30, 50),
      procedural: UNDERGROWTH,
    },
    leafLitter: {
      painting: { density: 400, scaleX: range(0.7, 1.2) },
      placement: { randomPitchAngle: 10, zOffset: range(0, 0.01), groundSlopeAngle: range(0, 40) },
      instance: near(20, 40),
    },
    twigs: {
      painting: { density: 40, radius: 0.1, scaleX: range(0.6, 1.3) },
      placement: { randomPitchAngle: 5, groundSlopeAngle: range(0, 40) },
      instance: near(20, 40),
    },
  },
  rocks: {
    pebbles: {
      painting: { density: 300, radius: 0.06, scaleX: range(0.4, 1.2) },
      placement: { randomPitchAngle: 30, zOffset: range(-0.02, 0), groundSlopeAngle: range(0, 40) },
      instance: near(25, 50),
    },
    stones: {
      painting: { density: 20, radius: 0.4, scaleX: range(0.5, 1.4) },
      placement: { randomPitchAngle: 25, zOffset: range(-0.05, 0), groundSlopeAngle: range(0, 45) },
      instance: near(80, 130),
    },
    boulders: {
      painting: { density: 1, radius: 4, scaleX: range(1, 3.5) },
      placement: {
        alignToNormal: false,
        randomPitchAngle: 25,
        zOffset: range(-0.6, -0.1),
        groundSlopeAngle: range(0, 45),
      },
    },
    scree: {
      painting: { density: 60, radius: 0.25, scaleX: range(0.4, 1.5) },
      placement: {
        randomPitchAngle: 20,
        zOffset: range(-0.05, 0),
        groundSlopeAngle: range(30, 60),
      },
      instance: near(80, 120),
    },
    driftwood: {
      painting: { density: 2, radius: 2, scaleX: range(0.6, 1.4) },
      placement: {
        randomPitchAngle: 12,
        zOffset: range(-0.05, 0),
        groundSlopeAngle: range(0, 15),
        height: range(-0.5, 2),
      },
      instance: near(80, 120),
    },
  },
  aquatic: {
    reeds: {
      painting: { density: 200, radius: 0.08, ...taller(range(0.9, 1.1), range(0.9, 1.6)) },
      placement: {
        alignToNormal: false,
        randomPitchAngle: 6,
        groundSlopeAngle: range(0, 15),
        height: range(-0.6, 1.2),
      },
      instance: near(50, 90),
    },
    seaweed: {
      painting: { density: 40, radius: 0.2, ...taller(range(0.8, 1.2), range(0.7, 1.5)) },
      placement: {
        alignToNormal: false,
        groundSlopeAngle: range(0, 40),
        height: range(-40, -0.5),
      },
      instance: near(40, 70),
    },
    kelp: {
      painting: { density: 8, radius: 1, ...taller(range(0.9, 1.1), range(1, 2.5)) },
      placement: {
        alignToNormal: false,
        randomPitchAngle: 4,
        groundSlopeAngle: range(0, 30),
        height: range(-60, -3),
      },
      instance: near(60, 100),
    },
    lilyPads: {
      painting: { density: 20, radius: 0.6, scaleX: range(0.6, 1.3) },
      placement: {
        alignToNormal: false,
        groundSlopeAngle: range(0, 5),
        height: range(-0.2, 0.2),
      },
      instance: near(60, 100),
    },
    coral: {
      painting: { density: 6, radius: 1, scaleX: range(0.5, 1.6) },
      placement: {
        alignToNormal: false,
        randomPitchAngle: 15,
        groundSlopeAngle: range(0, 35),
        height: range(-30, -1),
      },
      instance: near(60, 100),
    },
  },
  urban: {
    urbanLitter: {
      painting: { density: 15, radius: 0.2, scaleX: range(0.7, 1.2) },
      placement: { groundSlopeAngle: range(0, 25) },
      instance: near(25, 50),
    },
    rubble: {
      painting: { density: 30, radius: 0.3, scaleX: range(0.4, 1.5) },
      placement: { randomPitchAngle: 40, zOffset: range(-0.05, 0), groundSlopeAngle: range(0, 40) },
      instance: near(60, 100),
    },
    debris: {
      painting: { density: 6, radius: 0.8, scaleX: range(0.6, 1.4) },
      placement: {
        alignMaxAngle: 30,
        randomPitchAngle: 30,
        zOffset: range(-0.05, 0),
        groundSlopeAngle: range(0, 35),
      },
      instance: near(80, 130),
    },
  },
} satisfies Record<string, Record<string, Patch>>

const PATCHES: Record<IdIn<typeof FAMILIES>, Patch> = mergedFamilies(FAMILIES)

export type FoliageTemplate = IdIn<typeof FAMILIES>
export const FOLIAGE_TEMPLATES = idsOf(PATCHES)
export const FoliageTemplate = z.enum(FOLIAGE_TEMPLATES)

export const FOLIAGE_FAMILIES = familiesFrom(FAMILIES)

/** The settings a template gives an asset, with the model it draws (empty for none yet). */
export function templateSettings(template: FoliageTemplate, mesh = ''): SharedSettings {
  const type: FoliageType = foliageType({ id: 'template', mesh, ...PATCHES[template] })
  const { painting, placement, instance, procedural } = type
  return { mesh, painting, placement, instance, procedural }
}
