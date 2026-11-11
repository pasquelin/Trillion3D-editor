import {
  useEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
  type CSSProperties,
} from 'react'
import { useTranslation } from 'react-i18next'
import { messageOf } from '@shared/guards'
import { PICTURES } from '@shared/domain/asset'
import { mdiImageSizeSelectLarge } from '@mdi/js'
import { AssetDropTarget } from '@/components/AssetDropTarget'
import { EmptyState } from '@/components/EmptyState'
import { CanvasReadout } from '@/components/CanvasReadout'
import { PANE_TOOLBAR_COLUMN, TRANSPARENCY_CHECKER } from '@/components/styles'
import { useColumnWidth } from '@/components/Toolbar/paneColumn'
import { Toolbar } from '@/components/Toolbar/Toolbar'
import { ZoomBar } from '@/components/ZoomBar'
import { act, runAction } from '@/core/actions/registry'
import { RULER_SIZE } from '@/engines/canvas/CanvasOverlay'
import { layerById, type TextLayer } from '@/engines/canvas/canvasState'
import type { Size } from '@/engines/core/geometry'
import { addLayerId, removeLayer } from '@/engines/canvas/commands'
import { DocumentsMessage } from '@/features/shell/Documents/DocumentsMessage'
import { runCommand } from '@/features/shell/commandRunner'
import { holdFrontScope } from '@/features/shell/frontVerbs'
import { markDocumentModified, useFrontPath } from '@/features/shell/documents'
import { isShownIn, panelsStore } from '@/features/shell/panels'
import { cn } from '@/helpers/cn'
import { useDocumentVerbs } from '@/hooks/useDocumentKeys'
import { useImageEngine } from '@/hooks/useImageEngine'
import { useCommandKey } from '@/hooks/useShortcutLabel'
import {
  canvasEntryOf,
  discardLastCanvasStep,
  heldAsNoFile,
  isCanvasDirty,
  runCanvasCommand,
  useCanvases,
} from '@/stores/canvases'
import {
  canvasViewOf,
  filteringOf,
  toolOf,
  typedCaptionOf,
  typingOf,
  useCanvasViews,
} from '@/stores/canvasViews'
import {
  ensurePicture,
  keepPicture,
  MAX_PICTURE_SIDE,
  PictureTooLarge,
  releasePicture,
  savesBeside,
} from '../imageFiles'
import { IMAGE_KEYS } from '../imageKeys'
import { onPictureChange, PICTURE_STORES } from '../imageMenus'
import {
  armedBy,
  armingCommand,
  cursorFor,
  groupOf,
  IMAGE_TOOLS,
  PLACE_IMAGE,
  placesImage,
} from '../imageTools'
import { ImageColors } from './ImageColors'
import { ImageText } from './ImageText'
import { ImageToolOptions } from './ImageToolOptions'

/** The caption of a picture being typed, read back from its stack: the field edits it. */
const typedCaption = (path: string): TextLayer | null =>
  typedCaptionOf(useCanvasViews.getState(), path, canvasEntryOf(path)?.state)

/**
 * The caption on screen, followed in both stores. One deleted under its field — by an agent, by an
 * undo — is let go of too: a ⌘Z bringing it back must not open its field again and take the keys
 * from the page.
 */
function useTypedCaption(path: string): TextLayer | null {
  const caption = useSyncExternalStore(onPictureChange, () => typedCaption(path))
  useEffect(() => {
    if (!caption) useCanvasViews.getState().setTyping(path, null)
  }, [path, caption])
  return caption
}

/**
 * Ends typing a caption: one left empty goes — and leaves no step behind when it was born in this
 * session and never typed into. Only while it is still the caption on screen: a click elsewhere
 * opens the NEXT one before this blur is delivered.
 */
function endTyping(path: string, closed: string): void {
  const views = useCanvasViews.getState()
  const entry = canvasEntryOf(path)
  const typed = typingOf(views, path, entry?.state)
  const layer = entry ? layerById(entry.state, closed) : null
  if (entry && layer?.kind === 'text' && layer.text.trim() === '') {
    if (!discardLastCanvasStep(path, addLayerId(closed)))
      runCanvasCommand(path, removeLayer(closed))
  }
  if (typed === closed) views.setTyping(path, null)
}

/**
 * The Text panel comes up while a type tool or a caption is armed, and Details comes back once
 * neither is — a caption's type is set while it is typed.
 */
