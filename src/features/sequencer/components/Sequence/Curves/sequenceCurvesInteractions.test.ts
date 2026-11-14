import { beforeAll, beforeEach, describe, expect, it } from 'vitest'
import { SECOND, snapToFrame } from '@shared/domain/time'
import { snap } from '@shared/numeric'
import type { EngineSchema, FieldSchema } from '@/engine/engineSchema'
import { i18n } from '@/i18n/i18n'
import fieldWords from '@/i18n/fr/engineFields.json'
import { actionNamed, onAction, registerActions } from '@/core/actions/registry'
import {
  emptySequence,
  LIGHT_COLOR,
  LIGHT_INTENSITY,
  type FieldType,
  type Sequence,
  type SequenceTrack,
  type TrackKind,
} from '@/model/sequence'
import { ensureTrack, setKeys, trackById } from '@/model/sequenceEdits'
import { useProjectStore } from '@/stores/project'
import { memoryFileSystem } from '@/testing/memoryFs-fixtures'
import { SEQUENCE_ACTIONS } from '../../../actions'
import { sequenceDocuments } from '../../../sequenceDocuments'
import {
  commitCurveGrab,
  curveDragged,
  heldValue,
  keyDragged,
  valueWordsOf,
  type CurveGrab,
} from './sequenceCurvesInteractions'
import schemaText from '../../../../../../public/engine/schema.json?raw'

/** The schema the editor fetches, as `pnpm engine:schema` wrote it from the engine's tables. */
const schema: EngineSchema = JSON.parse(schemaText)

// The words Details shows an engine field's choices by, loaded as a form asks for them.
i18n.addResourceBundle('fr', 'translation', fieldWords, true, true)

const PATH = 'Sequences/Intro.seq.json'
const lamp = { id: 'lamp', name: 'Lamp' }

/** A light's colour keyed at 1 s, each channel its own curve. */
function keyed(): { sequence: Sequence; trackId: string } {
  let serial = 0
  const made = ensureTrack(emptySequence('custom', null), lamp, LIGHT_COLOR, () => `id${++serial}`)
  return {
    trackId: made.trackId,
    sequence: setKeys(made.sequence, made.trackId, SECOND, [1, 0.5, 0], 'linear'),
  }
}

/** Each channel's keys, as time and value. */
const curves = (sequence: Sequence, trackId: string) =>
  trackById(sequence, trackId)?.track.channels.map(channel =>
    channel.keys.map(key => [key.time / SECOND, key.value]),
  )

/** The green channel's key dragged to 2 s and 0.75. */
const greenTo2s: CurveGrab = {
  kind: 'key',
  ref: { channel: 1, time: SECOND },
  at: 2 * SECOND,
  value: 0.75,
  from: SECOND,
}

const held = () => sequenceDocuments.held(PATH).value

beforeAll(() => {
  if (!actionNamed('levelSequence.moveKeys')) registerActions(SEQUENCE_ACTIONS)
})

beforeEach(() => {
  useProjectStore.setState({ fs: memoryFileSystem() })
})

describe('a key dragged on the Curve Editor', () => {
  it('moves only the curve it was grabbed on, in the draft as on release', async () => {
    const { sequence, trackId } = keyed()
    const alone = [[[1, 1]], [[2, 0.75]], [[1, 0]]]
    expect(curves(curveDragged(sequence, trackId, greenTo2s), trackId)).toEqual(alone)

    sequenceDocuments.hold(PATH, sequence)
    expect(await commitCurveGrab(PATH, trackId, greenTo2s)).toEqual({
      channel: 1,
      time: 2 * SECOND,
    })
    expect(curves(held(), trackId)).toEqual(alone)
  })

  it('is one undo step, and an edit landing between its two actions stays its own', async () => {
    const { sequence, trackId } = keyed()
    sequenceDocuments.hold(PATH, sequence)
    await commitCurveGrab(PATH, trackId, greenTo2s)
    sequenceDocuments.undo(PATH)
    expect(held()).toEqual(sequence)

    // A scheduled edit, landing once the value is written and before the time is.
    const stop = onAction(event => {
      if (event.name === 'levelSequence.editKeys')
        sequenceDocuments.change(PATH, { ...held(), fps: 50 })
    })
    try {
      await commitCurveGrab(PATH, trackId, greenTo2s)
    } finally {
      stop()
    }
    sequenceDocuments.undo(PATH)
    expect(held().fps).toBe(50)
  })
})

