import { inflateSync, strFromU8, strToU8, unzipSync, zipSync } from 'fflate'
import { describe, expect, it } from 'vitest'
import { bytesFromBase64 } from '../base64'
import { crc32 } from './png'
import {
  isOraGroup,
  ORA_MERGED_PATH,
  ORA_MIMETYPE,
  type OraDocument,
  type OraLayer,
  type OraStack,
  type OraSurface,
} from './openRaster'
import {
  mergedPictureOf,
  openRasterStackOf,
  packOpenRaster,
  unpackOpenRaster,
} from './openRasterFile'

/** A container unpacked whole, its stack read first, as a caller reads it. */
const unpacked = (bytes: Uint8Array) => unpackOpenRaster(bytes, openRasterStackOf(bytes))

// AI Desktop Studio's `main/assets/openRasterFile.test.ts`, for the half the page carries: the
// container written and read whole. The streamed head and the tile reads stay in ADS.

// `Uint8Array.from` copies onto a plain `ArrayBuffer`, the backing a surface's bytes are typed with.
const PNG = Uint8Array.from(
  bytesFromBase64(
    'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==',
  ),
)

const layer = (name: string, src: string, over: Partial<OraLayer> = {}): OraLayer => ({
  kind: 'layer',
  name,
  src,
  x: 0,
  y: 0,
  opacity: 1,
  visible: true,
  composite: 'svg:src-over',
  ...over,
})

const stack = (over: Partial<OraStack> = {}): OraStack => ({
  width: 64,
  height: 32,
  nodes: [layer('Top', 'data/p_a.png'), layer('Bottom', 'data/p_b.png')],
  studio: '{"layers":[]}',
  ...over,
})

const surfaces = (over: readonly OraSurface[] = []): OraSurface[] => [
  { path: ORA_MERGED_PATH, png: PNG },
  { path: 'data/p_a.png', png: PNG },
  { path: 'data/p_b.png', png: PNG },
  ...over,
]

const document = (over: Partial<OraDocument> = {}): OraDocument => ({
  stack: stack(),
  surfaces: surfaces(),
  ...over,
})

/** What reading `written` back gives: every surface but the flatten, which stays zipped. */
const readBack = (written: OraDocument): OraDocument => ({
  ...written,
  surfaces: written.surfaces.filter(surface => surface.path !== ORA_MERGED_PATH),
})

const entriesOf = (bytes: Uint8Array): Record<string, string> =>
  Object.fromEntries(
    Object.entries(unzipSync(bytes)).map(([name, data]) => [name, strFromU8(data)]),
  )

