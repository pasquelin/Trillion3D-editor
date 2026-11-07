import { SKY_PARTS, type Sky, type SkyPartName } from './level'

/**
 * The parts of the sky a person cannot see without another. Clouds with the air off are at best
 * dark smudges on a flat colour, and nothing at all under a fog; the file keeps them, so they come
 * back with their settings once the air does.
 */
export const SKY_PART_NEEDS: Partial<Record<SkyPartName, SkyPartName>> = { clouds: 'atmosphere' }

/**
 * The part this one lacks, if any. A part the sky does not name is on, and a sky that is only on or
 * off has no parts to lack.
 */
export const skyPartWaitsOn = (sky: Sky, part: SkyPartName): SkyPartName | undefined => {
  if (typeof sky === 'boolean') return undefined
  const need = SKY_PART_NEEDS[part]
  return need !== undefined && sky[need] === false ? need : undefined
}

/** The sky as the engine is given it, in the editor and in the game alike. */
export function skyAsDrawn(sky: Sky): Sky {
  if (typeof sky === 'boolean') return sky
  const out = SKY_PARTS.filter(part => sky[part] !== false && skyPartWaitsOn(sky, part))
  return out.length ? { ...sky, ...Object.fromEntries(out.map(part => [part, false])) } : sky
}