function useTextPanelFollow(path: string, front: boolean): void {
  const armed = useCanvasViews(state => toolOf(state, path).armed)
  const caption = useCanvases(state => {
    const stack = state.entries[path]?.state
    return stack ? layerById(stack, stack.activeLayerId)?.kind === 'text' : false
  })
  const wanted = front && (armed === 'text' || armed === 'textPath' || caption)
  useEffect(() => {
    if (!front) return
    const panels = panelsStore.getState()
    if (wanted && !isShownIn(panels, 'text')) panels.show('text')
    if (!wanted && isShownIn(panels, 'text')) panels.show('details')
  }, [front, wanted])
}

/** The canvas of a held picture: the engine's surface, the tool column, the options and the zoom. */
function ImageStage({ path, front }: { path: string; front: boolean }) {
  const { t } = useTranslation()
  const host = useRef<HTMLDivElement>(null)
  useImageEngine(path, host)
  // What the tab draws of the view and the tool, and nothing else: a pan or a zoom rewrites the
  // viewport every frame, a slider the brush on every step, and the engine is handed both directly
  // (`useImageEngine`); the zoom bar reads its scale itself (`PictureZoom`).
  const rulers = useCanvasViews(state => canvasViewOf(state, path).rulers)
  const armed = useCanvasViews(state => toolOf(state, path).armed)
  const modes = useCanvasViews(state => toolOf(state, path).modes)
  // A filter being set leaves the canvas to the hand (`useImageEngine`), and the cursor says so.
  const filtering = useCanvasViews(state => filteringOf(state, path) !== null)
  const caption = useTypedCaption(path)
  const width = useCanvases(state => state.entries[path]?.state.width ?? 0)
  const height = useCanvases(state => state.entries[path]?.state.height ?? 0)
  // Read reduced, never saved: ⌘S writes a new picture beside it, which the readout says.
  const reduced = useCanvases(() => heldAsNoFile(path))
  const keyOf = useCommandKey()
  // What the rulers take from the top and the left when they are on, and nothing when they are off.
  // The LEFT in every language: the canvas draws them there, so a margin-left clears them for
  // whatever sits on that side — the column, its options and the readout in LTR, the zoom bar in
  // RTL — and moves nothing anchored to the right.
  const inset = rulers ? RULER_SIZE : 0
  const ruled = { marginLeft: inset }
  // The column's width, so the options bar starts past it once it wraps into two.
  const column = useColumnWidth()

  useTextPanelFollow(path, front)

  const tools = useMemo(
    () =>
      IMAGE_TOOLS.map(entry => ({
        ...entry,
        activeMode: modes[entry.id],
        shortcut: keyOf(armingCommand(entry.id, modes[entry.id])),
        modes: entry.modes?.map(mode => ({
          ...mode,
          shortcut: keyOf(armingCommand(entry.id, mode.id)),
        })),
      })),
    [modes, keyOf],
  )

  const arm = (group: string, mode?: string): void => {
    // « Image… » arms nothing: it asks for a picture to place, as its menu row does.
    if (placesImage(group, mode)) return void runCommand(PLACE_IMAGE)
    const tool = armedBy(group, mode)
    if (tool) act('image.setTool', { path, tool }, 'ui')
  }
  // A group's own button arms the mode it already shows.
  const press = (group: string): void => arm(group, modes[group])

  return (
    <div className="flex h-full min-h-0">
      <div className={cn('relative min-w-0 flex-1 overflow-hidden', TRANSPARENCY_CHECKER)}>
        {/* A picture dropped from the Content Browser is placed as a layer, as « Image… » places it. */}
        <AssetDropTarget
          accepts={PICTURES}
          filesAreInternal
          outlined={false}
          onDrop={asset => act('image.placeImage', { path, source: asset.id }, 'ui')}
          className="absolute inset-0"
        >
          <div
            ref={host}
            className="absolute inset-0"
            style={{ cursor: cursorFor(filtering ? 'hand' : armed) }}
          />
        </AssetDropTarget>
        {caption && (
          <ImageText
            key={caption.id}
            path={path}
            layer={caption}
            label={t('imageTools.textEditing')}
            onDone={closed => endTyping(path, closed)}
          />
        )}
        {/* `contents`: a handle on the column for its measure, with no box of its own. */}
        <div ref={column.holder} className="contents">
          <Toolbar
            className={PANE_TOOLBAR_COLUMN}
            style={{ ...ruled, marginTop: inset }}
            label={t('imageTools.tools')}
            tools={tools}
            activeTool={groupOf(armed).group}
            onTool={press}
            onMode={arm}
            extras={<ImageColors path={path} />}
          />
        </div>
        <ImageToolOptions path={path} inset={inset} column={column.width} />
        <CanvasReadout
          facts={[
            t('content.image.pixels', { width, height }),
            reduced
              ? t('image.savesReduced', { max: MAX_PICTURE_SIDE })
              : savesBeside(path) && t('image.savesBeside'),
          ]}
          style={ruled}
        />
        <PictureZoom path={path} style={ruled} />
      </div>
    </div>
  )
}

