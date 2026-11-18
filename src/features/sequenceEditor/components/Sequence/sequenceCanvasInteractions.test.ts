// @vitest-environment jsdom
import type { MouseEvent, PointerEvent } from 'react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { SECOND } from '@shared/domain/time'
import { act } from '@/core/actions/registry'
import { createFrameCoalesce } from '@/engines/core/frameCoalesce'
import { clipRef, keyRef, SUBJECT_HEIGHT, sequenceRows } from '@/engines/timeline/sequenceBandRows'
import { RULER_HEIGHT } from '@/engines/timeline/timelineGeometry'
import { DEFAULT_VIEWPORT } from '@/engines/timeline/viewport'
import { createActor } from '@/model/factory'
import { emptySequence } from '@/model/sequence'
import { ensureTrack, putAudio, putSub, setKeys } from '@/model/sequenceEdits'
import { useProjectStore } from '@/stores/project'
import { patchSequenceEditorView, sequenceEditorViewOf } from '@/stores/sequenceEditor'
import { parsedProject } from '@/testing/project-fixtures'
import {
  clipDragged,
  sequenceCanvasCloseGesture,
  sequenceCanvasDoubleClick,
  sequenceCanvasPointerDown,
  sequenceCanvasPointerMove,
  type SequenceCanvasGrab,
} from './sequenceCanvasInteractions'

vi.mock('@/core/actions/registry', () => ({ act: vi.fn() }))

/** A sound laid at 1 s, half a second into its file, for one second. */
const sound = { start: SECOND, duration: SECOND, offset: SECOND / 2 }
const grab = (edge: 'start' | 'end' | null) => ({
  edge,
  from: SECOND,
  start: sound.start,
  end: sound.start + sound.duration,
})

describe('a clip dragged on the band', () => {
  it('moves whole by its body, its file kept where it was', () => {
    expect(clipDragged(sound, grab(null), 1.5 * SECOND)).toEqual({ ...sound, start: 1.5 * SECOND })
  })

  it('trims its file with its start, never before the file begins', () => {
    expect(clipDragged(sound, grab('start'), 1.25 * SECOND)).toEqual({
      start: 1.25 * SECOND,
      duration: 0.75 * SECOND,
      offset: 0.75 * SECOND,
    })
    expect(clipDragged(sound, grab('start'), 0)).toEqual({
      start: SECOND / 2,
      duration: 1.5 * SECOND,
      offset: 0,
    })
  })
})

describe('an animation section dragged on the band', () => {
  /** Twice as fast, laid at 1 s, a quarter of a second into its clip. */
  const section = {
    id: 'a',
    clip: 'Walk',
    start: SECOND,
    duration: SECOND,
    offset: SECOND / 4,
    playRate: 2,
    loop: true,
    fadeIn: 0,
    fadeOut: 0,
  }
  it('bites into its clip at its rate as its start is pulled, never before the clip begins', () => {
    expect(clipDragged(section, grab('start'), 1.25 * SECOND)).toMatchObject({
      start: 1.25 * SECOND,
      duration: 0.75 * SECOND,
      offset: 0.75 * SECOND,
    })
    expect(clipDragged(section, grab('start'), 0)).toMatchObject({
      start: 0.875 * SECOND,
      offset: 0,
    })
  })
})

