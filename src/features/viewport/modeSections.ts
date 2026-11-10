import type { ToolSections } from '@/components/Toolbar/toolSections'
import type { EditorMode } from '@/stores/editor'
import { LANDSCAPE_SECTIONS } from './landscapeTools'

/**
 * The modes whose tool column comes in sections, and those sections: what the mode menu lists
 * under the mode's heading and `editor.setMode { section }` takes. The section shown is remembered
 * under the mode's name (`sectionShown`). A mode left out keeps one plain column.
 */
export const MODE_SECTIONS: Partial<Record<EditorMode, ToolSections>> = {
  landscape: LANDSCAPE_SECTIONS,
}
