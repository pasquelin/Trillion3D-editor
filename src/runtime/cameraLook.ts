import type { Camera, CameraPostProcessSettings } from 'trillion3d'
import { cachedOn } from '@/engines/core/cachedOn'
import type { FieldTrack } from '@/model/sequence'

/**
 * A camera's own post-process as a sequence's tracks key it (field tracks of target `post`). The
 * engine takes a camera's settings whole (`Camera.postProcessSettings`, checked and copied at each
 * write of other values) and its sequence player keys none of their fields (docs/fr/ecarts-moteur.md):
 * so each camera whose look a track keys holds one record, the settings it found with the keyed
 * values written in, and takes it once a frame at most, only after a keyed value changed
 * (`writeLook`) — from where the sequences' players stand their cameras once the tracks are written
 * (`createCutCameras().follow`). Nothing is made per frame.
 */

/** A camera's look as its tracks write it. */
type Look = {
  /** The fields its post-process sets, the keyed values written in: what the camera takes. */
  readonly held: Record<string, unknown>
  /** A keyed value changed since the camera last took it. */
  dirty: boolean
}

const looks = new WeakMap<Camera, Look>()

/** `held` made the camera's settings again: what it takes now, field by field. */
function readInto(held: Record<string, unknown>, camera: Camera): void {
  for (const field in held) delete held[field]
  const settings = camera.postProcessSettings
  if (!settings) return
  // `as`: the engine's frozen copy of the settings, a plain record read by name.
  const fields = settings as Readonly<Record<string, unknown>>
  for (const field in fields) held[field] = fields[field]
}

const lookOf = (camera: Camera): Look =>
  cachedOn(looks, camera, () => {
    const held: Record<string, unknown> = {}
    readInto(held, camera)
    return { held, dirty: false }
  })

/**
 * What a field track of `camera`'s look plays on: one number, as the engine's number track writes
 * it, through which the track sets its field — a flag at 0 or 1, an option by its rank in the
 * track's own list, a whole number rounded. A field the look leaves to the world reads NaN, which no
 * key holds: the track's first value is written all the same, and its restoring end, writing NaN
 * back, gives the field back to the world. Null for a colour, which no look holds.
 */
export function lookOwner(camera: Camera, track: FieldTrack): { value: number } | null {
  const { field, type } = track
  if (type === 'color' || type === 'linearColor') return null
  const options = track.options ?? []
  /** What the look takes of the number `next`; undefined for a rank past the list. */
  const taken = (next: number): unknown => {
    if (type === 'bool') return next >= 0.5
    if (type === 'enum') return options[Math.round(next)]
    return type === 'integer' ? Math.round(next) : next
  }
  const look = lookOf(camera)
  return {
    get value() {
      const held = look.held[field]
      if (held === undefined) return Number.NaN
      if (type === 'bool') return held === true ? 1 : 0
      if (type !== 'enum') return typeof held === 'number' ? held : Number.NaN
      const rank = typeof held === 'string' ? options.indexOf(held) : -1
      return rank < 0 ? Number.NaN : rank
    },
    set value(next: number) {
      const { held } = look
      if (Number.isNaN(next)) {
        if (!(field in held)) return
        delete held[field]
      } else {
        const value = taken(next)
        if (value === undefined || held[field] === value) return
        held[field] = value
      }
      look.dirty = true
    },
  }
}

/**
 * `camera` takes its look where a track changed it since it last did: once, whatever the tracks
 * that wrote. A value the engine refuses (a curve past its rule's bound) leaves the camera the
 * look it had, and the record what the camera holds.
 */
export function writeLook(camera: Camera): void {
  const look = looks.get(camera)
  if (!look?.dirty) return
  look.dirty = false
  try {
    // `as`: fields of the engine's own table, each value of the type its track keys by the table;
    // the engine checks them whole.
    camera.postProcessSettings = look.held as CameraPostProcessSettings
  } catch {
    readInto(look.held, camera)
  }
}