describe('a drag let go on the band', () => {
  const PATH = 'Sequences/intro.seq.json'
  const sequence = {
    ...emptySequence('custom', 'level-1'),
    cuts: [{ id: 'c', cameraId: 'cam', start: SECOND, duration: SECOND }],
    audio: [
      { id: 'a', path: 'Audio/Rain.ogg', start: SECOND, offset: 0, duration: 1_234_567, volume: 1 },
    ],
  }
  /** Where a gesture ends when the pointer is taken away: a cancel's coordinates can read 0. */
  const closed = (grab: SequenceCanvasGrab) => {
    const canvas = {
      getBoundingClientRect: () => ({ left: 0, top: 0 }),
      hasPointerCapture: () => false,
    }
    // `as`: the handler reads these fields alone of the event React hands it.
    const event = {
      currentTarget: canvas,
      clientX: 0,
      clientY: 0,
      pointerId: 1,
    } as unknown as PointerEvent<HTMLCanvasElement>
    sequenceCanvasCloseGesture(
      {
        latest: { current: { path: PATH, sequence, rows: [], viewport: DEFAULT_VIEWPORT } },
        grabbed: { current: grab },
        frame: { current: createFrameCoalesce() },
        setDraft: () => undefined,
      },
      event,
    )
  }
  const bar = { edge: null, from: 1.5 * SECOND, start: SECOND, end: 2 * SECOND }

  beforeEach(() => vi.mocked(act).mockClear())

  it('commits a camera cut where the drag last had it, not where a cancel reads the pointer', () => {
    closed({ kind: 'cut', cutId: 'c', ...bar, at: 2.5 * SECOND })

    expect(act).toHaveBeenCalledWith('levelSequence.editCut', {
      path: PATH,
      cutId: 'c',
      start: 2,
      duration: 1,
    })
  })

  it('commits nothing for a press on a camera cut that never moved', () => {
    closed({ kind: 'cut', cutId: 'c', ...bar, edge: 'start', at: bar.from })

    expect(act).not.toHaveBeenCalled()
  })

  // A sound lasts what its file lasts, off the frames: moved whole, it must keep that length.
  it('moves a clip dragged whole without saying its length again', () => {
    closed({ kind: 'clip', lane: 'audio', clipId: 'a', ...bar, at: 2.5 * SECOND })

    expect(act).toHaveBeenCalledWith('levelSequence.editAudio', {
      path: PATH,
      audioId: 'a',
      time: 2,
    })
  })

  it('says the file and the length of a clip trimmed at an end', () => {
    closed({ kind: 'clip', lane: 'audio', clipId: 'a', ...bar, edge: 'end', at: 1.75 * SECOND })

    expect(act).toHaveBeenCalledWith('levelSequence.editAudio', {
      path: PATH,
      audioId: 'a',
      time: 1,
      offset: 0,
      duration: 0.75,
    })
  })
})

describe('a sub-sequence’s section double-clicked on the band', () => {
  /** A shot played from 1 s for 1 s, at a hundred pixels a second. */
  const sequence = putSub(emptySequence('custom', 'level-1'), {
    id: 'shot',
    path: 'Sequences/Shot.seq.json',
    start: SECOND,
    duration: SECOND,
    offset: 0,
  })
  const rows = sequenceRows(sequence, () => null, new Set())
  const viewport = { scale: 100 / SECOND, offset: 0, scrollTop: 0 }
  const subs = rows.findIndex(row => row.kind === 'clips' && row.id === 'sub')

  const doubleClicked = (x: number, line: number) => {
    // `as`: the handler reads these fields alone of the event React hands it.
    const event = {
      currentTarget: { getBoundingClientRect: () => ({ left: 0, top: 0 }) },
      clientX: x,
      clientY: RULER_HEIGHT + line * SUBJECT_HEIGHT + SUBJECT_HEIGHT / 2,
    } as unknown as MouseEvent<HTMLCanvasElement>
    sequenceCanvasDoubleClick(
      {
        latest: { current: { path: 'Sequences/Master.seq.json', sequence, rows, viewport } },
        grabbed: { current: null },
        frame: { current: createFrameCoalesce() },
        setDraft: () => undefined,
      },
      event,
    )
  }

  beforeEach(() => vi.mocked(act).mockClear())

  it('goes down into it, as the reference editor does', () => {
    doubleClicked(150, subs)

    expect(act).toHaveBeenCalledWith('levelSequence.enterSub', { subId: 'shot' })
  })

  it('does nothing off a section', () => {
    doubleClicked(50, subs)

    expect(act).not.toHaveBeenCalled()
  })
})

