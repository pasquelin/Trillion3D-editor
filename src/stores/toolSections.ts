import { create } from 'zustand'
import { persist } from 'zustand/middleware'
import { z } from 'zod'
import { isPlainRecord } from '@shared/guards'
import { MODE_SECTIONS } from '@/features/viewport/modeSections'
import type { EditorMode } from './editor'

/** The section each sectioned column shows, by the mode it serves. */
const Shown = z.record(z.string(), z.string())

type ToolSectionsState = { shown: Readonly<Record<string, string>> }

/**
 * Which section each sectioned tool column shows (`MODE_SECTIONS`), one entry per mode, under the
 * mode's name: kept across reloads, as the content browser's view is.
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

/**
 * The section a mode's column shows: the one remembered, else its first — a section a build no
 * longer declares included. None for a mode without sections.
 */
export const sectionShown =
  (mode: EditorMode) =>
  ({ shown }: ToolSectionsState): string | undefined => {
    const list = MODE_SECTIONS[mode]?.list
    return (list?.find(section => section.id === shown[mode]) ?? list?.[0])?.id
  }

export const useSectionShown = (mode: EditorMode): string | undefined =>
  useToolSections(sectionShown(mode))

export function showSection(mode: EditorMode, section: string): void {
  useToolSections.setState(held =>
    held.shown[mode] === section ? held : { shown: { ...held.shown, [mode]: section } },
  )
}

/**
 * Arming a tool brings its section forward, so the tool in hand is one the column shows — called
 * where the tool is armed, which reaches it whether the column is on screen or not.
 */
export function showToolSection(mode: EditorMode, tool: string): void {
  const section = MODE_SECTIONS[mode]?.tools.find(one => one.id === tool)?.section
  if (section !== undefined) showSection(mode, section)
}

/**
 * The other way round: the tool a section brought forward must put in hand when the tool held is
 * one of another section, or one of this section the column greys (`greyed`, the column's own
 * rule) — its first that arms rather than acts and that the column does not grey, else Select,
 * which puts every tool of the mode down: a drag never works with a tool the column hides or
 * greys. None when the tool held is one of this section the column lets work, or of none (Select
 * stays in hand in every section).
 */
export function toolOfSection(
  mode: EditorMode,
  section: string,
  held: string,
  greyed: (tool: string) => boolean,
): string | undefined {
  const tools = MODE_SECTIONS[mode]?.tools ?? []
  const holding = tools.find(tool => tool.id === held)?.section
  if (holding === undefined || (holding === section && !greyed(held))) return undefined
  const armable = tools.find(tool => tool.section === section && !tool.acts && !greyed(tool.id))
  return armable?.id ?? 'select'
}
