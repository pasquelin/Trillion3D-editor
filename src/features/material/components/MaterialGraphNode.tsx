import { mdiAlertCircle } from '@mdi/js'
import { memo, type CSSProperties, type PointerEvent, type ReactNode } from 'react'
import { useTranslation } from 'react-i18next'
import type { TFunction } from 'i18next'
import { UiIcon } from '@/components/UiIcon'
import { cn } from '@/helpers/cn'
import { sameValues } from '@/helpers/objects'
import { HINT_TOP } from '@/helpers/tooltip'
import { colourFromLinearRgb } from '@shared/domain/color'
import {
  FUNCTION_CALL,
  MATERIAL_EXTENSION,
  REROUTE,
  STATIC_SWITCH,
  type GraphNodeDoc,
  type GraphPin,
  type NodeProp,
} from '@/model/materialAsset'
import type { WireEnd } from '@/model/materialGraphEdits'
import {
  frameStyle,
  hasSubtitle,
  HEADER,
  outputsInline,
  PAD,
  NODE_BORDER,
  PIN_INSET,
  PREVIEW_SIZE,
  ROW,
  SUBTITLE,
  type Frame,
  type NodeBox,
} from '../materialGraphLayout'
import { basename } from '@/vfs/types'
import { familyLook } from '../materialFamilies'
import { choiceWord } from '../materialNodeProps'

/** The pin's word: a channel in capitals, the whole value unnamed — a mask's usual label. */
const outputLabel = (mask: string): string => mask.toUpperCase()

/** The kinds an instance overrides by name: titled by that name, their kind on the line under. */
const NAMED = new Set(['scalarParameter', 'vectorParameter', 'textureParameter', STATIC_SWITCH])

const nameOf = (node: GraphNodeDoc): string =>
  typeof node.props.name === 'string' ? node.props.name : ''

/** Whether a node is titled by its name rather than by its kind. */
const titledByName = (node: GraphNodeDoc): boolean => NAMED.has(node.kind) && nameOf(node) !== ''

/** A node's title: a parameter's name, any other node's kind (`kind`, already translated). */
export const nodeTitle = (node: GraphNodeDoc, kind: string): string =>
  titledByName(node) ? nameOf(node) : kind

/** A number on a node's line, at most `digits` decimals and no trailing zero. */
const shortNumber = (value: number, digits: number): string => String(Number(value.toFixed(digits)))

/**
 * A value on one line, whole — never cut inside a number: a vector's components at two decimals
 * each, so four of them fit the node's width; a number at three.
 */
export function valueText(value: NodeProp | undefined): string {
  if (Array.isArray(value)) return value.map(one => shortNumber(one, 2)).join(', ')
  if (typeof value === 'number') return shortNumber(value, 3)
  if (typeof value === 'boolean') return String(value)
  return ''
}

/** What a node holds, under its title: a constant's value, a mask's channels, an image. */
function subtitleOf(node: GraphNodeDoc, t: TFunction): string {
  if (node.kind === 'componentMask')
    return ['r', 'g', 'b', 'a']
      .filter(channel => node.props[channel] === true)
      .join('')
      .toUpperCase()
  const fn = node.props.noiseFunction
  // A noise's function, by the word its Details menu names it by; none, nothing.
  if (node.kind === 'noise' || node.kind === 'vectorNoise')
    return typeof fn === 'string' && fn ? choiceWord(t, 'noiseFunction', fn) : ''
  if (node.kind === FUNCTION_CALL)
    return node.function ? basename(node.function).replace(MATERIAL_EXTENSION, '') : ''
  const named = nameOf(node)
  if (node.texture) return [named, basename(node.texture)].filter(Boolean).join(' · ')
  return [named, valueText(node.props.value)].filter(Boolean).join(' = ')
}

/** A vector parameter's or a colour constant's colour: its first three components, linear. */
function swatchOf(node: GraphNodeDoc): string | null {
  if (node.kind !== 'vectorParameter' && node.kind !== 'constant') return null
  const value = node.props.value
  if (!Array.isArray(value) || value.length < 3) return null
  return colourFromLinearRgb(value)
}

/** A channel's ink, its dot's and its wire's: R, G and B the axes', A grey. */
const CHANNEL_INK: Record<string, string> = {
  r: 'var(--color-axis-x)',
  g: 'var(--color-axis-y)',
  b: 'var(--color-axis-z)',
  a: 'var(--color-muted)',
}

/** The whole value, and every named pin: one grey, the text's own, faded. */
const WHOLE_INK = 'color-mix(in srgb, var(--color-text) 70%, transparent)'

