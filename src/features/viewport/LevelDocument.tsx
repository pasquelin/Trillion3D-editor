import { mdiCubeOutline } from '@mdi/js'
import type { IDockviewPanelProps } from 'dockview-react'
import { useRef, useSyncExternalStore, type ReactNode, type RefObject } from 'react'
import { useTranslation } from 'react-i18next'
import { useShallow } from 'zustand/react/shallow'
import { act } from '@/core/actions/registry'
import { EmptyState } from '@/components/EmptyState'
import { useBarBox, useColumnWidth } from '@/components/Toolbar/paneColumn'
import { PlayOverlay } from '@/features/play/PlayOverlay'
import type { DocumentKind, DocumentParams } from '@/features/shell/documents'
import { formatDecimal } from '@/helpers/format'
import { cn } from '@/helpers/cn'
import { useEditorStore } from '@/stores/editor'
import { SCENE_DOCUMENT, useLevelStore } from '@/stores/level'
import { ViewportMarquee } from './ViewportMarquee'
import { ViewportPaneGrid, ViewportPaneGutters } from './PaneGrid/ViewportPaneGrid'
import { ViewportAxes } from './ViewportAxes'
import { ViewportNavigationHint } from './ViewportNavigationHint'
import { ViewportSnapBar } from './snap/ViewportSnapBar'
import { ViewportToolbar } from './ViewportToolbar'
import { carriesAsset } from '@/features/content/assetDrag'
import { LIBRARY_DRAG } from '@/features/library/libraryMaking'
import { dropLibraryTile } from './dropLibraryTile'
import { droppedAsset } from '@/helpers/assetDrag'
import { dropAsset, droppedPlacement, dropPlacement, SCENE_DROPS, type DropSite } from './dropAsset'
import { PLACE_MIME } from '@/features/place/placeItems'
import { useViewport, type MarqueeSource } from './useViewport'
import type { Viewport } from '@/engine/viewport'
import { currentViewport, watchViewport, type ViewportStatus } from '@/engine/viewportRegistry'
import { ENGINE_CANVAS } from '@/components/panelStyles'

/** The level tab: the engine's view of the open scene, its tools, and the game when playing. */
export function LevelDocument(_props: IDockviewPanelProps<DocumentParams>) {
  return <SceneView document={SCENE_DOCUMENT} />
}

/**
 * The scene editor's view of `document` — the scene, or a model open as one (`model:<path>`) —,
 * with its tools; over the scene, the game while it plays.
 */
export function SceneView({ document }: { document: string }) {
  const canvas = useRef<HTMLCanvasElement | null>(null)
  const { viewport, status, marquee } = useViewport(canvas, document)
  return (
    <SceneViewFrame canvas={canvas} viewport={viewport} status={status} marquee={marquee} quad>
      {document === SCENE_DOCUMENT && <PlayOverlay />}
    </SceneViewFrame>
  )
}

type SceneViewFrameProps = {
  canvas: RefObject<HTMLCanvasElement | null>
  viewport: Viewport | null
  status: ViewportStatus
  marquee: MarqueeSource
  /** Whether the view lays out the quad layout's four views: the world's own canvas alone does. */
  quad?: boolean
  /** What the snap bar carries for this view alone, before Play. */
  bar?: ReactNode
  /** The kind of the tab the view is drawn in, whose modes its bar offers; absent, the edited
   *  document's. */
  kind?: DocumentKind
  /** Drawn over the picture, under the bars: what frames the view. */
  under?: ReactNode
  /**
   * Where a file, a place item or a library tile dropped on it lands: in the scene unless said — on
   * a sequence's stage, which shows no scene, in the sequence (`stageDrops`); on its view of the
   * scene, on its stand-ins too (`sequenceSceneDrops`).
   */
  drops?: DropSite
  /** Drawn over everything, the bars included: the game while it plays. */
  children?: ReactNode
}

/**
 * A view of a scene and its tools, whatever world it draws: the canvas, the drops it takes, the
 * rectangle being dragged, the tool column, the snap bar, each view's axes, and why it is not
 * drawing yet. The scene's own tab and a sequence's tab draw one each.
 */