describe('a key off the frames held on the band', () => {
  const PATH = 'Sequences/Intro.seq.json'
  const box = createActor('mesh', { name: 'Box' })
  /** A key 5 ms past the frame at 1 s (25 frames a second: one every 40 ms), at a hundred pixels a
   *  second. */
  const OFF = SECOND + 5_000
  const made = ensureTrack(
    emptySequence('custom', 'level-1'),
    box,
    { property: 'transform' },
    () => 't',
  )
  const sequence = setKeys(made.sequence, made.trackId, OFF, [1, 2, 3])
  const rows = sequenceRows(sequence, () => box.name, new Set())
  const viewport = { scale: 100 / SECOND, offset: 0, scrollTop: 0 }
  const line = rows.findIndex(row => row.kind === 'binding')
  const y = RULER_HEIGHT + rows.slice(0, line).reduce((sum, row) => sum + row.height, 0) + 4
  const context = {
    latest: { current: { path: PATH, sequence, rows, viewport } },
    grabbed: { current: null as SequenceCanvasGrab | null },
    frame: { current: createFrameCoalesce() },
    setDraft: () => undefined,
  }
  /** A pointer event over the band at `x` pixels, its button held. */
  const pointer = (x: number) =>
    // `as`: the handlers read these fields alone of the event React hands it.
    ({
      currentTarget: {
        getBoundingClientRect: () => ({ left: 0, top: 0 }),
        setPointerCapture: () => undefined,
        hasPointerCapture: () => false,
        style: {},
      },
      clientX: x,
      clientY: y,
      buttons: 1,
      pointerId: 1,
      shiftKey: false,
    }) as unknown as PointerEvent<HTMLCanvasElement>

  beforeEach(() => vi.mocked(act).mockClear())

  // A click, or a move by a hair within the frame it was pressed on, snapped it onto the grid.
  it('stays where it is while the pointer stays on the frame it was pressed on', () => {
    sequenceCanvasPointerDown(context, pointer(100.5))
    sequenceCanvasPointerMove(context, pointer(101))
    sequenceCanvasCloseGesture(context, pointer(101))

    expect(act).not.toHaveBeenCalled()
  })

  it('lands on the frame the pointer reached, as the Curve Editor drags it', () => {
    sequenceCanvasPointerDown(context, pointer(100.5))
    sequenceCanvasPointerMove(context, pointer(108))
    sequenceCanvasCloseGesture(context, pointer(108))

    expect(act).toHaveBeenCalledWith('levelSequence.moveKeys', {
      path: PATH,
      keys: [{ trackId: 't', time: OFF / SECOND }],
      by: (1.08 * SECOND - OFF) / SECOND,
    })
  })
})

describe('a key Shift-clicked on the band while the audio is off', () => {
  const PATH = 'Sequences/Talk.seq.json'
  const box = createActor('mesh', { name: 'Box' })
  const made = ensureTrack(
    emptySequence('custom', 'level-1'),
    box,
    { property: 'transform' },
    () => 't',
  )
  /** A key at 1 s and a sound, at a hundred pixels a second. */
  const keyed = setKeys(made.sequence, made.trackId, SECOND, [1, 2, 3])
  const sequence = putAudio(keyed, {
    id: 'theme',
    path: 'Audio/Theme.mp3',
    start: 0,
    duration: SECOND,
    offset: 0,
    volume: 1,
  })
  // The band as the audio off draws it: no audio track.
  const rows = sequenceRows(sequence, () => box.name, new Set(), { audio: false })
  const viewport = { scale: 100 / SECOND, offset: 0, scrollTop: 0 }
  const line = rows.findIndex(row => row.kind === 'binding')
  const y = RULER_HEIGHT + rows.slice(0, line).reduce((sum, row) => sum + row.height, 0) + 4
  const context = {
    latest: { current: { path: PATH, sequence, rows, viewport } },
    // `as`: nothing is grabbed before the press.
    grabbed: { current: null as SequenceCanvasGrab | null },
    frame: { current: createFrameCoalesce() },
    setDraft: () => undefined,
  }
  // `as`: the handler reads these fields alone of the event React hands it.
  const shiftClick = {
    currentTarget: {
      getBoundingClientRect: () => ({ left: 0, top: 0 }),
      setPointerCapture: () => undefined,
      hasPointerCapture: () => false,
      style: {},
    },
    clientX: 100,
    clientY: y,
    buttons: 1,
    pointerId: 1,
    shiftKey: true,
  } as unknown as PointerEvent<HTMLCanvasElement>

  afterEach(() => useProjectStore.setState({ project: null }))

  // Its sound is picked again once the audio is back on.
  it('adds the key to the pick, the sound picked kept', () => {
    useProjectStore.setState({ project: parsedProject({ audio: false }) })
    patchSequenceEditorView(PATH, { selected: [clipRef('audio', 'theme')] })

    sequenceCanvasPointerDown(context, shiftClick)

    expect(sequenceEditorViewOf(PATH).selected).toEqual([
      clipRef('audio', 'theme'),
      keyRef('t', SECOND),
    ])
  })
})
