import { mdiClose, mdiFullscreen, mdiFullscreenExit } from '@mdi/js'
import {
  useEffect,
  useRef,
  useState,
  type HTMLAttributes,
  type KeyboardEvent,
  type PointerEvent,
  type RefObject,
} from 'react'
import { useTranslation } from 'react-i18next'
import { cn } from '@/helpers/cn'
import { HINT_BOTTOM } from '@/helpers/tooltip'
import { useEscapeClose } from '@/hooks/useEscapeClose'
import { usePointerDrag } from '@/hooks/usePointerDrag'
import { clamp } from '@shared/numeric'
import { WindowIconButton } from './WindowIconButton'
import { WindowShell, type WindowShellProps } from './WindowShell'

/** What AI Desktop Studio's `windows.ts` gives each of its windows: a size, and a floor. */
export type WindowSize = { width: number; height: number; minWidth: number; minHeight: number }

export type ModalWindowProps = WindowShellProps & {
  size: WindowSize
  onClose: () => void
  /** Offers to fill the whole page, over the interface: a window that shows a view of the work. */
  maximizable?: boolean
  /** The keys it answers while it holds the keyboard. */
  onKeys?: (event: globalThis.KeyboardEvent) => void
}

const FOCUSABLE =
  'button:not([disabled]), [href], input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])'

/** A button laid over the title bar, at one of its ends. */
const BAR_BUTTON = 'absolute top-0 flex h-(--sc-title-bar) items-center'

/** What a press on the title bar must leave alone: the controls it holds. */
const CONTROL = 'button, input, select, textarea, a, [role="button"]'

/**
 * The focus of a window or a dialog laid over the editor, as a separate window has it for free:
 * it starts inside (where a control did not already take it with `autoFocus`), Tab stays inside,
 * and it goes back to whatever opened the layer once it closes.
 *
 * Returned as the key handler for the surface rather than a listener on the page: each layer of
 * the stack only hears the Tab pressed inside it, so the one on top is the one that keeps it.
 */
function useModalFocus(
  surface: RefObject<HTMLElement | null>,
): (event: KeyboardEvent<HTMLElement>) => void {
  // Read during the first render, before any `autoFocus` inside has moved the focus.
  const opener = useRef(document.activeElement)

  useEffect(() => {
    const node = surface.current
    if (node && !node.contains(document.activeElement))
      (node.querySelector<HTMLElement>(FOCUSABLE) ?? node).focus()
    const back = opener.current
    return () => {
      if (back instanceof HTMLElement && back.isConnected) back.focus()
    }
  }, [surface])

  return event => {
    if (event.key !== 'Tab' || !surface.current) return
    const stops = [...surface.current.querySelectorAll<HTMLElement>(FOCUSABLE)]
    const first = stops[0]
    const last = stops.at(-1)
    if (!first || !last) return
    if (event.shiftKey && document.activeElement === first) {
      event.preventDefault()
      last.focus()
    } else if (!event.shiftKey && document.activeElement === last) {
      event.preventDefault()
      first.focus()
    }
  }
}

type ModalLayerProps = Omit<
  HTMLAttributes<HTMLDivElement>,
  'title' | 'role' | 'aria-modal' | 'aria-label' | 'tabIndex' | 'onKeyDown'
> & {
  /** Its name, as a reader of the page hears it. */
  title: string
  /** Escape, which is the Cancel of a layer with no system window around it. */
  onClose: () => void
  /** The keys it answers while it holds the keyboard, once Tab is kept inside. */
  onKeys?: (event: globalThis.KeyboardEvent) => void
}

/**
 * The veil and the surface of a window or a dialog laid over the editor — daisyUI's modal, under
 * the shell's tooltip host (`z-50`): the stack is drawn in one place, so the order of the page
 * decides which layer is on top. Escape closes it, the focus stays inside until it does, and a
 * press outside does nothing. The rest of the props dress the surface.
 */
