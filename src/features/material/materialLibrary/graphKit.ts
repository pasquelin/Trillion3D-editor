import { linearRgbOf } from '@shared/domain/color'
import type { MaterialDesc } from '@/model/level'
import {
  MaterialProperties,
  newMaterial,
  type GraphPin,
  type MaterialFile,
  type NodeProp,
} from '@/model/materialAsset'
import { addNode, connect, moveNodes } from '@/model/materialGraphEdits'
import type { MaterialNodeTable } from '@/model/materialNodeTable'
import { nodeBox } from '../materialGraphLayout'

/** A library entry: the file a template starts from, built on the engine's table of nodes. */
export type Template = (table: MaterialNodeTable) => MaterialFile

type GraphBase = { surface?: MaterialDesc; properties?: Partial<MaterialProperties> }

/** A graph built node by node in `domain`: placed, wired, its outputs set. */
export function graphBuilder(
  table: MaterialNodeTable,
  domain: MaterialFile['domain'],
  { surface, properties = {} }: GraphBase = {},
) {
  let file: MaterialFile = {
    ...newMaterial(surface),
    domain,
    properties: MaterialProperties.parse(properties),
    graph: { nodes: [], outputs: {} },
  }
  return {
    place: (kind: string, x: number, y: number, props: Record<string, NodeProp> = {}) => {
      const added = addNode(file, table, kind, { x, y }, props)
      file = added.file
      return added.id
    },
    wire: (from: string, to: string, input: string, output = 0) => {
      file = connect(file, table, { node: from, output }, { node: to, input })
    },
    out: (from: string, output: string, rank = 0) => {
      file = connect(file, table, { node: from, output: rank }, { output })
    },
    file: () => file,
  }
}

const COLUMN_WIDTH = 240
const ROW_GAP = 24

/** The nodes in columns by how many nodes feed them, so a template opens on a readable canvas. */
function laidOut(file: MaterialFile, table: MaterialNodeTable): MaterialFile {
  const nodes = file.graph?.nodes ?? []
  const byId = new Map(nodes.map(node => [node.id, node]))
  const depths = new Map<string, number>()
  const depthOf = (id: string): number => {
    const known = depths.get(id)
    if (known !== undefined) return known
    const inputs = Object.values(byId.get(id)?.inputs ?? {})
    const depth = inputs.reduce((deepest, pin) => Math.max(deepest, depthOf(pin.node) + 1), 0)
    depths.set(id, depth)
    return depth
  }
  const tops = new Map<number, number>()
  const moves: Record<string, { x: number; y: number }> = {}
  for (const node of nodes) {
    const depth = depthOf(node.id)
    const y = tops.get(depth) ?? 40
    moves[node.id] = { x: 40 + depth * COLUMN_WIDTH, y }
    tops.set(depth, y + nodeBox(table, node).height + ROW_GAP)
  }
  return moveNodes(file, moves)
}

/** An input of a node: a wire, or the number its constant holds. */
export type Operand = GraphPin | number

type NoiseOptions = {
  scale?: number
  levels?: number
  fn?: 'simplex' | 'gradient' | 'voronoi'
  /** Sums the absolute values: thin lines near zero, where the plain noise gives soft clouds. */
  turbulence?: boolean
  min?: number
  max?: number
  quality?: number
}

/**
 * A graph written as nested calls rather than placed by hand: each call adds a node and gives its
 * first output. The library's graphs read as formulas this way, and are laid out when finished. `sine` here counts its input in turns, as the node does by default.
 */