/** The ink of a wire and of the dots at its ends. */
export const wireInk = (channel: string): string => CHANNEL_INK[channel] ?? WHOLE_INK

/**
 * A dot in its wire's ink: a ring while free, a disc once linked. The whole value's disc lets its
 * ring go: laid over the fill, that faded ink would read as a second, stronger grey round its edge.
 */
function dotInk(channel: string, linked: boolean): CSSProperties {
  const ink = wireInk(channel)
  if (!linked) return { borderColor: ink }
  return { background: ink, borderColor: ink === WHOLE_INK ? 'transparent' : ink }
}

/** Half a pin's dot, drawn `size-3`: 12 px. */
const DOT_RADIUS = 6

/**
 * A linked pin's last stretch of wire, from the node's edge to its dot, drawn over the body: the
 * wires are drawn under the nodes and end at the edge (`pinPoint`), so without it a wire would seem
 * to slip under the node rather than reach its pin. It stops at the dot's rim: a filled dot is
 * see-through enough that a line under it would show.
 */
function PinStub({ side, channel }: { side: 'start' | 'end'; channel: string }) {
  // Over the node's frame too, out to where the wire ends: the row is laid inside the frame.
  const reach = {
    width: PIN_INSET - DOT_RADIUS + NODE_BORDER,
    [side === 'start' ? 'left' : 'right']: -NODE_BORDER,
    background: wireInk(channel),
  }
  return (
    <span
      aria-hidden
      className="pointer-events-none absolute top-1/2 h-[1.5px] -translate-y-1/2"
      style={reach}
    />
  )
}

/** What ⌥/Alt+click cuts: the wire into an end, or every wire leaving an output. */
type WireCut = { to: WireEnd } | { from: GraphPin }

/**
 * Names on an element what ⌥/Alt+click cuts there. The canvas's one click reads it (`cutUnder`),
 * and the scissors' rule shows over it while the key is held (`editor.css`).
 */
export const cutMark = (cut: WireCut) => ({ 'data-cut-target': JSON.stringify(cut) })

/** The cut named at the place `target` lies in, back as `cutMark` wrote it; its action checks it. */
export function cutUnder(target: EventTarget): WireCut | null {
  const named =
    target instanceof Element
      ? target.closest('[data-cut-target]')?.getAttribute('data-cut-target')
      : null
  return named ? JSON.parse(named) : null
}

type PinProps = {
  /** The channel of the wire it holds or gives (`NodeBox.channels`). */
  channel: string
  /** A wire holds it: its dot is filled, a stub joins it to the edge, ⌥/Alt+click cuts there. */
  linked: boolean
  label: string
  hint: string
  /** Centred on the node's edge, where its wire ends, so no stub: a reroute's two dots. */
  onEdge?: boolean
  className?: string
}

type PinDotProps = PinProps & {
  side: 'start' | 'end'
  cut: WireCut
  onPointerDown?: (event: PointerEvent) => void
  'data-pin-node'?: string
  'data-pin-input'?: string
  'data-pin-output'?: string
}

/** A pin of a node: its dot in its channel's ink, hollow while free, and its stub once linked. */
function PinDot({
  side,
  channel,
  linked,
  label,
  hint,
  onEdge = false,
  className,
  cut,
  ...rest
}: PinDotProps) {
  const inset = side === 'start' ? 'relative ms-1' : 'relative me-1'
  const flush = side === 'start' ? '-ms-1.5' : '-me-1.5'
  return (
    <>
      {linked && !onEdge && <PinStub side={side} channel={channel} />}
      <button
        type="button"
        aria-label={label}
        className={cn(
          'size-3 cursor-crosshair rounded-full border',
          !linked && 'bg-panel',
          onEdge ? flush : inset,
          className,
        )}
        style={dotInk(channel, linked)}
        {...(linked ? cutMark(cut) : {})}
        {...HINT_TOP(hint)}
        {...rest}
      />
    </>
  )
}

/** Where a wire ends: a dragged wire reads which end the dot stands for (`pinUnder`). */
export function InputPin({ end, ...pin }: PinProps & { end: WireEnd }) {
  const ofGraph = 'output' in end
  return (
    <PinDot
      side="start"
      cut={{ to: end }}
      data-pin-node={ofGraph ? undefined : end.node}
      data-pin-input={ofGraph ? end.output : end.input}
      data-pin-output={ofGraph ? end.output : undefined}
      {...pin}
    />
  )
}

