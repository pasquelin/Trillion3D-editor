import { afterEach, beforeAll } from 'vitest'
import { i18n } from '@/i18n/i18n'
import { cleanup } from './library-fixtures'
import './matchers-fixtures'

/**
 * AI Desktop Studio's `testSetup.ts`, the part its ported suites rely on — imported by each of
 * them rather than set for the whole run, so the editor's own suites keep the environment they
 * were written for. A suite importing this also declares `@vitest-environment jsdom`.
 */

/**
 * The desktop every ported case is written for, from ADS's `testSetupStores.ts`: jsdom builds its
 * user agent from the machine, so the modifier a ⌘ chord is signed with would follow the runner.
 */
const MAC_USER_AGENT = 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36'

Object.defineProperty(globalThis.navigator, 'userAgent', { value: MAC_USER_AGENT })

/** jsdom renders `<dialog>` but implements none of its modal API. */
function polyfillDialog(): void {
  const dialog = HTMLDialogElement.prototype
  if (typeof dialog.showModal !== 'function') {
    dialog.showModal = function showModal(this: HTMLDialogElement): void {
      this.open = true
    }
  }
  if (typeof dialog.close !== 'function') {
    dialog.close = function close(this: HTMLDialogElement): void {
      this.open = false
      this.dispatchEvent(new Event('close'))
    }
  }
}

/** jsdom implements no canvas context, and logs a « Not implemented » line on every call. */
function polyfillCanvas(): void {
  // `as`: the real method is overloaded per context id, and none of them accepts "always null".
  HTMLCanvasElement.prototype.getContext = (() =>
    null) as unknown as HTMLCanvasElement['getContext']
}

/** jsdom implements neither pointer capture nor `DragEvent`. */
function polyfillPointerAndDrag(): void {
  const element = HTMLElement.prototype
  if (typeof element.setPointerCapture !== 'function') {
    element.setPointerCapture = () => undefined
    element.releasePointerCapture = () => undefined
    element.hasPointerCapture = () => false
  }

  if ('DragEvent' in globalThis) return

  class DragEventPolyfill extends MouseEvent {
    readonly dataTransfer: DataTransfer | null

    constructor(type: string, init: MouseEventInit & { dataTransfer?: DataTransfer } = {}) {
      super(type, init)
      this.dataTransfer = init.dataTransfer ?? null
    }
  }

  // `as`: the real constructor is wider than the two members any of our handlers reads.
  globalThis.DragEvent = DragEventPolyfill as unknown as typeof globalThis.DragEvent
}

const VIEWPORT_WIDTH = 640
const VIEWPORT_HEIGHT = 800

/**
 * A fake `IntersectionObserver`, and the handle to make it report — ADS's, with `only`: the boxes
 * the screen reaches, every one watched without it. `eager` is the default because jsdom runs no
 * layout: with nothing off screen, everything observed is on it.
 */
export function installIntersectionObserver({ eager = true }: { eager?: boolean } = {}): {
  reveal: (only?: (target: Element) => boolean) => void
} {
  const watching: { observer: IntersectionObserver; watched: Element[] }[] = []

  function reported(observer: IntersectionObserver, watched: readonly Element[]): void {
    // `as`: an entry has eight fields, and a caller only ever reads `isIntersecting`.
    const entries = watched.map(
      target => ({ target, isIntersecting: true }) as IntersectionObserverEntry,
    )
    if (entries.length > 0) seen.get(observer)?.(entries, observer)
  }

  const seen = new Map<IntersectionObserver, IntersectionObserverCallback>()

  class Fake implements IntersectionObserver {
    private readonly watched: Element[] = []

    constructor(callback: IntersectionObserverCallback) {
      seen.set(this, callback)
      watching.push({ observer: this, watched: this.watched })
    }

    observe(target: Element): void {
      this.watched.push(target)
      if (eager) reported(this, [target])
    }

    unobserve(): void {}
    disconnect(): void {}
    takeRecords(): IntersectionObserverEntry[] {
      return []
    }

    readonly root = null
    readonly rootMargin = ''
    readonly scrollMargin = ''
    readonly thresholds: readonly number[] = []
  }

  globalThis.IntersectionObserver = Fake

  return {
    reveal: only => {
      for (const { observer, watched } of [...watching])
        reported(observer, only ? watched.filter(only) : watched)
    },
  }
}

/**
 * jsdom runs no layout: every element measures zero, and a virtualized collection asked to fill
 * zero pixels renders no row at all. Stubbed here, as in ADS, rather than in the components.
 */
function polyfillLayout(): void {
  if (!('ResizeObserver' in globalThis)) {
    globalThis.ResizeObserver = class {
      constructor(private readonly callback: ResizeObserverCallback) {}

      // The real one reports the current size on `observe`.
      observe(target: Element): void {
        const box = { width: VIEWPORT_WIDTH, height: VIEWPORT_HEIGHT }
        // `as`: an entry has twelve fields, and a component may only read `contentRect`.
        this.callback([{ target, contentRect: box } as ResizeObserverEntry], this)
      }

      unobserve(): void {}
      disconnect(): void {}
    }
  }

  if (!('IntersectionObserver' in globalThis)) installIntersectionObserver()

  const sizes: [string, number][] = [
    ['clientWidth', VIEWPORT_WIDTH],
    ['offsetWidth', VIEWPORT_WIDTH],
    ['clientHeight', VIEWPORT_HEIGHT],
    ['offsetHeight', VIEWPORT_HEIGHT],
  ]

  for (const [property, value] of sizes) {
    Object.defineProperty(HTMLElement.prototype, property, { configurable: true, value })
  }
}

polyfillCanvas()
polyfillPointerAndDrag()

// French, because the expected values of the ported suites come from the French bundle.
beforeAll(async () => {
  polyfillDialog()
  polyfillLayout()
  await i18n.changeLanguage('fr')
})

afterEach(cleanup)
