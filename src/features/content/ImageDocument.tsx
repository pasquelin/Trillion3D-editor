import { TRANSPARENCY_CHECKER } from '@/components/styles'
import type { IDockviewPanelProps } from 'dockview-react'
import { useCallback, useEffect, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { isUnder } from '@shared/domain/folder'
import { VIEWPORT_READOUT } from '@/components/styles'
import { sameSize, type Size } from '@/engines/core/geometry'
import {
  fitTo,
  zoomCanvasAt,
  zoomedViewport,
  type Viewport,
  type ZoomStep,
  WHEEL_PER_DOUBLING,
} from '@/engines/canvas/viewport'
import { ZOOM_COMMANDS, ZOOM_STEPS } from '@/features/image/canvasView'
import { ZoomBar } from '@/features/image/ZoomBar'
import { DocumentsMessage } from '@/features/shell/Documents/DocumentsMessage'
import { useFrontPath, type DocumentParams } from '@/features/shell/documents'
import { hearKey, keysQuiet } from '@/features/shell/shortcuts'
import { cn } from '@/helpers/cn'
import { formatBytes } from '@/helpers/format'
import { useFilesSettled } from '@/hooks/useFilesSettled'
import { assetKindOf } from '@/model/project'
import type { FileChange } from '@/stores/project'
import type { FileEntry } from '@/vfs/types'
import { useProjectFileUrl } from './useProjectFileUrl'

/** What the view is measured against: the panel, and the picture once it has decoded. */
type Sizes = { host: Size; picture: Size | null; framedFor: Size | null }

/**
 * What the image editor does not paint — a KTX2, an HDR —, in AI Desktop Studio's image document
 * frame without its tools: the checker under the whole surface, the zoom bar in the corner, no
 * scrollbar — the wheel moves the picture, ⌘/Ctrl + wheel or a pinch zooms it, ⌘= ⌘- ⌘0 ⌘1 while
 * its tab is in front. A picture the editor paints opens in `ImageEditor` instead.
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

  /** The four zoom steps, from the bar or a key: the image editor's own (`zoomedViewport`). */
  const zoom = useCallback((step: ZoomStep) => {
    const { host: room, picture } = sizes.current
    if (!picture || room.width === 0 || room.height === 0) return
    setViewport(held => held && zoomedViewport(step, held, picture, room))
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

  // The `canvas` scope's zoom keys, heard while this tab is in front — ⌘= and ⌘- would zoom the
  // whole page otherwise: on the document, bubbling, ahead of the page-wide listener on the
  // window, which skips a key already taken.
  useEffect(() => {
    if (!front) return
    const onKey = (event: KeyboardEvent) => {
      if (keysQuiet(event)) return
      hearKey(event, ['canvas'], command => {
        const step = ZOOM_STEPS.find(one => ZOOM_COMMANDS[one] === command)
        return step ? () => zoom(step) : null
      })
    }
    document.addEventListener('keydown', onKey)
    return () => document.removeEventListener('keydown', onKey)
  }, [front, zoom])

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
      <div
        ref={host}
        className={cn('relative min-w-0 flex-1 overflow-hidden', !film && TRANSPARENCY_CHECKER)}
      >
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
        {viewport && <ZoomBar scale={viewport.scale} onZoom={zoom} />}
      </div>
    </div>
  )
}
