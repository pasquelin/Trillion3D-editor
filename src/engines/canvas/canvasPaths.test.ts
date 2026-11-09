import { describe, expect, it } from 'vitest'
import { emptyHistory, run, runCoalescing, undo } from '@/core/history'
import {
  DEFAULT_CANVAS,
  pixelLayer,
  serializeCanvas,
  shapeLayer,
  textLayer,
  type CanvasState,
  type PixelLayer,
  type Subpath,
  type TextAlong,
  type TextLayer,
  type VectorPath,
} from './canvasState'
import { deserializeCanvas } from './canvasStatePersistence'
import { removeEntry, setEntry } from './commands'
import { cropToRect, flipImage, resizeImage, rotateImage } from './commandsStructure'
import { pathSelection } from './selectionOps'
import { contoursOf, cornerAt } from './vectorPath'

/** A picture's vector paths and slices: kept, saved, undone, and carried with the picture. */

const square = (x: number, y: number, side: number): Subpath => ({
  anchors: [
    cornerAt({ x, y }),
    cornerAt({ x: x + side, y }),
    cornerAt({ x: x + side, y: y + side }),
    cornerAt({ x, y: y + side }),
  ],
  closed: true,
})

const curve: Subpath = {
  anchors: [
    { x: 10, y: 10, in: null, out: { x: 20, y: 0 }, smooth: false },
    { x: 40, y: 10, in: { x: 30, y: 0 }, out: { x: 50, y: 20 }, smooth: true },
  ],
  closed: false,
}

const path: VectorPath = { id: 'p', name: 'Contour', subpaths: [curve, square(0, 0, 50)] }

const picture: CanvasState = {
  ...DEFAULT_CANVAS,
  width: 200,
  height: 100,
  paths: [path],
  slices: [{ id: 's', name: 'coin', x: 10, y: 20, width: 30, height: 40 }],
}

describe('saved with the picture', () => {
  it('comes back from its .ora as it was: paths, slices, words along a path, path shapes', () => {
    const along: TextAlong = { subpath: curve, offset: 12, side: 'below' }
    const caption: TextLayer = { ...textLayer('t', 'Hello', { x: 0, y: 0 }), along }
    const shape = shapeLayer(
      'sh',
      'Contour',
      { x: 5, y: 5 },
      {
        shape: 'path',
        from: { x: 0, y: 0 },
        to: { x: 60, y: 60 },
        sides: 5,
        fill: 0xff0000,
        stroke: null,
        subpaths: [square(1, 1, 50)],
      },
    )
    const placed: PixelLayer = {
      ...pixelLayer('pl', 'Coin'),
      source: 'Sprites/Coin.png',
      fit: false,
    }
    const state = { ...picture, layers: [...picture.layers, placed, shape, caption] }

    expect(deserializeCanvas(serializeCanvas(state))).toEqual(state)
  })

  it('keeps what makes sense of a file written by hand, and nothing else', () => {
    const raw = JSON.stringify({
      ...picture,
      paths: [
        {
          id: 'p',
          name: 'Kept',
          subpaths: [{ anchors: [{ x: 1, y: 2 }, { x: 'no' }], closed: true }],
        },
        { id: 'p', name: 'Twin' },
        { name: 'No id' },
      ],
      slices: [
        { id: 'a', name: 'flat', x: 0, y: 0, width: 0, height: 10 },
        { id: 'b', x: 1, y: 1, width: 2, height: 3 },
      ],
    })
    const read = deserializeCanvas(raw)

    // One anchor left: no closed run of one.
    expect(read.paths).toEqual([
      { id: 'p', name: 'Kept', subpaths: [{ anchors: [cornerAt({ x: 1, y: 2 })], closed: false }] },
    ])
    expect(read.slices).toEqual([{ id: 'b', name: 'b', x: 1, y: 1, width: 2, height: 3 }])
  })

  it('opens a file written before paths existed with none', () => {
    const { paths, slices, ...older } = picture
    expect(paths.length + slices.length).toBe(2)
    const read = deserializeCanvas(JSON.stringify(older))
    expect(read.paths).toEqual([])
    expect(read.slices).toEqual([])
  })
})