export function graphKit(
  table: MaterialNodeTable,
  domain: MaterialFile['domain'],
  base: GraphBase = {},
) {
  const { place, wire, out, file } = graphBuilder(table, domain, base)

  const node = (
    kind: string,
    wires: Record<string, GraphPin> = {},
    props: Record<string, NodeProp> = {},
  ): GraphPin => {
    const id = place(kind, 0, 0, props)
    for (const [input, pin] of Object.entries(wires)) wire(pin.node, id, input, pin.output)
    return { node: id, output: 0 }
  }
  /** Several numbers as a constant node's value. */
  const constant = (value: number | number[]) =>
    node('constant', {}, { value: typeof value === 'number' ? [value] : value })
  const wired = (value: Operand) => (typeof value === 'number' ? constant(value) : value)
  /** An operand as a node takes it: on its wire, or in the property that stands for it. */
  const side = (input: string, property: string, value: Operand) =>
    typeof value === 'number'
      ? { wires: {}, props: { [property]: value } }
      : { wires: { [input]: value }, props: {} }
  const binary = (kind: string) => (a: Operand, b: Operand) => {
    const [left, right] = [side('a', 'constA', a), side('b', 'constB', b)]
    return node(kind, { ...left.wires, ...right.wires }, { ...left.props, ...right.props })
  }
  const unary = (kind: string) => (input: GraphPin) => node(kind, { input })

  const add = binary('add')
  const sub = binary('subtract')
  const mul = binary('multiply')
  const saturate = unary('saturate')
  const normalize = unary('normalize')
  const sine = unary('sine')
  const frac = unary('frac')
  const oneMinus = unary('oneMinus')

  const append = (a: Operand, b: Operand) => node('appendVector', { a: wired(a), b: wired(b) })
  const mask = (input: GraphPin, letters: string) =>
    node('componentMask', { input }, Object.fromEntries([...letters].map(one => [one, true])))
  const uv = (u = 1, v = u) => node('texCoord', {}, { uTiling: u, vTiling: v })
  const time = () => node('time')

  const noise = (position: GraphPin, options: NoiseOptions = {}) => {
    const { scale = 1, levels = 4, fn = 'simplex', turbulence = false } = options
    const { min = 0, max = 1, quality = 1 } = options
    const props = { scale, levels, noiseFunction: fn, turbulence, quality }
    return node('noise', { position }, { ...props, outputMin: min, outputMax: max })
  }

  /** 0 under `low`, 1 past `low + width`, a line between: the graph's smooth threshold. */
  const ramp = (x: GraphPin, low: Operand, width: number) => saturate(mul(sub(x, low), 1 / width))

  /**
   * Round drops or dents on a Voronoi field: `mask` is 1 inside a drop of `radius`, and `slope` its
   * surface's lean as x and y, zero outside. A noise read three times, for the lean.
   */
  const drops = (at: GraphPin, radius: Operand, sharpness: number, quality = 1) => {
    const cells = (where: GraphPin) => noise(where, { fn: 'voronoi', levels: 1, quality })
    const here = cells(at)
    const along = (step: number[]) => sub(cells(add(at, constant(step))), here)
    const lean = append(along([0.02, 0, 0]), along([0, 0.02, 0]))
    const inside = saturate(mul(sub(radius, here), sharpness))
    return { mask: inside, slope: mul(lean, inside), distance: here }
  }

  return {
    node,
    constant,
    add,
    sub,
    mul,
    div: binary('divide'),
    min: binary('min'),
    max: binary('max'),
    saturate,
    normalize,
    sine,
    append,
    mask,
    uv,
    time,
    noise,
    abs: unary('abs'),
    frac,
    floor: unary('floor'),
    exp: unary('exp'),
    oneMinus,
    length: unary('length'),
    cosine: unary('cosine'),
    /** The luminance of a colour, a scalar. */
    grey: unary('desaturation'),
    dot: (a: GraphPin, b: GraphPin) => node('dot', { a, b }),
    lerp: (a: Operand, b: Operand, alpha: Operand) => {
      const [from, to, by] = [
        side('a', 'constA', a),
        side('b', 'constB', b),
        side('alpha', 'constAlpha', alpha),
      ]
      return node(
        'lerp',
        { ...from.wires, ...to.wires, ...by.wires },
        { ...from.props, ...to.props, ...by.props },
      )
    },
    pow: (base: GraphPin, exponent: Operand) => {
      const raised = side('exponent', 'constExponent', exponent)
      return node('power', { base, ...raised.wires }, raised.props)
    },
    ramp,
    /** A wave held in 0..1, `input` in turns. */
    pulse: (input: GraphPin) => add(mul(sine(input), 0.5), 0.5),
    /** A rainbow by `input`, in turns: each channel a wave a third of a turn from the last. */
    palette: (input: GraphPin) => {
      const channel = (phase: number) => add(mul(sine(add(input, phase)), 0.5), 0.5)
      return append(append(channel(0), channel(0.33)), channel(0.67))
    },
    /** A number in 0..1 for each whole cell: the fractional part of a sine, the graph's only hash. */
    hash: (cell: GraphPin) => {
      const seed = node('dot', { a: cell, b: constant([12.9898, 78.233]) })
      return frac(mul(node('sine', { input: seed }, { period: 0 }), 43758.5453))
    },
    /** How far a value is from its nearest whole number: 0 on the joints of a grid. */
    joint: (x: GraphPin) => {
      const inCell = frac(x)
      return binary('min')(inCell, oneMinus(inCell))
    },
    /** A named scalar an instance overrides. */
    scalar: (name: string, value: number) => node('scalarParameter', {}, { name, value }),
    /** A named colour an instance overrides, given as `#rrggbb` and held linear as the engine's. */
    color: (name: string, hex: string) =>
      node('vectorParameter', {}, { name, value: [...linearRgbOf(hex), 1] }),
    /** A named vector an instance overrides, its numbers as they are read. */
    vector: (name: string, value: number[]) => node('vectorParameter', {}, { name, value }),
    /** A colour no instance changes. */
    rgb: (hex: string) => constant(linearRgbOf(hex)),
    /** The point shaded from the object's origin: a solid texture in metres, without seams, that
     *  stays on an actor moved. The transparent pass has no origin: there it is the world's. */
    solid: () => sub(node('worldPosition'), node('objectPosition')),
    /**
     * A normal of two noises at the one place: grain with no height to derive it from, as the
     * graph has no derivative node.
     */
    grain: (position: GraphPin, scale: number, strength: Operand, levels = 2) => {
      const bent = (at: GraphPin) => mul(noise(at, { scale, levels, min: -1, max: 1 }), strength)
      const beside = add(position, constant([7.1, 3.7, 5.3]))
      return normalize(append(append(bent(position), bent(beside)), 1))
    },
    drops,
    /**
     * Rain on a pane: tall drops running along the second coordinate at `speed` and still beads, on
     * square coordinates `at`. Scarce where a slow noise is low, so they do not read as a grid.
     */
    rain: (at: GraphPin, density: GraphPin, speed: GraphPin) => {
      const fall = mul(constant([0, 1, 0]), mul(time(), speed))
      const running = sub(append(mul(at, constant([22, 9])), 1.7), fall)
      const beads = append(mul(at, 60), 4.2)
      const presence = (from: GraphPin) =>
        mul(density, ramp(noise(mul(from, 0.5), { levels: 2 }), 0.3, 0.15))
      const big = drops(running, presence(running), 22, 2)
      const small = drops(beads, presence(beads), 26, 2)
      return { mask: add(big.mask, small.mask), slope: add(big.slope, small.slope) }
    },
    /** The image so far, at `at` (the pixel's own place unwired); `filtered` for a place between
     *  pixels, as a distorted read lands. */
    scene: (at?: GraphPin, filtered = false) =>
      node('sceneTexture', at ? { uv: at } : {}, { id: 'postProcessInput0', filtered }),
    /** Red, green or blue of a colour node's outputs, whose first is its rgb. */
    channel: (pin: GraphPin, name: 'r' | 'g' | 'b') => ({
      ...pin,
      output: { r: 1, g: 2, b: 3 }[name],
    }),
    out: (output: string, pin: GraphPin) => out(pin.node, output, pin.output),
    finish: () => laidOut(file(), table),
  }
}

export type GraphKit = ReturnType<typeof graphKit>
