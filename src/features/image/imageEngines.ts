import { messageOf } from '@shared/guards'
import { CanvasEngine, type LayerPixels } from '@/engines/canvas/CanvasEngine'
import type { NoFloat } from '@/engines/canvas/canvasEngineSupport1'
import { registerFace } from '@/engines/canvas/canvasFonts'
import { allLayers, isRedrawn, shapeLayer, type CanvasState } from '@/engines/canvas/canvasState'
import type { SourcedTool } from '@/engines/canvas/canvasTool'
import { addLayer } from '@/engines/canvas/commands'
import { newId } from '@/helpers/ids'
import {
  armCanvasLayer,
  canvasEntryOf,
  canvasPathOf,
  markCanvasReady,
  runCanvasCommand,
  useCanvases,
} from '@/stores/canvases'
import { toolOf, useCanvasViews } from '@/stores/canvasViews'
import { writeLog } from '@/stores/editor'
import { i18n } from '@/i18n/i18n'
import { projectUrl } from '@/vfs/projectUrls'
import { holdEngine, shownEngine, type ShownEngine } from './canvasHosts'
import { captionAlong, newCaption, shapeName } from './components/layerWords'
import { guidePort } from './guidePort'
import { layerPort } from './layerPort'
import { pixelPort } from './pixelPort'
import { pathPort, slicePort } from './vectorPorts'

/**
 * The engines holding the pictures' pixels, one per reading of a file (its generation), kept
 * apart from the tab that shows one: when a picture's file moves, its tab is laid down again under
 * the new path and the same engine — strokes, history patches and all — moves into it. Built
 * here and held in `canvasHosts.ts`, which lets one go when its generation is no longer held:
 * the picture let go, or its file read again.
 */

/** What a press of a tool that copies says before ⌥-click gave it a source, naming the tool. */
const UNSET: Record<SourcedTool, string> = {
  clone: 'imageTools.cloneUnset',
  heal: 'imageTools.healUnset',
}

/** Whether the log has said the page gave no WebGL: once a session, every engine meeting it. */
let toldNoWebGL = false

/** The same for the float surfaces a `.hdr` or `.exr` picture needs. */
let toldNoFloat = false

/** What the log says of a float picture held in bytes, by why (`NoFloat`). */
const NO_FLOAT_WORDS = {
  page: 'image.noFloat',
  library: 'image.noFloatLibrary',
} satisfies Record<NoFloat, string>

/** What an engine tells the stores, at the path its picture is held at when it says it. */
function optionsOf(generation: number): ConstructorParameters<typeof CanvasEngine>[0] {
  const path = (): string => canvasPathOf(generation) ?? ''
  const views = () => useCanvasViews.getState()
  /** A view of the picture written only while it is held: let go, it has nowhere to land. */
  const toView = (write: (path: string) => void): void => {
    const held = canvasPathOf(generation)
    if (held) write(held)
  }
  const pixels = pixelPort(path)
  const layers = layerPort(path)
  /** A command of a gesture on the canvas, on the picture held at the path it is held at now. */
  const run = (command: Parameters<typeof runCanvasCommand>[1]): void =>
    toView(at => void runCanvasCommand(at, command))
  return {
    // The foreground, or with ⌥ the background — the colour pair at the foot of the column — and
    // of a float picture, the light it held there, which Details shows.
    onPick: ({ color, light }, background) =>
      toView(at => {
        views().setColor(at, background ? 'background' : 'foreground', color)
        views().setPickedLight(at, light)
      }),
    onThumbnails: thumbnails => toView(at => views().setThumbnails(at, thumbnails)),
    onSourceUnset: tool => writeLog('warning', 'image', i18n.t(UNSET[tool])),
    onSourceOff: () => writeLog('warning', 'image', i18n.t('imageTools.healOff')),
    onPixels: pixels.record,
    onPixelsDropped: pixels.drop,
    onViewport: viewport => toView(at => views().setViewport(at, viewport)),
    onSelection: selection => toView(at => views().setSelection(at, selection)),
    onHost: size => toView(at => views().setHost(at, size)),
    urlOf: projectUrl,
    onProblem: (subject, error) =>
      writeLog('warning', 'image', `${path()} — ${subject}: ${messageOf(error)}`),
    onNoWebGL: () => {
      if (toldNoWebGL) return
      toldNoWebGL = true
      writeLog('error', 'image', i18n.t('image.noWebgl'))
    },
    onNoFloat: reason => {
      if (toldNoFloat) return
      toldNoFloat = true
      writeLog('error', 'image', i18n.t(NO_FLOAT_WORDS[reason]))
    },
    // A caption clicked is typed into again; a fresh one is born empty in the brush's colour,
    // above the active layer as `image.addText` adds one, and typed into at once.
    onText: asked =>
      toView(at => {
        if ('layerId' in asked) {
          armCanvasLayer(at, asked.layerId)
          return views().setTyping(at, asked.layerId)
        }
        const id = newId()
        const color = toolOf(views(), at).brush.color
        const born = newCaption(id, '', asked.at, asked.box, color)
        if (runCanvasCommand(at, addLayer(born))) views().setTyping(at, id)
      }),
    // A grip of the caption is a drag of the layer: its steps merge into one entry.
    onTextBox: layers.resizeCaption,
    onShape: (at, drawn) => run(addLayer(shapeLayer(newId(), shapeName(drawn.shape), at, drawn))),
    onCropFrame: frame => toView(at => views().setCropFrame(at, frame)),
    // Words set on a path clicked, born empty in the brush's colour and typed into at once.
    onTextAlong: ({ pathId, subpath, offset }) =>
      toView(at => {
        const source = canvasEntryOf(at)?.state.paths.find(one => one.id === pathId)
        const run = source?.subpaths[subpath]
        if (!run) return
        const id = newId()
        const color = toolOf(views(), at).brush.color
        const born = captionAlong(id, '', run, { offset, side: 'above' }, color)
        if (runCanvasCommand(at, addLayer(born))) views().setTyping(at, id)
      }),
    guides: guidePort(path),
    layers,
    paths: pathPort(path),
    slices: slicePort(path),
    addFace: registerFace,
  }
}

