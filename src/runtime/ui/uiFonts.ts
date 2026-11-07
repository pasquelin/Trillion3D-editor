import { cachedOn } from '@/engines/core/cachedOn'
import { EMBEDDED_FONTS } from '@shared/domain/font'

/**
 * The faces an interface is set in by default, put in the page once: the editor serves them from
 * `fonts/`, an exported game carries the same folder. Until they land, the measure and the page
 * fall back alike (`cssFontOf`), and the caller lays out again when this settles.
 */
const held = new WeakMap<Document, Promise<void>>()

export const loadUiFonts = (owner: Document, base: string): Promise<void> =>
  cachedOn(held, owner, () =>
    typeof FontFace === 'undefined' ? Promise.resolve() : addFaces(owner, base),
  )

async function addFaces(owner: Document, base: string): Promise<void> {
  const faces = EMBEDDED_FONTS.map(font => new FontFace(font.family, `url("${base}${font.file}")`))
  for (const face of faces) owner.fonts.add(face)
  // A face that fails to load leaves its fallback in place; the interface still reads.
  await Promise.all(faces.map(face => face.load().catch(() => null)))
}
