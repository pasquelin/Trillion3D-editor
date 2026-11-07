import { describe, expect, it } from 'vitest'

/**
 * One bar, drawn one way — ported from AI Desktop Studio's `one-toolbar.test.ts`.
 *
 * The studio's snap bar was once written by hand as a `<div>` beside the tool column: a different
 * radius, a different padding and no shadow. The editor's own viewport bars were the same mistake
 * (`bg-panel/90 backdrop-blur`, no border). `Toolbar` carries `orientation="horizontal"`, and
 * `extras` is exactly where a control that is not a `ToolbarItem` goes.
 */
const SOURCES: Record<string, string> = import.meta.glob('../../**/*.{ts,tsx}', {
  query: '?raw',
  import: 'default',
  eager: true,
})

const WRITTEN_SOURCES = Object.entries(SOURCES).filter(
  ([path]) => !/\.(test|bench)\.tsx?$/.test(path),
)

/** Any string LITERAL holding both — reached through `cn(…)` as much as through `className`. */
const BAR_SURFACE = /(['"])[^'"\n]*\bbg-surface\b[^'"\n]*\bborder\b[^'"\n]*\1/

/** Where a bordered surface is legitimately spelled: the bar itself and the shared styles. */
const DECLARE_SURFACES: readonly string[] = ['./Toolbar.tsx', '../styles.ts']

describe('the furniture of a toolbar', () => {
  it('finds the sources at all, so the rule below cannot pass on an empty list', () => {
    expect(WRITTEN_SOURCES.length).toBeGreaterThan(100)
  })

  /**
   * Two blind spots, as in the studio: it reads ONE shape — a bordered surface in a string
   * literal — and only in files that already name `Toolbar`. A reminder, not a proof.
   */
  it('is declared by the toolbar itself, never spelled again beside it', () => {
    const spelling = WRITTEN_SOURCES.filter(
      ([path, source]) =>
        !DECLARE_SURFACES.includes(path) &&
        BAR_SURFACE.test(source) &&
        /role="toolbar"|\bToolbar\b/.test(source),
    ).map(([path]) => path)

    expect(spelling).toEqual([])
  })
})
