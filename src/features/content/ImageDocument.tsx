import type { IDockviewPanelProps } from 'dockview-react'
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { bindingOf, commandFor, type CommandId } from '@shared/domain/command'
import { isUnder } from '@shared/domain/folder'
import { signatureOf } from '@shared/domain/shortcut'
import { VIEWPORT_READOUT } from '@/components/styles'
import type { Size } from '@/engines/core/geometry'
import {
  centerOn,
  fitTo,
  nextZoom,
  previousZoom,
  zoomCanvasAt,
  type Viewport,
  WHEEL_PER_DOUBLING,
} from '@/engines/canvas/viewport'
import { ZoomBar } from '@/features/image/ZoomBar'
import { DocumentsMessage } from '@/features/shell/Documents/DocumentsMessage'
import { useFrontPath, type DocumentParams } from '@/features/shell/documents'
import { keyboardElsewhere, keysQuiet } from '@/features/shell/shortcuts'
import { cn } from '@/helpers/cn'
import { formatBytes } from '@/helpers/format'
import { IS_MAC } from '@/helpers/platform'
import { useFilesSettled } from '@/hooks/useFilesSettled'
import { useShortcutLabel } from '@/hooks/useShortcutLabel'
import { assetKindOf } from '@/model/project'
import { currentOverrides, useBindingOverrides } from '@/stores/bindings'
import type { FileChange } from '@/stores/project'
import type { FileEntry } from '@/vfs/types'
import { useProjectFileUrl } from './useProjectFileUrl'

/**
 * The transparency checker, as one repeating gradient — no image, and no hex: a painted white
 * has to be distinguishable from nothing at all, which a plain white page never allows.
 */
const CHECKER = cn(
  'bg-[length:16px_16px]',
  'bg-[image:repeating-conic-gradient(var(--color-chassis)_0_25%,var(--color-panel)_0_50%)]',
)

type ZoomCommand = Extract<CommandId, `canvas.zoom${string}`>

/** What the view is measured against: the panel, and the picture once it has decoded. */
type Sizes = { host: Size; picture: Size | null; framedFor: Size | null }

const sameSize = (a: Size, b: Size) => a.width === b.width && a.height === b.height

const isZoomCommand = (id: CommandId | null): id is ZoomCommand =>
  id === 'canvas.zoomIn' ||
  id === 'canvas.zoomOut' ||
  id === 'canvas.zoomFit' ||
  id === 'canvas.zoomActual'

/**
 * A picture of the project, in AI Desktop Studio's image document frame without its tools: the
 * checker under the whole surface, the zoom bar in the corner, no scrollbar — the wheel moves the
 * picture, ⌘/Ctrl + wheel or a pinch zooms it, ⌘= ⌘- ⌘0 ⌘1 while its tab is in front.
 *
 * A film has no document of its own (ADS opens one in its montage, which the editor has not): here
 * it gets the browser's player, fitted to the frame, with no zoom to fight its controls.
 */