/** Where wires start: a press draws one. */
function OutputPin({
  from,
  onDown,
  ...pin
}: PinProps & { from: GraphPin; onDown: (event: PointerEvent) => void }) {
  return <PinDot side="end" cut={{ from }} onPointerDown={onDown} {...pin} />
}

/** A frame's head, its corners those of the frame inside its border (`NODE_BORDER`): a handle. */
export const NODE_HEAD = 'cursor-grab rounded-t-[calc(var(--radius-sc-sm)-1px)] px-2'

/** The frame a node with a head stands in, at its place on the canvas. */
export function NodeFrame({
  id,
  box,
  border,
  children,
}: {
  id: string
  box: Frame
  border: string
  children: ReactNode
}) {
  return (
    <div
      data-node={id}
      className={cn(
        'bg-panel absolute rounded-(--radius-sc-sm) border text-xs shadow-(--sc-shadow-floating)',
        border,
      )}
      style={frameStyle(box)}
    >
      {children}
    </div>
  )
}

type MaterialGraphNodeProps = {
  node: GraphNodeDoc
  box: NodeBox
  selected: boolean
  /** The first thing the engine refused here, or nothing. */
  fault: string | null
  /** The inputs that hold a wire, each with the channel it comes from (`''` for a whole value):
   *  their dot and stub wear that wire's ink. */
  wired: ReadonlyMap<string, string>
  /** The outputs, by rank, a wire leaves from: their dot is filled. */
  linked: ReadonlySet<number>
  /** Each told the node's id: the canvas hands every node the same two functions. */
  onHeaderDown: (event: PointerEvent, id: string) => void
  onOutputDown: (event: PointerEvent, id: string, rank: number) => void
  /** The node's value drawn on a square (an image URL) while the canvas shows previews. */
  preview?: string | null
}

/** The same table, without building anything when it is the same object, as at a pointer move. */
const sameTable = <T,>(left: Iterable<T>, right: Iterable<T>): boolean =>
  left === right || sameValues([...left], [...right])

/**
 * Whether a node would draw the same. The canvas works out every box and pin table again when the
 * file changes, so these are compared by what they hold: one edit draws its own node, not the graph.
 */
const drawsTheSame = (left: MaterialGraphNodeProps, right: MaterialGraphNodeProps): boolean =>
  left.node === right.node &&
  left.selected === right.selected &&
  left.fault === right.fault &&
  left.preview === right.preview &&
  left.onHeaderDown === right.onHeaderDown &&
  left.onOutputDown === right.onOutputDown &&
  sameValues(left.box, right.box) &&
  sameTable(left.wired, right.wired) &&
  sameTable(left.linked, right.linked)

/**
 * One node of the graph, at its place on the canvas: a header to drag, pins to wire. Drawn again
 * only when what it shows changes — not when another node is edited or dragged, or the graph is
 * panned.
 */