describe('one step of undo each', () => {
  it('merges a path drawn and pulled in one gesture, and takes it away on one ⌘Z', () => {
    const drawn = { id: 'n', name: 'New', subpaths: [square(0, 0, 10)] }
    const pulled = { ...drawn, subpaths: [square(0, 0, 20)] }
    const [first, history] = run(DEFAULT_CANVAS, emptyHistory(), setEntry('paths', drawn))
    const [second, merged] = runCoalescing(first, history, setEntry('paths', pulled))

    expect(second.paths).toEqual([pulled])
    expect(merged.past).toHaveLength(1)
    expect(undo(second, merged)[0].paths).toEqual([])
  })

  it('pushes nothing for a path written as it already is', () => {
    const [, history] = run(picture, emptyHistory(), setEntry('paths', path))
    expect(history.past).toHaveLength(0)
  })

  it('deletes a path and a slice, and gives them back where they were', () => {
    const [gone, history] = run(picture, emptyHistory(), removeEntry('paths', 'p'))
    expect(gone.paths).toEqual([])
    expect(undo(gone, history)[0].paths).toEqual([path])

    const [cut, sliced] = run(picture, emptyHistory(), removeEntry('slices', 's'))
    expect(cut.slices).toEqual([])
    expect(undo(cut, sliced)[0].slices).toEqual(picture.slices)
    expect(run(picture, emptyHistory(), removeEntry('slices', 'nope'))[1].past).toHaveLength(0)
  })

  it('writes a slice whole, made when none has its id', () => {
    const [added] = run(
      picture,
      emptyHistory(),
      setEntry('slices', { id: 't', name: 'gem', x: 0, y: 0, width: 8, height: 8 }),
    )
    expect(added.slices.map(one => one.name)).toEqual(['coin', 'gem'])
  })
})

describe('carried with the picture', () => {
  it('moves them with a crop, a slice cut to the frame and one it leaves out gone', () => {
    const state = {
      ...picture,
      slices: [...picture.slices, { id: 'far', name: 'far', x: 150, y: 0, width: 20, height: 20 }],
    }
    const cropped = cropToRect({ x: 20, y: 0, width: 100, height: 100 }).apply(state)

    expect(cropped.paths[0]?.subpaths[0]?.anchors[0]).toMatchObject({
      x: -10,
      y: 10,
      out: { x: 0, y: 0 },
    })
    expect(cropped.slices).toEqual([{ id: 's', name: 'coin', x: 0, y: 20, width: 20, height: 40 }])
  })

  it('scales them with the picture’s size', () => {
    const scaled = resizeImage(400, 200).apply(picture)
    expect(scaled.paths[0]?.subpaths[0]?.anchors[1]).toMatchObject({ x: 80, y: 20 })
    expect(scaled.slices[0]).toMatchObject({ x: 20, y: 40, width: 60, height: 80 })
  })

  it('turns and mirrors them with it', () => {
    const turned = rotateImage(true, { sync: () => undefined, turn: () => undefined }).apply(
      picture,
    )
    // A quarter turn clockwise: a point (x, y) of a picture 100 high lands at (100 - y, x).
    expect(turned.paths[0]?.subpaths[0]?.anchors[0]).toMatchObject({ x: 90, y: 10 })
    expect(turned.slices[0]).toMatchObject({ x: 40, y: 10, width: 40, height: 30 })

    const flipped = flipImage('horizontal').apply(picture)
    expect(flipped.slices[0]).toMatchObject({ x: 160, y: 20, width: 30, height: 40 })
  })
})

describe('what a path selects', () => {
  it('keeps a lone outline the exact lasso it is', () => {
    expect(pathSelection(contoursOf([square(0, 0, 10)]), { width: 100, height: 100 })).toEqual({
      kind: 'lasso',
      points: [
        { x: 0, y: 0 },
        { x: 10, y: 0 },
        { x: 10, y: 10 },
        { x: 0, y: 10 },
      ],
    })
  })

  it('cuts the hole of one inside another, pixel by pixel', () => {
    const selected = pathSelection(contoursOf([square(0, 0, 40), square(10, 10, 20)]), {
      width: 100,
      height: 100,
    })
    if (selected?.kind !== 'raster') throw new Error('expected a raster')
    const at = (x: number, y: number) => selected.alpha[y * selected.width + x]
    expect(at(5, 5)).toBe(255)
    expect(at(20, 20)).toBe(0)
  })

  it('selects what an open curve and the line back to its start enclose, and nothing of none', () => {
    expect(pathSelection(contoursOf([curve]), { width: 100, height: 100 })?.kind).toBe('lasso')
    expect(pathSelection([], { width: 100, height: 100 })).toBeNull()
  })
})