describe('writing an OpenRaster container', () => {
  it('puts the mimetype first, stored rather than deflated', () => {
    const bytes = packOpenRaster(document())

    // Local file header: compression method at 8, then the name at 30.
    expect([bytes[8], bytes[9]]).toEqual([0, 0])
    expect(strFromU8(bytes.slice(30, 38))).toBe('mimetype')
    expect(entriesOf(bytes).mimetype).toBe(ORA_MIMETYPE)
  })

  // Written by hand to keep each surface's CRC between saves: every header has to stay true.
  it('says each entry’s CRC and sizes in its own header, with no data descriptor', () => {
    const bytes = packOpenRaster(document())
    const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength)
    const read: Record<string, Uint8Array> = {}
    let at = 0
    while (view.getUint32(at, true) === 0x04034b50) {
      const flags = view.getUint16(at + 6, true)
      const method = view.getUint16(at + 8, true)
      const crc = view.getUint32(at + 14, true)
      const packed = view.getUint32(at + 18, true)
      const size = view.getUint32(at + 22, true)
      const naming = view.getUint16(at + 26, true)
      const name = strFromU8(bytes.subarray(at + 30, at + 30 + naming))
      const data = bytes.subarray(at + 30 + naming, at + 30 + naming + packed)
      const plain = method === 8 ? inflateSync(data) : data
      expect(flags & 8).toBe(0)
      expect([plain.length, crc32(plain)]).toEqual([size, crc])
      read[name] = plain
      at += 30 + naming + packed
    }
    expect(Object.keys(read)).toEqual(Object.keys(unzipSync(bytes)))
  })

  it('writes the flattened picture the spec requires', () => {
    const entries = entriesOf(packOpenRaster(document()))

    expect(entries['mergedimage.png']).toBeDefined()
  })

  /**
   * The flatten used to be written a second time under `Thumbnails/`, which the spec forbids
   * past 256 px and which doubled the size of every container — on disk, and again on each read.
   * The entry is optional, so nothing is better than something out of spec.
   */
  it('leaves the thumbnail out rather than writing the flatten twice', () => {
    const entries = entriesOf(packOpenRaster(document()))

    expect(entries['Thumbnails/thumbnail.png']).toBeUndefined()
  })

  it('names each layer in the stack, top first, with the bytes beside it', () => {
    const entries = entriesOf(packOpenRaster(document()))

    expect(entries['stack.xml']).toContain('<image version="0.0.3" w="64" h="32">')
    expect(entries['stack.xml']?.indexOf('Top')).toBeLessThan(
      entries['stack.xml']?.indexOf('Bottom') ?? 0,
    )
    expect(entries['data/p_a.png']).toBeDefined()
    expect(entries['data/p_b.png']).toBeDefined()
  })

  it('nests a group as a stack of its own, which is how the format carries one', () => {
    const written = entriesOf(
      packOpenRaster(
        document({
          stack: stack({
            nodes: [
              {
                kind: 'group',
                name: 'Sky',
                x: 0,
                y: 0,
                opacity: 1,
                visible: true,
                composite: 'svg:src-over',
                isolation: 'isolate',
                children: [layer('Cloud', 'data/p_c.png')],
              },
            ],
          }),
          // The child's own surface: the tree may only name entries the container holds, so a
          // fixture without it was describing a file the packer now refuses to write.
          surfaces: surfaces([{ path: 'data/p_c.png', png: PNG }]),
        }),
      ),
    )['stack.xml']

    expect(written).toContain('<stack name="Sky"')
    expect(written).toContain('isolation="isolate"')
    expect(written).toContain('name="Cloud"')
  })

  it('escapes a layer name that would otherwise break the XML', () => {
    const written = entriesOf(
      packOpenRaster(document({ stack: stack({ nodes: [layer('R&D <draft>', 'data/p_a.png')] }) })),
    )['stack.xml']

    expect(written).toContain('R&amp;D &lt;draft&gt;')
    expect(written).not.toContain('<draft>')
  })
})

describe('writing OpenRaster metadata', () => {
  it('carries the studio state no standard field could hold', () => {
    const entries = entriesOf(
      packOpenRaster(document({ stack: stack({ studio: '{"guides":[1]}' }) })),
    )

    expect(entries['aidesktopstudio/document.json']).toBe('{"guides":[1]}')
  })

  it('writes no studio entry when there is no studio state', () => {
    expect(
      entriesOf(packOpenRaster(document({ stack: stack({ studio: '' }) }))),
    ).not.toHaveProperty('aidesktopstudio/document.json')
  })

  /**
   * These names become ZIP entries the studio writes AND reads back, so one naming its way out
   * of the container would be written back out by whoever unpacks one.
   */
  it('drops a surface whose path it would never have written', () => {
    const entries = entriesOf(
      packOpenRaster(document({ surfaces: surfaces([{ path: '../../escape.png', png: PNG }]) })),
    )

    expect(Object.keys(entries)).not.toContain('../../escape.png')
    expect(entries['data/p_a.png']).toBeDefined()
  })

  /**
   * A `<layer>` naming an entry that is not in the ZIP is the one malformation another reader
   * cannot recover from — the picture is not merely missing, the file is broken.
   *
   * The two filters had drifted apart: the packer drops a surface whose path it would not write,
   * and the tree kept naming it. Unreachable from a capture of this studio, whose stack is built
   * from the surfaces themselves; reachable from a `.ora` written elsewhere and saved again here.
   */
  it('never names a layer whose surface it refused to write', () => {
    const bytes = packOpenRaster({
      stack: stack({
        nodes: [layer('Escaped', '../../escape.png'), layer('Kept', 'data/p_a.png')],
      }),
      surfaces: [
        { path: ORA_MERGED_PATH, png: PNG },
        { path: '../../escape.png', png: PNG },
        { path: 'data/p_a.png', png: PNG },
      ],
    })

    expect(entriesOf(bytes)['stack.xml']).not.toContain('escape.png')
    expect(entriesOf(bytes)['stack.xml']).toContain('data/p_a.png')
  })

  /**
   * An entry is a key of an object, so the second surface of a path simply replaced the first —
   * and the layer that named it drew the other one's pixels, with nothing to say so.
   */
  it('keeps the first surface of a path rather than letting a second take its place', () => {
    const second = Uint8Array.from(bytesFromBase64('iVBORw0KGgo='))
    const entries = entriesOf(
      packOpenRaster({
        stack: stack({ nodes: [layer('One', 'data/p_a.png')] }),
        surfaces: [
          { path: ORA_MERGED_PATH, png: PNG },
          { path: 'data/p_a.png', png: PNG },
          { path: 'data/p_a.png', png: second },
        ],
      }),
    )

    expect(entries['data/p_a.png']).toBe(strFromU8(PNG))
  })
})