export function ImageDocument({ params }: IDockviewPanelProps<DocumentParams>) {
  const { t, i18n } = useTranslation()
  const path = params.path
  const [entry, setEntry] = useState<FileEntry | null | undefined>(undefined)
  const [natural, setNatural] = useState<Size | null>(null)
  /** The file came through and the browser cannot show it: a blank surface would say nothing. */
  const [undrawable, setUndrawable] = useState(false)
  /** `null` until the picture is framed: shown at the identity first, it would flash a corner. */
  const [viewport, setViewport] = useState<Viewport | null>(null)
  const host = useRef<HTMLDivElement>(null)
  // Refs, not state: the wheel and the resize observer read them between two renders.
  const sizes = useRef<Sizes>({ host: { width: 0, height: 0 }, picture: null, framedFor: null })
  const url = useProjectFileUrl(entry ? path : null, entry?.modified ?? 0)
  const film = assetKindOf(path) === 'video'
  const front = useFrontPath('image') === path
  const bindings = useBindingOverrides()
  const label = useShortcutLabel()
  // The surface exists only while the file does: the listeners below re-attach when it returns.
  const missing = entry === null

  // A file written again gets another chance.
  useEffect(() => setUndrawable(false), [url])

  // Its own file alone, or a folder taken away with it: a compile writes hundreds of others.
  const touches = useCallback(
    (change: FileChange) => change.path === path || isUnder(path, change.path),
    [path],
  )
  useFilesSettled(
    async (fs, alive) => {
      const found = await fs.stat(path)
      if (alive()) setEntry(found?.kind === 'file' ? found : null)
    },
    [path],
    touches,
  )

  /**
   * The first sight of the picture, and the reframing a picture of another size calls for — as
   * ADS's `frameDocument`. A resized PANEL keeps the framing the reader chose.
   */
  const frame = useCallback(() => {
    const { host: room, picture, framedFor } = sizes.current
    if (!picture || room.width === 0 || room.height === 0) return
    if (framedFor && sameSize(framedFor, picture)) return
    sizes.current.framedFor = picture
    setViewport(fitTo(picture, room))
  }, [])

  useEffect(() => {
    const node = host.current
    if (!node) return
    const observer = new ResizeObserver(() => {
      sizes.current.host = { width: node.clientWidth, height: node.clientHeight }
      frame()
    })
    observer.observe(node)
    return () => observer.disconnect()
  }, [frame, missing])

  /** The four zoom commands, from the bar or a key: one place, so both centre the same way. */
  const zoom = useCallback((command: ZoomCommand) => {
    const { host: room, picture } = sizes.current
    if (!picture || room.width === 0 || room.height === 0) return
    // A key has no pointer to zoom towards: the middle of what is seen.
    const middle = { x: room.width / 2, y: room.height / 2 }
    setViewport(held => {
      if (!held) return held
      switch (command) {
        case 'canvas.zoomIn':
          return zoomCanvasAt(held, nextZoom(held.scale), middle)
        case 'canvas.zoomOut':
          return zoomCanvasAt(held, previousZoom(held.scale), middle)
        case 'canvas.zoomFit':
          return fitTo(picture, room)
        case 'canvas.zoomActual':
          return centerOn(picture, room, 1)
      }
    })
  }, [])

  // Not React's `onWheel`, which is passive: ⌘ + wheel and a pinch must zoom the picture, not the
  // page. A bare wheel moves the picture under a still pointer, as ADS's `CanvasInput` does.
  useEffect(() => {
    const node = host.current
    if (!node) return
    const onWheel = (event: WheelEvent) => {
      event.preventDefault()
      const box = node.getBoundingClientRect()
      const anchor = { x: event.clientX - box.left, y: event.clientY - box.top }
      setViewport(held => {
        if (!held) return held
        if (event.ctrlKey || event.metaKey)
          // Exponential, so a notch feels the same at 5% and at 800%.
          return zoomCanvasAt(
            held,
            held.scale * Math.exp(-event.deltaY / WHEEL_PER_DOUBLING),
            anchor,
          )
        return { ...held, x: held.x - event.deltaX, y: held.y - event.deltaY }
      })
    }
    node.addEventListener('wheel', onWheel, { passive: false })
    return () => node.removeEventListener('wheel', onWheel)
  }, [missing])

  // The `canvas` scope, heard while this tab is in front: on the document, bubbling, ahead of the
  // page-wide listener on the window, which skips a key already taken.
  useEffect(() => {
    if (!front) return
    const onKey = (event: KeyboardEvent) => {
      if (keysQuiet(event) || keyboardElsewhere(event)) return
      const command = commandFor(signatureOf(event, IS_MAC), 'canvas', currentOverrides())
      if (!isZoomCommand(command)) return
      // ⌘= and ⌘- would zoom the whole page otherwise.
      event.preventDefault()
      zoom(command)
    }
    document.addEventListener('keydown', onKey)
    return () => document.removeEventListener('keydown', onKey)
  }, [front, zoom])

  const shortcuts = useMemo(
    () => ({
      zoomIn: label(bindingOf('canvas.zoomIn', bindings)),
      zoomOut: label(bindingOf('canvas.zoomOut', bindings)),
      fit: label(bindingOf('canvas.zoomFit', bindings)),
      actual: label(bindingOf('canvas.zoomActual', bindings)),
    }),
    [bindings, label],
  )

  if (missing) return <DocumentsMessage message={t('documents.missing')} />
  if (undrawable)
    return (
      <DocumentsMessage
        message={t(film ? 'content.video.undrawable' : 'content.image.undrawable')}
      />
    )

  const facts = [
    natural && t('content.image.pixels', { width: natural.width, height: natural.height }),
    entry && formatBytes(entry.size, unit => t(`units.${unit}`), i18n.language),
  ].filter(Boolean)

  return (
    <div className="flex h-full min-h-0">
      <div ref={host} className={cn('relative min-w-0 flex-1 overflow-hidden', !film && CHECKER)}>
        {url && film && (
          <video
            src={url}
            controls
            aria-label={path}
            onLoadedMetadata={event =>
              setNatural({
                width: event.currentTarget.videoWidth,
                height: event.currentTarget.videoHeight,
              })
            }
            onError={() => setUndrawable(true)}
            className="absolute inset-0 size-full object-contain"
          />
        )}
        {url && !film && (
          <img
            src={url}
            alt={path}
            draggable={false}
            onError={() => setUndrawable(true)}
            onLoad={event => {
              const picture = {
                width: event.currentTarget.naturalWidth,
                height: event.currentTarget.naturalHeight,
              }
              sizes.current.picture = picture
              setNatural(picture)
              frame()
            }}
            style={
              viewport
                ? {
                    transform: `translate(${viewport.x}px, ${viewport.y}px) scale(${viewport.scale})`,
                  }
                : undefined
            }
            className={cn(
              'absolute top-0 left-0 block max-w-none origin-top-left select-none',
              !viewport && 'invisible',
              // Past 100% a pixel is a block, not a blur: the viewer is where one judges them.
              viewport && viewport.scale > 1 && '[image-rendering:pixelated]',
            )}
          />
        )}
        {facts.length > 0 && (
          <div className={cn(VIEWPORT_READOUT, 'bottom-2 left-2 tabular-nums')}>
            {facts.join(' · ')}
          </div>
        )}
        {viewport && (
          <ZoomBar
            scale={viewport.scale}
            shortcuts={shortcuts}
            onZoomIn={() => zoom('canvas.zoomIn')}
            onZoomOut={() => zoom('canvas.zoomOut')}
            onFit={() => zoom('canvas.zoomFit')}
            onActual={() => zoom('canvas.zoomActual')}
          />
        )}
      </div>
    </div>
  )
}