describe('a key off the frames dragged on the Curve Editor', () => {
  /** Keyed at a head between two frames, pressed a little to its right, at 30 frames a second. */
  const off = 1_012_300
  const grab: Parameters<typeof keyDragged>[0] = {
    kind: 'key',
    ref: { channel: 0, time: off },
    at: off,
    value: 1,
    from: 1_020_000,
  }

  // Its time snapped to the frame under the pointer: a drag up or down re-timed it.
  it('keeps its very instant while dragged up or down alone', () => {
    expect(keyDragged(grab, 1_020_000, 0.5, 30)).toMatchObject({ at: off, value: 0.5 })
    expect(keyDragged(grab, 1_025_000, 0.25, 30)).toMatchObject({ at: off, value: 0.25 })
  })

  it('lands on a frame once dragged to another, and back on its instant once back', () => {
    const moved = keyDragged(grab, 2 * SECOND + 4_000, 0.5, 30)
    expect(moved.at).toBe(snapToFrame(2 * SECOND, 30))
    expect(keyDragged(moved, 1_020_000, 0.5, 30).at).toBe(off)
  })
})

// A held track's key holds an option by its rank, or a bool's 0 or 1: dragged anywhere between,
// it takes the one under the pointer, never a value no key of its track holds.
describe('a key dragged on a held curve', () => {
  const track = (kind: TrackKind): SequenceTrack => ({
    ...kind,
    id: 't',
    channels: [{ keys: [] }],
  })

  it('takes a rank of its options, or 0 or 1; a number as it is', () => {
    const mobility = track({
      property: 'field',
      target: 'light',
      field: 'mobility',
      type: 'enum',
      options: ['static', 'stationary', 'movable'],
    })
    expect([1.4, 7, -3].map(value => heldValue(mobility, value, schema))).toEqual([1, 2, 0])
    const visible = track({ property: 'visible' })
    expect([0.7, 0.2, 4].map(value => heldValue(visible, value, schema))).toEqual([1, 0, 1])
    expect(heldValue(track(LIGHT_INTENSITY), 3.3, schema)).toBe(3.3)
  })

  // Its axis reads the states a key holds, never the numbers between them.
  it('reads off and on on the value axis of a held track without options', () => {
    const words = (kind: TrackKind) => valueWordsOf(i18n.t, 'fr', schema, track(kind)).options
    const castShadow = track({
      property: 'field',
      target: 'light',
      field: 'castShadow',
      type: 'bool',
    })
    expect(words({ property: 'visible' })).toEqual(['Désactivé', 'Activé'])
    expect(words({ property: 'spawned' })).toEqual(['Désactivé', 'Activé'])
    expect(words(castShadow)).toEqual(['Désactivé', 'Activé'])
    expect(words(LIGHT_INTENSITY)).toBeUndefined()
  })
})

// A key dragged past what its field takes would be refused on release (`levelSequence.editKeys`).
describe('a key dragged on the curve of an engine field', () => {
  const field = (name: string, type: FieldType): SequenceTrack => ({
    property: 'field',
    target: 'light',
    field: name,
    type,
    id: 't',
    channels: [{ keys: [] }],
  })

  it('stays within its bounds, an open end kept off, and whole for a whole number', () => {
    expect(heldValue(field('intensity', 'number'), -2, schema)).toBe(0)
    expect(heldValue(field('diffuseShare', 'number'), 1.5, schema)).toBe(1)
    // On the notch its release writes it on, too (`commitCurveGrab`).
    const soft = heldValue(field('softAngle', 'number'), 200, schema)
    expect(snap(soft, 0.0001)).toBeLessThan(180)
    expect(heldValue(field('customDepthStencilValue', 'integer'), 3.4, schema)).toBe(3)
    expect(heldValue(field('customDepthStencilValue', 'integer'), 300, schema)).toBe(255)
    // Without the engine's schema, as it is.
    expect(heldValue(field('intensity', 'number'), -2, null)).toBe(-2)
  })

  // Put on the notch after its bounds, a key dragged to an end off the notch was rounded past it
  // on release, and refused.
  it('stays on an end off the notch, the notch taken first', () => {
    const table = schema.objectDefaults
    if (!table?.fields) throw new Error('the engine’s table of fields')
    const tilt: FieldSchema = { type: 'number', maximum: Math.PI }
    const tilted: EngineSchema = {
      ...schema,
      objectDefaults: { ...table, fields: { ...table.fields, Light: { tilt } } },
    }
    expect(heldValue(field('tilt', 'number'), 4, tilted)).toBe(Math.PI)
    expect(heldValue(field('tilt', 'number'), 1.23456, tilted)).toBe(1.2346)
  })
})
