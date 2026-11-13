import {
  mdiCheckboxMarkedOutline,
  mdiContentCopy,
  mdiFolderPlusOutline,
  mdiFormatText,
  mdiFormTextbox,
  mdiGestureTapButton,
  mdiGrid,
  mdiImageOutline,
  mdiLockOutline,
  mdiMonitorScreenshot,
  mdiRectangleOutline,
  mdiTimerSandEmpty,
  mdiTrashCanOutline,
  mdiTuneVariant,
  mdiUnfoldMoreHorizontal,
  mdiViewAgendaOutline,
  mdiViewSequentialOutline,
} from '@mdi/js'
import { UiChildType, UiLengthUnit, type UiElementType, type UiSizing } from '@shared/domain/ui'
import { UI_RESOLUTION_IDS } from '@shared/domain/uiResolution'
import type { ToolbarItem, ToolMode } from '@/components/Toolbar/tools'

/**
 * What the interface editor's bar offers. Actions rather than modes: the one armed tool an
 * editor needs is a pointer, and what a drag DOES with it arrives with the direct-manipulation
 * lot — a bar offering a gesture nothing answers would promise what it cannot do.
 */
export const GUI_ADD_TOOL = 'gui.add'

export const GUI_RESOLUTION_TOOL = 'gui.resolution'

/**
 * The buttons that ACT when pressed — everything but the two whose whole action is their flyout.
 * Published so the space's dispatch is a `Record` over it: a button added to the bar and left
 * unwired does not compile.
 */
export type GuiActionId = 'gui.duplicate' | 'gui.group' | 'gui.delete' | 'gui.lock'

/** A `Record` over the closed list, so a fourteenth type does not compile until it has a glyph. */
const TYPE_ICONS: Record<UiElementType, string> = {
  screen: mdiMonitorScreenshot,
  panel: mdiRectangleOutline,
  stack: mdiViewAgendaOutline,
  grid: mdiGrid,
  scroll: mdiViewSequentialOutline,
  spacer: mdiUnfoldMoreHorizontal,
  text: mdiFormatText,
  image: mdiImageOutline,
  button: mdiGestureTapButton,
  progress: mdiTimerSandEmpty,
  slider: mdiTuneVariant,
  input: mdiFormTextbox,
  checkbox: mdiCheckboxMarkedOutline,
}

export const uiTypeIcon = (type: UiElementType): string => TYPE_ICONS[type]

const ADD_MODES: readonly ToolMode[] = UiChildType.options.map(type => ({
  id: type,
  labelKey: `guiTools.types.${type}`,
  descriptionKey: `guiTools.typeHints.${type}`,
  icon: TYPE_ICONS[type],
}))

const RESOLUTION_MODES: readonly ToolMode[] = UI_RESOLUTION_IDS.map(id => ({
  id,
  labelKey: `guiTools.resolutions.${id}`,
  descriptionKey: `guiTools.resolutionHints.${id}`,
  icon: mdiMonitorScreenshot,
}))

export const GUI_TOOLS: readonly ToolbarItem[] = [
  {
    id: GUI_ADD_TOOL,
    labelKey: 'guiTools.add',
    descriptionKey: 'guiTools.addHint',
    icon: mdiRectangleOutline,
    acts: true,
    modes: ADD_MODES,
  },
  {
    id: 'gui.duplicate',
    labelKey: 'guiTools.duplicate',
    descriptionKey: 'guiTools.duplicateHint',
    icon: mdiContentCopy,
    acts: true,
  },
  {
    id: 'gui.group',
    labelKey: 'guiTools.group',
    descriptionKey: 'guiTools.groupHint',
    icon: mdiFolderPlusOutline,
    acts: true,
  },
  {
    id: 'gui.delete',
    labelKey: 'guiTools.delete',
    descriptionKey: 'guiTools.deleteHint',
    icon: mdiTrashCanOutline,
    acts: true,
  },
  {
    id: 'gui.lock',
    labelKey: 'guiTools.lock',
    descriptionKey: 'guiTools.lockHint',
    icon: mdiLockOutline,
    acts: true,
    separatorBefore: true,
  },
  {
    id: GUI_RESOLUTION_TOOL,
    labelKey: 'guiTools.resolution',
    descriptionKey: 'guiTools.resolutionHint',
    icon: mdiMonitorScreenshot,
    acts: true,
    modes: RESOLUTION_MODES,
    separatorBefore: true,
  },
]

/** A sizing as its row picks it, the mode and the unit in one list: a fixed length by its unit. */
export type SizingChoice = Exclude<UiSizing['mode'], 'fixed'> | UiLengthUnit

export const SIZINGS: readonly SizingChoice[] = ['auto', 'stretch', ...UiLengthUnit.options]
