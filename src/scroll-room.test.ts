import { describe, expect, it } from 'vitest'

/**
 * On macOS a scrollbar is drawn OVER the content: a scroller that keeps no room on its end lands
 * the bar on the end of its rows, shortcuts and values first. Every class list that scrolls says
 * where that room comes from: `PANEL_SCROLL`, a padding of at least 8 px, or `SCROLL_ROOM`.
 */
const SCROLLS = /overflow(-y)?-(auto|scroll)/
const KEEPS_ROOM = /\b(pe|pr|px|p)-([2-9]|1\d)\b|SCROLL_ROOM/

/** Each with its reason. A file leaves this list when it keeps its room. */
const NOT_YET: Record<string, string> = {
  'components/WindowNav/WindowNav.tsx': 'copied as is from the studio: a short list of sections',
}

const SOURCES: Record<string, string> = import.meta.glob('./**/*.tsx', {
  query: '?raw',
  import: 'default',
  eager: true,
})

/** The lines of code that scroll: a comment that names the class scrolls nothing. */
function scrollers(source: string): string[] {
  return source.split('\n').filter(line => SCROLLS.test(line) && !/^\s*(\*|\/\/|\/\*)/.test(line))
}

describe('every scroller keeps room for its scrollbar', () => {
  const files = Object.entries(SOURCES).filter(([path]) => !path.includes('.test.'))

  it.each(files)('%s', (path, source) => {
    if (path.slice(2) in NOT_YET) return
    expect(scrollers(source).filter(line => !KEEPS_ROOM.test(line))).toEqual([])
  })

  it('still needs each exception it lists', () => {
    for (const path of Object.keys(NOT_YET)) {
      const source = SOURCES[`./${path}`]
      expect(source, path).toBeDefined()
      expect(
        scrollers(source ?? '').some(line => !KEEPS_ROOM.test(line)),
        path,
      ).toBe(true)
    }
  })
})
