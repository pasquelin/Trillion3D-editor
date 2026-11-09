import { describe, expect, it } from 'vitest'

/**
 * The picture's panels and bars lay out from the start and the end, never from a physical side: in
 * Arabic the column, its options and the colour pair mirror with the rest of the editor. What the
 * canvas draws — the rulers on its left — is cleared by a margin-left set in code, not by a class.
 */
const SOURCES: Record<string, string> = import.meta.glob('./**/*.tsx', {
  query: '?raw',
  import: 'default',
  eager: true,
})

const PHYSICAL = /\b-?(left|right|ml|mr|pl|pr|border-l|border-r|rounded-l|rounded-r)-\S/

describe('the picture editor in a right-to-left language', () => {
  it('finds its sources at all, so the rule below cannot pass on an empty list', () => {
    expect(Object.keys(SOURCES).length).toBeGreaterThan(10)
  })

  it('places nothing from a physical side', () => {
    const physical = Object.entries(SOURCES)
      .filter(([path]) => !path.includes('.test.'))
      .flatMap(([path, source]) =>
        source
          .split('\n')
          .filter(line => /className|cn\(|'[^']*'/.test(line) && PHYSICAL.test(line))
          .map(line => `${path}: ${line.trim()}`),
      )

    expect(physical).toEqual([])
  })
})