export function SceneViewFrame({
  canvas,
  viewport,
  status,
  marquee,
  quad: lays = false,
  bar,
  kind,
  under,
  drops = SCENE_DROPS,
  children,
}: SceneViewFrameProps) {
  const { t, i18n } = useTranslation()
  const playing = useEditorStore(state => state.play === 'playing')
  // Two views of one scene side by side: the immersive view and the walk are the one's the actions
  // reach, never both.
  const reached = useSyncExternalStore(
    watchViewport,
    () => viewport !== null && currentViewport() === viewport,
  )
  const immersive = useEditorStore(state => state.immersive) && reached
  const navigating = useEditorStore(state => state.navigating) && reached
  const flySpeed = useEditorStore(state => state.flySpeed)
  const quad = useEditorStore(state => lays && state.quad && state.play !== 'playing')
  // The column's width, so the snap bar starts past it once it wraps into two.
  const column = useColumnWidth()
  // The snap bar's bottom edge, so the quad layout's top two names start under it.
  const snapBar = useBarBox()

  return (
    <div
      className={cn(
        'bg-viewport viewport-stats-theme relative h-full w-full overflow-hidden',
        // Immersive view: over the whole window, under the dialogs and the menus.
        immersive && 'fixed inset-0 z-30',
      )}
      data-immersive={immersive || undefined}
      // No frame while something hovers, as ADS's `AssetDropTarget outlined={false}`: the viewport
      // fills the centre, and the pointer's own "+" says the drop places something here.
      onDragOver={event => {
        const { types } = event.dataTransfer
        if (!carriesAsset(event) && !types.includes(PLACE_MIME) && !LIBRARY_DRAG.carries(event))
          return
        event.preventDefault()
        // Taken here: the centre's fallback behind would otherwise offer to open the file too.
        event.stopPropagation()
        event.dataTransfer.dropEffect = 'copy'
      }}
      onDrop={event => {
        const tile = LIBRARY_DRAG.idFrom(event)
        const placement = droppedPlacement(event.dataTransfer)
        if (!tile && !placement && !carriesAsset(event)) return
        event.preventDefault()
        // Consumed, a view still starting included, as `onDragOver` took it: what reaches the
        // centre behind is what nobody took, and it opens files.
        event.stopPropagation()
        if (!viewport) return
        const box = event.currentTarget.getBoundingClientRect()
        const at = { x: event.clientX - box.left, y: event.clientY - box.top }
        if (tile) void dropLibraryTile(viewport, tile, at.x, at.y, drops)
        else if (placement) void dropPlacement(viewport, placement, at.x, at.y, drops)
        // Read now, the event emptied once this returns: an asset of the account's library starts
        // down before the view is asked where it fell.
        else void dropAsset(viewport, droppedAsset(event), at.x, at.y, drops)
      }}
    >
      {/* What holds the views: the level's canvas, which the quad layout's four views share,
          each over its rectangle. */}
      <div className="absolute inset-0">
        <canvas
          ref={canvas}
          className={cn('block h-full w-full outline-none', ENGINE_CANVAS)}
          tabIndex={0}
          aria-label={t('panels.viewport')}
        />
      </div>
      {under}
      {viewport && quad && <ViewportPaneGutters />}
      <DraggedMarquee source={marquee} />
      {/* The studio's two bars: the tool column in the corner, the snap bar beside it. While a
          game runs the column stays mounted, as ADS keeps it, but under the game and `inert`;
          the snap bar stays over the game, so Stop sits exactly where Play was. In ADS's order,
          the four views' names between the two in the stack, the top two starting under the snap
          bar. */}
      {viewport && (
        // `contents`: a handle on the bar for its measure, with no box of its own.
        <div ref={snapBar.holder} className="contents">
          <ViewportSnapBar
            after={playing ? undefined : column.width}
            overGame={playing}
            extra={bar}
            kind={kind}
          />
        </div>
      )}
      {viewport && quad && <QuadPaneGrid under={snapBar.box?.bottom} />}
      {viewport && (
        // `contents`: a handle on the column for its measure, with no box of its own.
        <div ref={column.holder} className="contents" inert={playing}>
          <ViewportToolbar quad={lays} />
        </div>
      )}
      {/* Each view's axes and camera, in its bottom corner: hidden by itself while a game plays. */}
      {viewport && <ViewportAxes viewport={viewport} />}
      {navigating && !playing && <ViewportNavigationHint />}
      {/* What the walk mode is doing, for a reader: the hint above is hidden from them. */}
      <span className="sr-only" role="status" aria-live="polite" aria-atomic="true">
        {navigating
          ? [
              t('sceneNavigation.active'),
              flySpeed === null
                ? null
                : t('sceneNavigation.speed', {
                    value: formatDecimal(flySpeed, i18n.language, { digits: 1 }),
                  }),
              t('sceneNavigation.leave'),
            ]
              .filter(Boolean)
              .join(' ')
          : t('sceneNavigation.inactive')}
      </span>
      {/* One glyph, three sentences — starting, refused, failed — as the document messages. */}
      {status !== 'ready' && (
        <div className="absolute inset-0">
          <EmptyState
            icon={mdiCubeOutline}
            message={
              status === 'unsupported'
                ? t('viewport.noWebgpu')
                : status === 'failed'
                  ? t('viewport.failed')
                  : `${t('viewport.starting')} ${t('viewport.calibrating')}`
            }
          />
        </div>
      )}
      {children}
    </div>
  )
}

/**
 * What each of the quad layout's four views shows, named in its corner: drawn, and following the
 * level's cameras, only while the four views are.
 */
function QuadPaneGrid({ under }: { under: number | undefined }) {
  const panes = useEditorStore(state => state.panes)
  // The cameras of the level, so a quarter can look through one of them.
  const cameras = useLevelStore(
    useShallow(state =>
      (state.level?.actors ?? [])
        .filter(actor => actor.kind === 'camera')
        .map(actor => `${actor.id}\u0000${actor.name}`),
    ),
  ).map(entry => {
    const [id = '', name = ''] = entry.split('\u0000')
    return { id, name }
  })
  return (
    <ViewportPaneGrid
      views={panes}
      cameras={cameras}
      onView={(pane, view) => act('viewport.setPaneView', { pane, view }, 'ui')}
      under={under}
    />
  )
}

/** The rectangle under the pointer: redrawn alone while it is dragged. */
function DraggedMarquee({ source }: { source: MarqueeSource }) {
  return <ViewportMarquee box={useSyncExternalStore(source.subscribe, source.get)} />
}
