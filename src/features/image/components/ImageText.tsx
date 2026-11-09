import { useEffect, useRef, useState, type CSSProperties } from 'react'
import { colourOf } from '@shared/domain/color'
import { familyStack } from '@/engines/canvas/canvasFonts'
import type { TextLayer } from '@/engines/canvas/canvasState'
import { setLayerText } from '@/engines/canvas/commands'
import { applyTo, placementOf } from '@/engines/canvas/layerSpace'
import { lettersAlong } from '@/engines/canvas/vectorPath'
import { toScreen, type Viewport } from '@/engines/canvas/viewport'
import { useCanvases } from '@/stores/canvases'
import { canvasViewOf, useCanvasViews } from '@/stores/canvasViews'
import { canvasDrag } from '../canvasDrag'

type ImageTextProps = {
  path: string
  layer: TextLayer
  label: string
  /** Named, never implied: a click elsewhere opens the NEXT caption before this one lets go. */
  onDone: (layerId: string) => void
}

/**
 * The caption being typed, as a field laid exactly over the box it will occupy — ADS's
 * `ImageDocumentText`. A DOM field rather than a caret painted into the canvas: the browser already
 * knows dead keys, input methods, selection by pointer and the clipboard. The layer's own sprite
 * steps aside while this is up (`CanvasEngine.setEditingText`), so the words are drawn once.
 *
 * Typing is a gesture on the canvas, as a stroke is: its keystrokes write the layer directly and
 * the whole session is ONE undo step — the gesture is this field's own, so a ⌘-drag of the block,
 * a panel edit or a ⌘Z in between ends that step, never the typing: what follows is one more.
 */
export function ImageText({ path, layer, label, onDone }: ImageTextProps) {
  const field = useRef<HTMLTextAreaElement>(null)
  // Read here, not handed down: only the field follows a pan, not the whole tab around it.
  const viewport = useCanvasViews(state => canvasViewOf(state, path).viewport)
  // The groups over the caption, which move and turn it as they move and turn its layers.
  const stack = useCanvases(state => state.entries[path]?.state)
  /**
   * Whether ⌘ is down. Held, the field stops taking the pointer so the canvas underneath gets the
   * drag and moves the block — the only way to place a caption without first stopping typing it.
   */
  const [passing, setPassing] = useState(false)
  // Its own for as long as the field is up: a caption typed again later is a step of its own. The
  // tab is laid down again under a moved file, and the field with it: `path` holds while it is up.
  const [typing] = useState(() => {
    const drag = canvasDrag(() => path)
    drag.begin()
    return drag
  })

  useEffect(() => {
    field.current?.focus()
    field.current?.select()
  }, [])

  // A point caption's field follows its own words, measured off what the browser laid out.
  useEffect(() => {
    const element = field.current
    if (!element || layer.box) return
    element.style.width = '0'
    element.style.width = `${element.scrollWidth}px`
    element.style.height = '0'
    element.style.height = `${element.scrollHeight}px`
  }, [layer.box, layer.text, layer.size, layer.font, layer.tracking, viewport.scale])

  useEffect(() => {
    const read = (event: KeyboardEvent): void => setPassing(event.metaKey)
    // The window losing focus never delivers the keyup: the field would stay deaf to the pointer.
    const drop = (): void => setPassing(false)
    window.addEventListener('keydown', read)
    window.addEventListener('keyup', read)
    window.addEventListener('blur', drop)
    return () => {
      window.removeEventListener('keydown', read)
      window.removeEventListener('keyup', read)
      window.removeEventListener('blur', drop)
    }
  }, [])

  if (!stack) return null
  // Laid as the engine draws the caption: under every group it hangs in, turned and scaled by
  // them as by itself. The viewport's zoom is in the sizes below, so the matrix keeps the rest.
  const placement = placementOf(stack, layer)
  const { a, b, c, d, tx, ty } = placement
  const at = toScreen(viewport, { x: tx, y: ty })
  const style: CSSProperties = layer.along
    ? alongStyle(layer, applyTo(placement, startOf(layer)), viewport, passing)
    : {
        left: at.x,
        top: at.y,
        width: layer.box ? layer.box.width * viewport.scale : 'auto',
        height: layer.box ? layer.box.height * viewport.scale : 'auto',
        whiteSpace: layer.box ? 'pre-wrap' : 'pre',
        transformOrigin: '0 0',
        transform: `matrix(${a}, ${b}, ${c}, ${d}, 0, 0)`,
        fontFamily: familyStack(layer.font),
        fontSize: layer.size * viewport.scale,
        lineHeight: `${layer.size * layer.lineHeight * viewport.scale}px`,
        letterSpacing: (layer.tracking / 1000) * layer.size * viewport.scale,
        textAlign: layer.align,
        color: colourOf(layer.color),
        pointerEvents: passing ? 'none' : 'auto',
      }

  return (
    <textarea
      data-sc="field:canvas.text"
      ref={field}
      aria-label={label}
      value={layer.text}
      onChange={event => typing.run(setLayerText(layer.id, { text: event.target.value }))}
      // Escape ends the session; Enter does not, since a caption has lines.
      onKeyDown={event => {
        if (event.key === 'Escape') onDone(layer.id)
      }}
      // A control of the editor taking the focus does not end it — the Text panel is read WHILE
      // the caption is typed. The canvas focuses nothing, so a click on it still ends it.
      onBlur={event => {
        if (event.relatedTarget === null) onDone(layer.id)
      }}
      spellCheck={false}
      style={style}
      // No border and no padding: every pixel of the box is where the words go.
      className="absolute resize-none overflow-visible border-0 bg-transparent p-0 outline-0"
    />
  )
}

/** Where a caption on a path starts: its first letter's foot, in its own space. */
function startOf(layer: TextLayer): { x: number; y: number } {
  const along = layer.along
  const [start] = along ? lettersAlong(along.subpath, [0], along.offset, along.side) : []
  return start ?? { x: 0, y: 0 }
}

/**
 * The field of a caption on a path: one line standing on where its words start, its own words
 * see-through — the curve goes on drawing them as they are typed (`setEditingText`) — and only
 * its caret and selection shown.
 */
function alongStyle(
  layer: TextLayer,
  start: { x: number; y: number },
  viewport: Viewport,
  passing: boolean,
): CSSProperties {
  const at = toScreen(viewport, start)
  const size = layer.size * viewport.scale
  return {
    left: at.x,
    top: at.y - size,
    whiteSpace: 'pre',
    fontFamily: familyStack(layer.font),
    fontSize: size,
    lineHeight: `${size * 1.2}px`,
    letterSpacing: (layer.tracking / 1000) * size,
    color: 'transparent',
    caretColor: colourOf(layer.color),
    pointerEvents: passing ? 'none' : 'auto',
  }
}
