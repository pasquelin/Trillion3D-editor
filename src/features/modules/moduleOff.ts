import type { TFunction } from 'i18next'
import { projectModules } from '@/engine/openProjectModules'
import { moduleOn, moduleSaid, type ModuleTag } from '@/engine/projectModules'
import { askConfirm, showModules } from '@/features/shell/dialogStore'
import { i18n } from '@/i18n/i18n'

/**
 * What the editor answers when something of a module the project switched off is asked for by name
 * — an agent's action, a file opened, a settings page —: the module is off, and where it is
 * switched back on. A person is lost nowhere: the same words, and the Modules window a click away.
 */

const nameKey = (name: string): string => `modules.names.${name}`

/**
 * A module's name in the reader's words, else the engine's own: a module the engine adds tomorrow
 * is named with no word of the editor's.
 */
export const moduleNameOf = (t: TFunction, name: string): string =>
  t(nameKey(name), { defaultValue: name })

/** `moduleNameOf` in the editor's language now, outside a component. */
const nameNow = (name: string): string => i18n.t(nameKey(name), { defaultValue: name })

/** An action's refusal: the agent's sentence, and the person's, in their language. */
export type ModuleRefusal = { error: string; toPerson: readonly string[] }

/** That module `name` is switched off, and where it is switched back on, as an agent is told. */
export const moduleOffSaid = (name: string): string =>
  `The ${name} module is switched off for this project: Edit › Modules… switches it back on (modules.set { "name": "${name}", "enabled": true }), and what the project holds of it comes back whole`

/**
 * Why something of module `tag` is refused now, naming the module that brings it back
 * (`moduleSaid`); null while the project leaves it on.
 */
export function moduleOffRefusal(tag: ModuleTag | undefined): ModuleRefusal | null {
  if (tag === undefined || moduleOn(projectModules(), tag)) return null
  const name = moduleSaid(tag)
  return {
    error: moduleOffSaid(name),
    toPerson: [i18n.t('modules.off.refusal', { name: nameNow(name) })],
  }
}

/**
 * Tells a person that what they asked for is of module `name`, switched off, and opens the Modules
 * window where they agree to go there: settled once answered, the window left open behind it.
 */
export async function offerModules(name: string): Promise<void> {
  const module = nameNow(name)
  const go = await askConfirm(
    i18n.t('modules.off.title', { name: module }),
    i18n.t('modules.off.message', { name: module }),
    i18n.t('modules.off.open'),
  )
  if (go) void showModules()
}