/**
 * The picture's zoom bar, on its own: a wheel or a pinch changes the scale up to sixty times a
 * second, and only the readout has anything to draw for it.
 */
function PictureZoom({ path, style }: { path: string; style: CSSProperties }) {
  const scale = useCanvasViews(state => canvasViewOf(state, path).viewport.scale)
  return (
    <ZoomBar scale={scale} onZoom={zoom => act('image.zoom', { path, zoom }, 'ui')} style={style} />
  )
}

/** Why a picture's tab could not open it: what was said, and its size when past the largest. */
type Failure = { message: string; tooLarge: Size | null }

/**
 * A picture of the project, open for painting — AI Desktop Studio's image document without its
 * AI: its canvas on the transparency checker, the tool column, the options bar and the zoom bar.
 * The picture is read when the tab opens and let go when it closes: its pixels live in its engine.
 * One past the largest side offers to open reduced (`image.open { reduce: true }`), the empty state
 * a sky without a picture offers its way out with.
 */
export function ImageEditor({ path }: { path: string }) {
  const { t } = useTranslation()
  const [failure, setFailure] = useState<Failure | null>(null)
  const held = useCanvases(state => state.entries[path] !== undefined)
  const dirty = useCanvases(state => isCanvasDirty(state, path))
  // Unreadable, it has nothing to answer: Édition and the picture's keys go back to the page.
  const front = useFrontPath('image') === path && failure === null

  // Édition's verbs on the picture, and its own keys — the Image and Window menus' rows — heard
  // page-wide before the level's, as its rows run them, from the moment the tab is in front: while
  // it opens too, ⌘= zooms the picture, not the page, and what needs its pixels says it waits.
  useDocumentVerbs(front, path, IMAGE_KEYS, PICTURE_STORES)
  useEffect(() => (front ? holdFrontScope('canvas') : undefined), [front])

  // Held for as long as the tab shows it — a tab laid down again under a moved file keeps it.
  useEffect(() => {
    keepPicture(path)
    return () => releasePicture(path)
  }, [path])

  // Read when the tab opens, and again when its edits were thrown away under it.
  useEffect(() => {
    if (held) return
    let alive = true
    setFailure(null)
    ensurePicture(path).catch((error: unknown) => {
      if (alive)
        setFailure({
          message: messageOf(error),
          tooLarge: error instanceof PictureTooLarge ? error.size : null,
        })
    })
    return () => {
      alive = false
    }
  }, [path, held])

  useEffect(() => markDocumentModified('image', path, dirty), [path, dirty])

  // Held since — opened reduced by an agent while this said why it could not —, it shows.
  if (held) return <ImageStage path={path} front={front} />
  if (failure?.tooLarge)
    return (
      <EmptyState
        icon={mdiImageSizeSelectLarge}
        message={t('image.tooLarge', {
          width: failure.tooLarge.width,
          height: failure.tooLarge.height,
          max: MAX_PICTURE_SIDE,
        })}
        action={{
          label: t('image.reduce', { max: MAX_PICTURE_SIDE }),
          hint: t('image.reduceHint', { max: MAX_PICTURE_SIDE }),
          onClick: () => {
            setFailure(null)
            // Failing reduced too, the tab says why rather than wait on a picture never held.
            void runAction('image.open', { path, reduce: true }, 'ui').then(result => {
              if (!result.ok) setFailure({ message: result.error, tooLarge: null })
            })
          },
        }}
      />
    )
  if (failure)
    return <DocumentsMessage message={t('image.unreadable', { message: failure.message })} />
  return <DocumentsMessage message={t('image.loading')} />
}
