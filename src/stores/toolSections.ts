import { create } from 'zustand'
import { persist } from 'zustand/middleware'
import { z } from 'zod'
import { isPlainRecord } from '@shared/guards'

/** The section each sectioned column shows, by the mode it serves. */
const Shown = z.record(z.string(), z.string())

type ToolSectionsState = { shown: Readonly<Record<string, string>> }

/**
 * Which section each sectioned tool column shows (`ToolSections`), one entry per mode it serves:
 * kept across reloads, as the content browser's view is. A section a build no longer declares
 * falls back to the column's first (`shownSection`).
 */
export const useToolSections = create<ToolSectionsState>()(
  persist((): ToolSectionsState => ({ shown: {} }), {
    name: 't3d-editor:tool-sections',
    // What the page's storage holds is read, never trusted: anything else is nothing remembered.
    merge: (kept, current) => ({
      ...current,
      shown: Shown.catch({}).parse(isPlainRecord(kept) ? kept.shown : undefined),
    }),
  }),
)

export function showSection(mode: string, section: string): void {
  useToolSections.setState(held =>
    held.shown[mode] === section ? held : { shown: { ...held.shown, [mode]: section } },
  )
}
