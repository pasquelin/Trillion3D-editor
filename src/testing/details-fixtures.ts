import { i18n } from '@/i18n/i18n'
import { act, fireEvent, scElement, screen } from './library-fixtures'

/** The Details panel as a suite reads it: its sections and fields by their handles (`data-sc`). */

/** A turn of the event loop, inside `act`: what a read or a write started lands. */
export const settle = () => act(() => new Promise(resolve => setTimeout(resolve, 0)))

/** The title of the section `handle` names; null while it is not drawn. */
export const section = (handle: string) => scElement(`section:${handle}`)

/** The field `handle` names; null while it is not drawn. */
export const field = (handle: string) => scElement(`field:${handle}`)

/** Opens, or folds, the section `handle` names, by its title. */
export function unfold(handle: string): void {
  const head = section(handle)
  if (!head) throw new Error(`${handle} is drawn`)
  fireEvent.click(head)
}

/** What a section's title row says beside its title: how many values it sets. */
export function asideOf(handle: string): string | undefined {
  const title = section(handle)
  if (!title) throw new Error(`${handle} is drawn`)
  return title.closest('div')?.textContent?.replace(title.textContent ?? '', '')
}

/**
 * The section's own button that takes every value of it back to the engine's — a ragdoll's family,
 * a group of its tuning or of its parts —: the one of the panel a screen reader names by its title,
 * drawn while the section is open (`PropertySectionHead`).
 */
export function resetOf(handle: string): HTMLElement {
  const title = section(handle)?.textContent
  if (!title) throw new Error(`${handle} is drawn`)
  return screen.getByRole('button', { name: i18n.t('ragdoll.actor.resetFamily', { name: title }) })
}