export const MaterialGraphNode = memo(function MaterialGraphNode({
  node,
  box,
  selected,
  fault,
  wired,
  linked,
  onHeaderDown,
  onOutputDown,
  preview,
}: MaterialGraphNodeProps) {
  const { t } = useTranslation()
  if (node.kind === REROUTE)
    return (
      <RerouteNode
        node={node}
        box={box}
        selected={selected}
        wired={wired.has('input')}
        linked={linked.has(0)}
        onHeaderDown={onHeaderDown}
        onOutputDown={onOutputDown}
      />
    )
  const kind = t(`material.nodeKinds.${node.kind}`)
  // A parameter is titled by the name an instance overrides it by; its kind and value under it.
  const named = titledByName(node)
  const value = node.texture ? basename(node.texture) : valueText(node.props.value)
  const line = named
    ? value
      ? t('material.paramValue', { value })
      : t('material.paramLine')
    : subtitleOf(node, t)
  const swatch = swatchOf(node)
  const inline = outputsInline(box.inputs, box.outputs)
  const rows = Math.max(box.inputs.length, box.outputs.length, 1)
  const callPins = node.kind === FUNCTION_CALL
  return (
    <NodeFrame
      id={node.id}
      box={box}
      border={selected ? 'border-accent' : fault ? 'border-error' : 'border-border'}
    >
      <div
        className={cn(NODE_HEAD, familyLook(node.kind).header)}
        onPointerDown={event => onHeaderDown(event, node.id)}
        {...HINT_TOP(
          named
            ? t('material.namedNodeHint', { kind, hint: t(`material.nodeHints.${node.kind}`) })
            : t(`material.nodeHints.${node.kind}`),
        )}
      >
        <div className="flex items-center gap-1.5 font-medium" style={{ height: HEADER }}>
          <span className="min-w-0 flex-1 truncate">{nodeTitle(node, kind)}</span>
          {fault && (
            <span
              role="img"
              aria-label={t('material.nodeFault')}
              className="text-error flex shrink-0"
              {...HINT_TOP(t('material.nodeFaultHint', { message: fault }))}
            >
              <UiIcon path={mdiAlertCircle} size={14} />
            </span>
          )}
        </div>
      </div>
      {hasSubtitle(node) && (
        // The body's first line; a lone output's dot stands at its end.
        <div
          className={cn(
            'text-muted text-tiny absolute start-2 truncate',
            inline ? 'end-6' : 'end-2',
          )}
          style={{ top: HEADER + PAD, height: SUBTITLE, lineHeight: `${SUBTITLE}px` }}
        >
          {line}
        </div>
      )}
      {swatch && !inline && (
        <span
          role="img"
          aria-label={t('material.swatch')}
          className="border-border absolute start-2 rounded-(--radius-sc-sm) border"
          style={{
            top: box.rowsTop + 2,
            width: box.width / 2 - 16,
            height: rows * ROW - 4,
            background: swatch,
          }}
          {...HINT_TOP(t('material.swatchHint'))}
        />
      )}
      {box.inputs.map((input, rank) => (
        <div
          key={input}
          className="absolute start-0 flex items-center gap-1.5"
          style={{ top: box.rowsTop + rank * ROW, height: ROW }}
        >
          <InputPin
            end={{ node: node.id, input }}
            channel={wired.get(input) ?? ''}
            linked={wired.has(input)}
            label={input}
            hint={t('material.inputPinHint')}
          />
          <span className="text-muted">{input}</span>
        </div>
      ))}
      {box.outputs.map((mask, rank) => (
        <div
          key={`${mask}:${rank}`}
          className="absolute end-0 flex items-center gap-1.5"
          style={{ top: box.rowsTop + rank * ROW, height: ROW }}
        >
          {!inline && <span className="text-muted">{callPins ? mask : outputLabel(mask)}</span>}
          <OutputPin
            from={{ node: node.id, output: rank }}
            onDown={event => onOutputDown(event, node.id, rank)}
            channel={box.channels[rank] ?? ''}
            linked={linked.has(rank)}
            label={(callPins ? mask : outputLabel(mask)) || t('material.wholeValue')}
            hint={t('material.outputPinHint')}
          />
        </div>
      ))}
      {preview !== undefined && (
        <div
          className="border-border bg-viewport absolute start-1/2 -translate-x-1/2 overflow-hidden rounded-(--radius-sc-sm) border rtl:translate-x-1/2"
          style={{
            top: box.height - PREVIEW_SIZE - PAD,
            width: PREVIEW_SIZE,
            height: PREVIEW_SIZE,
          }}
          {...HINT_TOP(t('material.nodePreviewHint'))}
        >
          {preview && <img src={preview} alt="" className="size-full" draggable={false} />}
        </div>
      )}
    </NodeFrame>
  )
}, drawsTheSame)

/** A reroute: a dot on its wire, dragged by itself, wired at both ends. */
function RerouteNode({
  node,
  box,
  selected,
  wired,
  linked,
  onHeaderDown,
  onOutputDown,
}: Pick<MaterialGraphNodeProps, 'node' | 'box' | 'selected' | 'onHeaderDown' | 'onOutputDown'> & {
  wired: boolean
  linked: boolean
}) {
  const { t } = useTranslation()
  return (
    <div
      data-node={node.id}
      className="absolute flex items-center justify-between"
      style={frameStyle(box)}
    >
      <InputPin
        end={{ node: node.id, input: 'input' }}
        channel=""
        linked={wired}
        label={t('material.nodeKinds.reroute')}
        hint={t('material.inputPinHint')}
        onEdge
      />
      <span
        className={cn('size-2.5 cursor-grab rounded-full', selected ? 'bg-accent' : 'bg-text/70')}
        onPointerDown={event => onHeaderDown(event, node.id)}
        {...HINT_TOP(t('material.nodeHints.reroute'))}
      />
      <OutputPin
        from={{ node: node.id, output: 0 }}
        onDown={event => onOutputDown(event, node.id, 0)}
        channel=""
        linked={linked}
        label={t('material.wholeValue')}
        hint={t('material.outputPinHint')}
        onEdge
      />
    </div>
  )
}
