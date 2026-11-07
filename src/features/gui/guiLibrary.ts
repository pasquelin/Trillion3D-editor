import { z } from 'zod'
import type { UiDocument, UiSize } from '@shared/domain/ui'
import { newUiDocument } from '@shared/domain/uiDocument'
import { UI_RESOLUTIONS } from '@shared/domain/uiResolution'
import { isUiTemplateId, UI_TEMPLATE_IDS, uiFromTemplate } from '@shared/domain/uiTemplates'
import { familiesFrom, idsOf, mergedFamilies, type TemplateFamily } from '@/model/templateFamily'
import { HUD_ELEMENTS } from './guiLibrary/hudElements'
import { HUD_GENRES } from './guiLibrary/huds'
import { createKit } from './guiLibrary/kit'
import { MENU_TEMPLATES, SETTINGS_TEMPLATES } from './guiLibrary/menus'
import { GAME_SCREENS, PHONE_TEMPLATES, RPG_SCREENS } from './guiLibrary/screens'
import { CINEMA_TEMPLATES, DIALOGUE_TEMPLATES } from './guiLibrary/story'

/**
 * Every starting point of an interface: the six AI Desktop Studio ships (`uiTemplates`), read from
 * there, and the library around them. Code and never a file to fetch, as those six are.
 */

/** In the order they are browsed, past the six. */
const FAMILIES = {
  hudGenres: HUD_GENRES,
  hudElements: HUD_ELEMENTS,
  dialogues: DIALOGUE_TEMPLATES,
  cinema: CINEMA_TEMPLATES,
  menus: MENU_TEMPLATES,
  settings: SETTINGS_TEMPLATES,
  gameScreens: GAME_SCREENS,
  rpgScreens: RPG_SCREENS,
  phone: PHONE_TEMPLATES,
}

const BUILDS = mergedFamilies(FAMILIES)

export const GuiTemplate = z.enum([...UI_TEMPLATE_IDS, ...idsOf(BUILDS)])
export type GuiTemplate = z.infer<typeof GuiTemplate>

export const GUI_TEMPLATE_IDS: readonly GuiTemplate[] = GuiTemplate.options

/** The first family is what the « Nouveau document » window's row shows. */
export const GUI_FAMILIES: readonly TemplateFamily<GuiTemplate>[] = [
  { id: 'essentials', templates: UI_TEMPLATE_IDS },
  ...familiesFrom(FAMILIES),
]

/** The canvas of a template drawn for a phone: sizes are pixels there, nothing scales them. */
const DESIGNS: Partial<Record<GuiTemplate, UiSize | null>> = {
  virtualGamepad: UI_RESOLUTIONS.phoneLandscape,
  phoneHud: UI_RESOLUTIONS.phoneLandscape,
  phoneMenu: UI_RESOLUTIONS.phonePortrait,
}

/** The document of a template. `controls` is the word the editor's language gives that button. */
export function guiFromLibrary(id: GuiTemplate, newId: () => string, controls: string): UiDocument {
  if (isUiTemplateId(id)) return uiFromTemplate(id, newId, controls)

  const document = newUiDocument(newId)
  const ui = createKit(newId, controls)
  const children = BUILDS[id](ui)

  return {
    ...document,
    design: DESIGNS[id] ?? document.design,
    root: { ...document.root, children },
    bindings: ui.bindings(),
  }
}
