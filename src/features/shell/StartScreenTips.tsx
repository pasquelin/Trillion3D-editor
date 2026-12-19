import { useCallback, useEffect, useRef, useState, type KeyboardEvent } from 'react'
import { useTranslation } from 'react-i18next'
import { ToolButton } from '@/components/ToolButton'
import { cn } from '@/helpers/cn'
import { TIP_TOP } from '@/helpers/tooltip'
import { START_LOOK } from './startPage'
import { TIP_MS, TIP_PICTURE, tipOrder, tipPicture } from './startTips'

/** The tip the page served shows before the editor draws (`renderStartPage`): its first. */
export const servedTip = (page: ParentNode): string | null =>
  page.querySelector('[data-tips] > [data-tip]')?.getAttribute('data-tip') ?? null

/**
 * Read as this module loads, before the editor replaces the page: its screen begins with the same
 * tip.
 */
const firstTipShown = typeof document === 'undefined' ? null : servedTip(document)

/** A reader who asked for less motion sees the next tip at once, never sliding in. */
const lessMotion = (): boolean =>
  typeof window.matchMedia === 'function' &&
  window.matchMedia('(prefers-reduced-motion: reduce)').matches

/**
 * Past this many tips, the row jumps rather than slides: a long slide sweeps by a blur of
 * pictures, as from the last tip back to the first.
 */
const FARTHEST_SLIDE = 2

/**
 * The tips of the start screen, as a game's loading screen gives them: a picture of the editor and
 * two sentences, the next one every few seconds (`TIP_MS`) in a random order, sliding in from the
 * side. The pointer on the card or the focus in it holds the tip; a dot goes to any tip, and a
 * swipe or the arrow keys from tip to tip.
 *
 * Every tip stands in the page, in a row that scrolls: what is out of view is one swipe away,
 * not hidden text, and the row is the one the page served before the editor drew.
 *
 * `faded`: the card fades out in its place, out of reach and turning no more, while the known
 * projects take it (`EditorAbout`); it keeps its size, so nothing round it moves.
 */
export function StartScreenTips({ faded = false }: { faded?: boolean }) {
  const { t } = useTranslation()
  const [order] = useState(() => tipOrder(firstTipShown))
  const [shown, setShown] = useState(0)
  const [hovered, setHovered] = useState(false)
  const [focused, setFocused] = useState(false)
  const row = useRef<HTMLDivElement>(null)
  const dots = useRef<HTMLDivElement>(null)
  // The tip the row slides to: the tips it passes on the way are not shown.
  const steering = useRef<number | null>(null)

  const go = useCallback((to: number, from: number) => {
    setShown(to)
    steering.current = to
    const slides = row.current
    const first = slides?.firstElementChild
    const slide = slides?.children[to]
    if (!(first instanceof HTMLElement) || !(slide instanceof HTMLElement)) return
    // The distance between the two slides, whichever way the page reads: negative right to left.
    slides?.scrollTo?.({
      left: slide.offsetLeft - first.offsetLeft,
      behavior: lessMotion() || Math.abs(to - from) > FARTHEST_SLIDE ? 'instant' : 'smooth',
    })
  }, [])

  useEffect(() => {
    if (hovered || focused || faded) return
    const next = setTimeout(() => go((shown + 1) % order.length, shown), TIP_MS)
    return () => clearTimeout(next)
  }, [shown, hovered, focused, faded, go, order.length])

  // A swipe ends on a tip: it is the one shown from then on. A tip passed on the way says nothing,
  // until the row stops, wherever a swipe across a slide stopped it.
  const settle = (stopped: boolean) => {
    const slides = row.current
    if (!slides?.clientWidth) return
    if (stopped) steering.current = null
    const at = Math.abs(slides.scrollLeft) / slides.clientWidth
    const tip = Math.round(at)
    if (Math.abs(at - tip) > 0.02 || (steering.current !== null && steering.current !== tip)) return
    steering.current = null
    setShown(tip)
  }

  // The dots are one stop of the keyboard, the arrows moving along them as along any row.
  const onDotKey = (event: KeyboardEvent) => {
    const forward = document.documentElement.dir === 'rtl' ? 'ArrowLeft' : 'ArrowRight'
    const back = forward === 'ArrowLeft' ? 'ArrowRight' : 'ArrowLeft'
    if (event.key !== forward && event.key !== back) return
    event.preventDefault()
    const to = (shown + (event.key === forward ? 1 : order.length - 1)) % order.length
    go(to, shown)
    const dot = dots.current?.children[to]
    if (dot instanceof HTMLElement) dot.focus()
  }

  return (
    <section
      // Faded from its first frame — the page come back as a project closes, the projects known —
      // it still fades out from in sight, as the projects fade in over it.
      className={cn(
        START_LOOK.card,
        START_LOOK.fade,
        faded && 'opacity-0 motion-safe:starting:opacity-100',
      )}
      inert={faded}
      onPointerEnter={() => setHovered(true)}
      onPointerLeave={() => setHovered(false)}
      onFocus={() => setFocused(true)}
      onBlur={event => {
        if (!event.currentTarget.contains(event.relatedTarget)) setFocused(false)
      }}
    >
      <div
        ref={row}
        className={START_LOOK.slides}
        onScroll={() => settle(false)}
        onScrollEnd={() => settle(true)}
        data-tips
      >
        {order.map((tip, index) => {
          const title = t(`editorStart.tips.${tip}.title`)
          return (
            <article key={tip} className={START_LOOK.slide} data-tip={tip} inert={index !== shown}>
              <img
                className={START_LOOK.picture}
                src={tipPicture(tip)}
                width={TIP_PICTURE.width}
                height={TIP_PICTURE.height}
                alt={title}
                loading={index === 0 ? 'eager' : 'lazy'}
                decoding="async"
                draggable={false}
              />
              <div className={START_LOOK.words}>
                <h2 className={START_LOOK.tipHeading}>{title}</h2>
                <p className={START_LOOK.tipBody}>{t(`editorStart.tips.${tip}.body`)}</p>
              </div>
            </article>
          )
        })}
      </div>
      <div ref={dots} className={START_LOOK.dots} data-tip-dots>
        {order.map((tip, index) => (
          <ToolButton
            key={tip}
            variant="row"
            acts
            className={START_LOOK.dot}
            label={t(`editorStart.tips.${tip}.title`)}
            tooltip={TIP_TOP}
            tabIndex={index === shown ? 0 : -1}
            aria-current={index === shown || undefined}
            onClick={() => go(index, shown)}
            onKeyDown={onDotKey}
          >
            <span
              className={cn(
                START_LOOK.dotMark,
                index === shown ? START_LOOK.dotMarkShown : START_LOOK.dotMarkIdle,
              )}
            />
          </ToolButton>
        ))}
      </div>
    </section>
  )
}