/**
 * The pixels a file brings that the engine does not draw itself: a caption and a shape are drawn
 * from their state, and the copy of them a `.ora` holds is only what they looked like when it was
 * written — cut to the picture's edge then. Poured over them, it wiped a caption lying past the
 * edge, and left a shape doubled once its drawing moved. Their masks are pixels like any other.
 */
function drawnPixels(state: CanvasState, pixels: readonly LayerPixels[]): readonly LayerPixels[] {
  const redrawn = new Set(
    allLayers(state.layers)
      .filter(isRedrawn)
      .map(layer => layer.id),
  )
  return pixels.filter(one => one.mask || !redrawn.has(one.layerId))
}

/**
 * Mounts a new engine in `element`, then pours the file's pixels into it: ready once each layer is
 * drawn — unless it was let go meanwhile.
 */
async function open(
  generation: number,
  engine: CanvasEngine,
  element: HTMLElement,
  pixels: readonly LayerPixels[],
) {
  const stillHeld = (): ShownEngine | null => {
    const shown = shownEngine(generation)
    return shown?.engine === engine ? shown : null
  }
  await engine.mount(element)
  const shown = stillHeld()
  if (!shown) return
  // Its tab may have been laid down again while the engine started.
  engine.rehost(shown.element)
  await Promise.all(pixels.map(one => engine.restoreSnapshot(one)))
  if (stillHeld()) markCanvasReady(generation)
}

/**
 * Shows the picture held at `path` in `element`: its engine moved there when one holds this
 * reading of the file, else a new one built, mounted and handed the pixels read.
 */
export function attachEngine(path: string, element: HTMLElement): void {
  const entry = useCanvases.getState().entries[path]
  if (!entry) return
  const { generation } = entry
  const shown = shownEngine(generation)
  if (shown) {
    shown.element = element
    shown.engine.rehost(element)
    return
  }
  const engine = new CanvasEngine(optionsOf(generation))
  holdEngine(generation, engine, element)
  engine.apply(entry.state)
  open(generation, engine, element, drawnPixels(entry.state, entry.pixels)).catch(error =>
    writeLog('error', 'image', `${path}: ${messageOf(error)}`),
  )
}

/** The engine of the picture held at `path`, mounted or on its way. */
export function engineAt(path: string): CanvasEngine | null {
  const generation = useCanvases.getState().entries[path]?.generation
  return generation === undefined ? null : (shownEngine(generation)?.engine ?? null)
}
