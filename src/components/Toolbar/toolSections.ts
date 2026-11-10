import { useMemo } from 'react'
import type { EditorMode } from '@/stores/editor'
import { useSectionShown } from '@/stores/toolSections'
import type { ToolbarItem } from './tools'

/**
 * A tool column whose tools come in sections, one shown at a time — a mode with too many tools
 * for one column. The bar draws only what `useSectionTools` hands it; the section shown is
 * remembered per mode (`stores/toolSections.ts`), chosen in the mode's menu (`useSectionMenu`) or
 * brought forward by arming one of its tools (`showToolSection`).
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

/** A mode's sections, and the tools that fill them. */
export type ToolSections = {
  list: readonly ToolSection[]
  /** The mode's tools in sections: which section arming one brings forward, what an agent reads. */
  tools: readonly SectionedTool[]
}

/** A tool of a sectioned column. Without a section, drawn whatever the section shown. */
export type SectionedTool = ToolbarItem & { section?: string }

/**
 * The column as drawn with `shown` in front: the tools of no section and the shown section's,
 * one rule between the common tools above and that section — the section is the grouping, so its
 * first tool declares no rule of its own. A mode without sections (`undefined`) keeps every tool.
 */
export function sectionTools(
  tools: readonly SectionedTool[],
  shown: string | undefined,
): readonly SectionedTool[] {
  if (shown === undefined) return tools
  const drawn = tools.filter(tool => tool.section === undefined || tool.section === shown)
  const first = drawn.findIndex(tool => tool.section !== undefined)
  return drawn.map((tool, at) => (at === first ? { ...tool, separatorBefore: true } : tool))
}

/** A mode's column, for the section it shows. */
export function useSectionTools(
  mode: EditorMode,
  tools: readonly SectionedTool[],
): readonly SectionedTool[] {
  const shown = useSectionShown(mode)
  return useMemo(() => sectionTools(tools, shown), [tools, shown])
}