export function ModalLayer({ title, onClose, onKeys, className, ...rest }: ModalLayerProps) {
  const surface = useRef<HTMLDivElement>(null)
  useEscapeClose(onClose, surface)
  const trapTab = useModalFocus(surface)

  return (
    <div
      className="modal modal-open z-40"
      // A press on the veil must not take the focus out of the layer.
      onPointerDown={event => event.target === event.currentTarget && event.preventDefault()}
    >
      <div
        {...rest}
        // It takes the focus itself (`tabIndex`): no ring drawn around the whole layer.
        className={cn('outline-none', className)}
        ref={surface}
        role="dialog"
        aria-modal="true"
        aria-label={title}
        tabIndex={-1}
        onKeyDown={event => {
          trapTab(event)
          onKeys?.(event.nativeEvent)
        }}
      />
    </div>
  )
}

/**
 * An AI Desktop Studio window — `WindowShell`, at the size `windows.ts` opens it — laid over the
 * editor: the web has no second BrowserWindow, so this is the frame one would have.
 *
 * What the frame does in place of the system's: the close button sits where the red light would,
 * in the bar's left inset; the bar drags the window; a corner resizes it, down to its floor;
 * Escape closes it. A press outside does nothing, as outside a window. The veil and the layer are
 * `ModalLayer`, shared with `Dialog`.
 */
export function ModalWindow(props: ModalWindowProps) {
  const { size, onClose, maximizable = false, onKeys, title, ...shell } = props
  const { t } = useTranslation()
  const [offset, setOffset] = useState({ x: 0, y: 0 })
  const [full, setFull] = useState(false)
  const drag = usePointerDrag<{ x: number; y: number; from: { x: number; y: number } }>()

  const grab = (event: PointerEvent<HTMLDivElement>) => {
    const target = event.target
    if (full) return
    if (!(target instanceof Element) || !target.closest('header') || target.closest(CONTROL)) return
    drag.start(event, { x: event.clientX, y: event.clientY, from: offset })
  }
  const move = (event: PointerEvent<HTMLDivElement>) => {
    const start = drag.matching(event)
    if (!start) return
    // The bar never leaves the page: a window dragged out of reach could not be dragged back.
    const x = clamp(event.clientX, 0, window.innerWidth)
    const y = clamp(event.clientY, 0, window.innerHeight)
    setOffset({ x: start.from.x + x - start.x, y: start.from.y + y - start.y })
  }

  return (
    <ModalLayer
      title={title}
      onClose={onClose}
      onKeys={onKeys}
      onPointerDown={grab}
      onPointerMove={move}
      onPointerUp={drag.end}
      onPointerCancel={drag.cancel}
      // 🛑 `[&_.react-tooltip]:hidden!`: `WindowShell` mounts a tooltip host per window, as each
      // ADS window needs one; here the page already has the shell's, over every window, and the
      // second drew the same sentence again, clipped and misplaced inside this moved frame.
      className={cn(
        'border-base-300 relative max-h-full max-w-full overflow-hidden [&_.react-tooltip]:hidden!',
        !full && 'resize rounded-(--radius-sc-lg) border shadow-2xl',
      )}
      style={
        full
          ? { width: '100%', height: '100%' }
          : {
              width: size.width,
              height: size.height,
              // `min()`: a floor wider than the page would scroll the page sideways.
              minWidth: `min(${size.minWidth}px, 100%)`,
              minHeight: `min(${size.minHeight}px, 100%)`,
              translate: `${offset.x}px ${offset.y}px`,
            }
      }
    >
      {/* The rest whole: the column and its name stay paired as `WindowShell` types them. */}
      <WindowShell title={title} {...shell} />
      {/* After the shell in the page, so Tab reaches the window's own controls first. */}
      <div className={cn(BAR_BUTTON, 'start-2.5')}>
        <WindowIconButton
          path={mdiClose}
          label={t('common.close')}
          tooltip={HINT_BOTTOM(t('windows.closeHint'))}
          onClick={onClose}
        />
      </div>
      {maximizable && (
        <div className={cn(BAR_BUTTON, 'end-2.5')}>
          <WindowIconButton
            path={full ? mdiFullscreenExit : mdiFullscreen}
            label={t(full ? 'windows.restore' : 'windows.maximize')}
            tooltip={HINT_BOTTOM(t(full ? 'windows.restoreHint' : 'windows.maximizeHint'))}
            onClick={() => setFull(!full)}
          />
        </div>
      )}
    </ModalLayer>
  )
}