describe('reading an OpenRaster container back', () => {
  it('gives back the stack it was handed, the flatten left zipped', () => {
    const written = document()

    expect(unpacked(packOpenRaster(written))).toEqual(readBack(written))
  })

  it('gives back a nested group with its children', () => {
    const written = document({
      stack: stack({
        nodes: [
          {
            kind: 'group',
            name: 'Sky',
            x: 4,
            y: 8,
            opacity: 0.5,
            visible: false,
            composite: 'svg:multiply',
            isolation: 'isolate',
            children: [layer('Cloud', 'data/p_c.png', { x: 2, y: 3, opacity: 0.25 })],
          },
        ],
      }),
      surfaces: [
        { path: ORA_MERGED_PATH, png: PNG },
        { path: 'data/p_c.png', png: PNG },
      ],
    })

    expect(unpacked(packOpenRaster(written))).toEqual(readBack(written))
  })

  /**
   * The case the whole feature is about: a `.ora` another editor wrote holds no studio entry, and
   * opening it must give back what it DOES hold rather than refusing.
   */
  it('reads a container written without any studio state', () => {
    const read = unpacked(packOpenRaster(document({ stack: stack({ studio: '' }) })))

    expect(read.stack.studio).toBe('')
    expect(read.stack.nodes).toHaveLength(2)
  })

  /**
   * A mask has no element in the standard, so no `<layer>` names its file — and it still has to
   * come back. Another application ignores the entry; this one is the only reader that wants it.
   */
  it('carries back the pixels no layer element names', () => {
    const written = document({ surfaces: surfaces([{ path: 'data/m_a.png', png: PNG }]) })

    expect(unpacked(packOpenRaster(written)).surfaces).toContainEqual({
      path: 'data/m_a.png',
      png: PNG,
    })
  })
})

const foreign = (stack: string): Uint8Array =>
  zipSync({
    mimetype: [strToU8(ORA_MIMETYPE), { level: 0 }],
    'stack.xml': strToU8(stack),
    'mergedimage.png': strToU8('x'),
    'data/ink.png': strToU8('x'),
  })

