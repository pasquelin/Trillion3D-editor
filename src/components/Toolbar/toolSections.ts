import { useLayoutEffect, useMemo, useRef } from 'react'
import { showSection, useToolSections } from '@/stores/toolSections'
import type { ToolbarItem } from './tools'

/**
 * A tool column whose tools come in sections, one shown at a time — a mode with too many tools
 * for one column. The bar draws only what `useSectionTools` hands it; the section is chosen
 * elsewhere (`showSection`: the mode's own menu, its action) and remembered per mode.
 */

/** One section: the tools whose `section` is its id. */
type ToolSection = {
  id: string
  /** i18n key of its name, on the row that shows it. */
  labelKey: string
  /** i18n key of that row's tooltip: what its tools do. */
  descriptionKey: string
  icon: string
}

export type ToolSections = {
  /** Under which name the section shown is remembered: the mode the column serves. */
  remember: string
  list: readonly ToolSection[]
}

/** A tool of a sectioned column. Without a section, drawn whatever the section shown. */
export type SectionedTool = ToolbarItem & { section?: string }

/** The section shown: the one remembered, else the first — a section no longer declared included. */
export function shownSection(sections: ToolSections, remembered: string | undefined): string {
  const kept = sections.list.find(section => section.id === remembered)
  return (kept ?? sections.list[0])?.id ?? ''
}

/** The section a mode's column shows, or `undefined` for a mode without sections. */
function useShownSection(sections: ToolSections | undefined): string | undefined {
  const remembered = useToolSections(state =>
    sections === undefined ? undefined : state.shown[sections.remember],
  )
  return sections && shownSection(sections, remembered)
}

/**
 * The column's tools for the section shown.
 *
 * Arming a tool of another section — its key, a menu, an agent's action — brings that section
 * forward, so the tool in hand is always one the column shows. Only when the armed tool changes
 * within the same mode, or the column mounts: a mode coming up shows the section it was asked for,
 * or the one it remembers. Before paint, so the column never flashes the section it leaves.
 */
export function useSectionTools(
  sections: ToolSections | undefined,
  tools: readonly SectionedTool[],
  activeTool: string,
): SectionedTool[] {
  const shown = useShownSection(sections)
  const remember = sections?.remember
  const home = tools.find(tool => tool.id === activeTool)?.section
  const last = useRef<{ remember: string | undefined; activeTool: string } | null>(null)
  useLayoutEffect(() => {
    const before = last.current
    last.current = { remember, activeTool }
    // A column mounting with a tool in hand shows it too; a mode switch keeps the one asked for.
    const armed =
      before === null || (before.remember === remember && before.activeTool !== activeTool)
    if (armed && remember !== undefined && home !== undefined) showSection(remember, home)
  }, [remember, activeTool, home])
  // Drawn: the unsectioned tools and the shown section's.
  return useMemo(
    () => tools.filter(tool => tool.section === undefined || tool.section === shown),
    [tools, shown],
  )
}
