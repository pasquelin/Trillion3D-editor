import { mdiCubeOutline } from '@mdi/js'
import type { IDockviewPanelProps } from 'dockview-react'
import { useRef, useSyncExternalStore } from 'react'
import { useTranslation } from 'react-i18next'
import { useShallow } from 'zustand/react/shallow'
import { act } from '@/core/actions/registry'
import { EmptyState } from '@/components/EmptyState'
import { useBarBox, useColumnWidth } from '@/components/Toolbar/paneColumn'
import { PlayOverlay } from '@/features/play/PlayOverlay'
import type { DocumentParams } from '@/features/shell/documents'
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
import { dropAsset, droppedPlacement, dropPlacement } from './dropAsset'
import { PLACE_MIME } from '@/features/place/placeItems'
import { useViewport, type MarqueeSource } from './useViewport'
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
  const { t, i18n } = useTranslation()
  const canvas = useRef<HTMLCanvasElement | null>(null)
  const { viewport, status, marquee } = useViewport(canvas, document)
  const playing = useEditorStore(state => state.play === 'playing')
  const immersive = useEditorStore(state => state.immersive)
  const navigating = useEditorStore(state => state.navigating)
  const flySpeed = useEditorStore(state => state.flySpeed)
  const quad = useEditorStore(state => state.quad && state.play !== 'playing')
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
        if (tile) void dropLibraryTile(viewport, tile, at.x, at.y)
        else if (placement) void dropPlacement(viewport, placement, at.x, at.y)
        // Read now, the event emptied once this returns: an asset of the account's library starts
        // down before the view is asked where it fell.
        else void dropAsset(viewport, droppedAsset(event), at.x, at.y)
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
          <ViewportSnapBar after={playing ? undefined : column.width} overGame={playing} />
        </div>
      )}
      {viewport && quad && (
        <ViewportPaneGrid
          views={panes}
          cameras={cameras}
          onView={(pane, view) => act('viewport.setPaneView', { pane, view }, 'ui')}
          under={snapBar.box?.bottom}
        />
      )}
      {viewport && (
        // `contents`: a handle on the column for its measure, with no box of its own.
        <div ref={column.holder} className="contents" inert={playing}>
          <ViewportToolbar />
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
      {document === SCENE_DOCUMENT && <PlayOverlay />}
    </div>
  )
}

/** The rectangle under the pointer: redrawn alone while it is dragged. */
function DraggedMarquee({ source }: { source: MarqueeSource }) {
  return <ViewportMarquee box={useSyncExternalStore(source.subscribe, source.get)} />
}
