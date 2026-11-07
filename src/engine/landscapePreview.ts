import type { GuideHandle, World } from 'trillion3d'
import { cachedToken } from '@/engines/core/palette'
import { componentLayout, type ComponentGrid } from '@/features/landscape/landscapeComponents'
import { createGuideSet } from './viewAids'

/** What « Nouveau paysage » is about to make: its components, and the floor height it starts at. */
export type LandscapeDraft = ComponentGrid & { min: number }

/** Lines drawn as flat `[x, y, z, x, y, z…]` segment pairs, the shape `guides.lines` takes. */
type LandscapePreviewLines = { outline: number[]; components: number[]; quads: number[] }

/**
 * Past this many lines a side the quads stop reading as squares and turn into a grey fill, so a
 * fine terrain shows every second, fourth… quad instead.
 */
const MOST_QUAD_LINES = 64

/** Over the floor it lies on: at the same height the editor's own grid would cover it. */
const LIFT = 0.03

const OUTLINE_WIDTH = 3
const COMPONENT_WIDTH = 2

/**
 * The New landscape preview: the terrain-to-be as a grid on the ground, before Create — its
 * edge, its components, and the quads inside them. Centred on the origin and flat at the low
 * height, as `terrain.create` lays it when given no origin.
 */
export function landscapePreviewLines({ min, ...grid }: LandscapeDraft): LandscapePreviewLines {
  const { grain } = grid
  const { size, samples } = componentLayout(grid)
  const halfX = size.x / 2
  const halfZ = size.z / 2
  const y = min + LIFT
  const segment = (ax: number, az: number, bx: number, bz: number) => [ax, y, az, bx, y, bz]
  const quadsX = Math.max(1, samples.x - 1)
  const quadsZ = Math.max(1, samples.z - 1)

  /** The inner lines every `every` quads; the outline draws both edges. */
  const lines = (every: number, skip: (quad: number) => boolean) => {
    const drawn: number[] = []
    for (let quad = every; quad < quadsX; quad += every)
      if (!skip(quad)) {
        const x = -halfX + (quad / quadsX) * size.x
        drawn.push(...segment(x, -halfZ, x, halfZ))
      }
    for (let quad = every; quad < quadsZ; quad += every)
      if (!skip(quad)) {
        const z = -halfZ + (quad / quadsZ) * size.z
        drawn.push(...segment(-halfX, z, halfX, z))
      }
    return drawn
  }

  const onBorder = (quad: number) => quad % grain === 0
  // Thinned by a power of two, so the quads kept still fall on every component's border.
  let every = 1
  while (Math.max(quadsX, quadsZ) / every > MOST_QUAD_LINES && every < grain) every *= 2

  return {
    outline: [
      ...segment(-halfX, -halfZ, halfX, -halfZ),
      ...segment(halfX, -halfZ, halfX, halfZ),
      ...segment(halfX, halfZ, -halfX, halfZ),
      ...segment(-halfX, halfZ, -halfX, -halfZ),
    ],
    components: lines(grain, () => false),
    // Hidden once even the thinned quads would crowd a component: its border says enough.
    quads: Math.max(quadsX, quadsZ) / every > MOST_QUAD_LINES ? [] : lines(every, onBorder),
  }
}

/** The preview in a world: shown while « Nouveau paysage » is open, redrawn as it is typed. */
export function createLandscapePreview(world: World) {
  const guides = createGuideSet(world)
  return {
    show(draft: LandscapeDraft) {
      guides.draw(JSON.stringify(draft), () => {
        const { outline, components, quads } = landscapePreviewLines(draft)
        // Green: the one colour the level, the editor grid and the axes never use.
        const color = cachedToken('--color-success') || '#57a773'
        const drawn: GuideHandle[] = [
          world.guides.lines({ positions: outline, color, width: OUTLINE_WIDTH }),
        ]
        if (components.length > 0)
          drawn.push(world.guides.lines({ positions: components, color, width: COMPONENT_WIDTH }))
        if (quads.length > 0) drawn.push(world.guides.lines({ positions: quads, color }))
        return drawn
      })
    },
    dispose: guides.dispose,
  }
}