describe('reading foreign OpenRaster containers', () => {
  it('reads an attribute whose name ends another one, whatever the order', () => {
    const read = unpacked(
      foreign(
        `<image version="0.0.3" w="64" h="32"><stack>` +
          `<layer composite-op="svg:src-over" name="Ink" opacity="0.25" src="data/ink.png" ` +
          `visibility="visible" x="7" y="9"/>` +
          `</stack></image>`,
      ),
    )

    expect(read.stack.nodes[0]).toMatchObject({ name: 'Ink', x: 7, y: 9, opacity: 0.25 })
  })

  /**
   * An opacity nothing can read is fully opaque, never `NaN` — the layer would be undrawable, and
   * the studio wrote the word back out on the next ⌘S, leaving a file no other reader can repair.
   * `x` and `y` had this defence from the start (`|| 0`); opacity did not, and it is the attribute
   * a writer is most likely to spell its own way.
   */
  it.each([
    ['50%', 1],
    ['', 1],
    ['1.5', 1],
    ['-2', 0],
  ])('reads an opacity of %s as %s rather than as a number nothing can draw', (written, read) => {
    const stack = unpacked(
      foreign(
        `<image version="0.0.3" w="64" h="32"><stack>` +
          `<layer src="data/ink.png" name="Ink" x="0" y="0" opacity="${written}" ` +
          `visibility="visible" composite-op="svg:src-over"/>` +
          `</stack></image>`,
      ),
    ).stack

    expect(stack.nodes[0]).toMatchObject({ opacity: read })
  })

  /**
   * The stack GIMP 3.2.4 really writes, copied verbatim off a file it exported on 18/08 — the
   * only case here that is not this repository guessing at another application. It carries
   * `selected`, which the spec does not define, and no `version` on `<image>`.
   *
   * The other half of that measurement cannot live in this suite: GIMP opened a container
   * `packOpenRaster` wrote and reported both layer names, `0.25` opacity and the multiply mode.
   * It needs GIMP installed, so it is written in `.claude/etat-formats-ouverts.md` instead.
   */
  it('reads the stack an installed GIMP actually wrote', () => {
    const read = unpacked(
      foreign(
        `<image w="64" h="32"><stack>` +
          `<layer src="data/000.png" name="Encre GIMP" x="0" y="0" opacity="0.4" ` +
          `visibility="visible" composite-op="svg:multiply" selected="true" />` +
          `<layer src="data/001.png" name="Fond GIMP" x="0" y="0" opacity="1.0" ` +
          `visibility="visible" composite-op="svg:src-over" />` +
          `</stack></image>`,
      ),
    )

    expect(read.stack).toMatchObject({
      width: 64,
      height: 32,
      nodes: [
        { kind: 'layer', name: 'Encre GIMP', opacity: 0.4, composite: 'svg:multiply' },
        { kind: 'layer', name: 'Fond GIMP', opacity: 1, composite: 'svg:src-over' },
      ],
      studio: '',
    })
  })

  /**
   * A GROUP as GIMP 3.2.4 really writes one, copied verbatim off a file it exported on 18/08.
   * It carries neither `x`/`y` nor `isolation`, both of which this studio always emits — so the
   * defaults are the whole of what is on trial here, and `groups` is declared interchange.
   */
  it('reads a group an installed GIMP actually wrote, defaults and all', () => {
    const read = unpacked(
      foreign(
        `<image w="64" h="32"><stack>` +
          `<stack name="Groupe GIMP" opacity="0.6" visibility="visible" ` +
          `composite-op="svg:src-over">` +
          `<layer src="data/001-000.png" name="Dans le groupe" x="0" y="0" opacity="1.0" ` +
          `visibility="visible" composite-op="svg:src-over" selected="true" />` +
          `</stack>` +
          `<layer src="data/001.png" name="Hors groupe" x="0" y="0" opacity="1.0" ` +
          `visibility="visible" composite-op="svg:src-over" />` +
          `</stack></image>`,
      ),
    )

    const group = read.stack.nodes[0]
    expect(read.stack.nodes).toHaveLength(2)
    expect(group).toMatchObject({ kind: 'group', name: 'Groupe GIMP', opacity: 0.6, x: 0, y: 0 })
    expect(group && isOraGroup(group) ? group.children.map(child => child.name) : []).toEqual([
      'Dans le groupe',
    ])
    expect(read.stack.nodes[1]).toMatchObject({ kind: 'layer', name: 'Hors groupe' })
  })

  /**
   * Krita — and the spec's own example — name the image's root stack `root`. Recognising it by
   * « has no name » imported such a file as ONE group wrapping the whole document.
   */
  it('takes the root stack for the image itself, even when it is named', () => {
    const read = unpacked(
      foreign(
        `<image version="0.0.3" w="64" h="32">` +
          `<stack name="root" opacity="1" visibility="visible" composite-op="svg:src-over">` +
          `<layer name="Ink" src="data/ink.png" x="0" y="0" opacity="1" visibility="visible" ` +
          `composite-op="svg:src-over"/>` +
          `</stack></image>`,
      ),
    )

    expect(read.stack.nodes).toHaveLength(1)
    expect(read.stack.nodes[0]).toMatchObject({ kind: 'layer', name: 'Ink' })
  })

  it('refuses bytes that are not an OpenRaster container', () => {
    expect(() => unpacked(packOpenRaster(document()).slice(0, 20))).toThrow()
  })
})

describe('the flatten of a container, alone', () => {
  it('is read without the layers, to tell whether the container still matches its PNG', () => {
    expect(mergedPictureOf(packOpenRaster(document()))).toEqual(PNG)
  })

  it('is nothing for bytes that are not a container, or a container without one', () => {
    expect(mergedPictureOf(strToU8('a picture under the wrong name'))).toBeNull()
    const bare = packOpenRaster(document({ surfaces: surfaces().slice(1) }))
    expect(mergedPictureOf(bare)).toBeNull()
  })
})

describe('the stack of a container, alone', () => {
  // What `image.get` asks of a picture not open: unpacked whole, every layer and the flatten were.
  it('is the stack the whole container gives back, and nothing else', () => {
    const written = document()

    expect(openRasterStackOf(packOpenRaster(written))).toEqual(written.stack)
  })

  it('refuses bytes that are not an OpenRaster container', () => {
    expect(() => openRasterStackOf(strToU8('a picture under the wrong name'))).toThrow()
  })
})
