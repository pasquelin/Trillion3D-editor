/**
 * What the model compiler reports and writes, read the same way whichever runs it: the native one
 * the bridge launches (`bridge/compile.ts`) or its WebAssembly build in the page
 * (`features/compile/pageCompile.ts`). Its events are docs/compiler/events.md of the engine.
 */

type Fields = Record<string, unknown>

/** The compiler's event as one log line, its catalogue cause and action included. */
export function describeEvent(event: Fields): string {
  const head = [event.id, event.code].filter(part => typeof part === 'string').join(' ')
  const message = typeof event.message === 'string' ? event.message : JSON.stringify(event)
  const hints = [event.cause, event.action].filter(part => typeof part === 'string')
  return [head ? `${head}: ${message}` : message, ...hints].join(' — ')
}

/** The lock and the derived build cache serve the compiler only, never the browser. */
export const compilerOnly = (path: string): boolean => {
  const parts = path.split('/')
  return parts.at(-1) === '.lock' || parts.includes('derived')
}

/** How often a step's progress reaches the page: a compile reports thousands of primitives. */
const PROGRESS_EVERY_MS = 120

export type ProgressReport = {
  phase: string
  ratio: number
  completed: number | null
  total: number | null
}

type EventSink = {
  progress(report: ProgressReport): void
  log(level: 'info' | 'warning' | 'error', text: string): void
}

/**
 * Follows a run's events into `sink`: its progress, a step's at most every `PROGRESS_EVERY_MS`,
 * each warning code once, the stalls and the errors; `end()` tells the warnings seen more than once
 * and returns the largest `peakRssBytes` seen, the compiler's memory.
 */
export function followEvents(sink: EventSink, now: () => number = Date.now) {
  let lastSent = 0
  let lastPhase = ''
  let peak: number | null = null
  const warned = new Map<string, number>()
  const number = (value: unknown) => (typeof value === 'number' ? value : null)

  function onEvent(event: Fields) {
    const kind = event.event
    const rss = number(event.peakRssBytes)
    if (rss !== null) peak = Math.max(peak ?? 0, rss)
    if (kind === 'accepted' || kind === 'progress') {
      for (const warning of Array.isArray(event.warnings) ? event.warnings : []) {
        if (typeof warning !== 'object' || warning === null) continue
        const fields: Fields = { ...warning }
        const code = String(fields.id ?? fields.code ?? '?')
        const seen = (warned.get(code) ?? 0) + 1
        warned.set(code, seen)
        // Each warning code once: a thousand primitives can share one.
        if (seen === 1) sink.log('warning', describeEvent(fields))
      }
      const phase = typeof event.phase === 'string' ? event.phase : String(kind)
      const at = now()
      if (phase === lastPhase && at - lastSent < PROGRESS_EVERY_MS) return
      lastPhase = phase
      lastSent = at
      sink.progress({
        phase,
        ratio: number(event.ratio) ?? 0,
        completed: number(event.completed),
        total: number(event.total),
      })
    } else if (kind === 'stall') sink.log('warning', `stall: ${JSON.stringify(event)}`)
    // A cancel is what was asked for, not a failure.
    else if (kind === 'error' || kind === 'cancelled')
      sink.log(kind === 'error' ? 'error' : 'info', describeEvent(event))
  }

  function end(): number | null {
    for (const [warning, count] of warned)
      if (count > 1) sink.log('warning', `${warning} ×${count}`)
    return peak
  }

  return { onEvent, end }
}
