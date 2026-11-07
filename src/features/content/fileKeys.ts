import type { KeyboardEvent } from 'react'
import { commandFor } from '@shared/domain/command'
import { signatureOf } from '@shared/domain/shortcut'
import { IS_MAC } from '@/helpers/platform'
import { isTyping } from '@/helpers/typing'
import { currentOverrides } from '@/stores/bindings'
import { deleteEntries, duplicateEntries, openEntries, viewContent } from './contentCommands'
import { selectEntries, startRename, useContentStore } from './contentStore'
import { isMovable, type ListedEntry } from './fileOps'

/**
 * The files' keyboard, on top of what `Collection` and `Tree` answer themselves (arrows move the
 * focus, Space picks, Enter opens): the keys every file browser has, read from the keymap.
 */
function answer(event: KeyboardEvent<HTMLElement>, entries: readonly ListedEntry[]): boolean {
  const { selection, collection } = useContentStore.getState()
  const picked = entries.filter(entry => selection.includes(entry.path))
  const anchor = entries.find(entry => entry.path === selection.at(-1))
  const movable = picked.length > 0 && picked.every(entry => isMovable(entry.path))
  const command = commandFor(signatureOf(event.nativeEvent, IS_MAC), 'explorer', currentOverrides())
  if (command === 'explorer.open' && picked.length) void openEntries(picked)
  else if (command === 'explorer.rename' && anchor && isMovable(anchor.path))
    startRename(anchor.path)
  else if (command === 'explorer.delete' && movable)
    void deleteEntries(picked.map(entry => entry.path))
  else if (command === 'explorer.selectAll') selectEntries(entries.map(entry => entry.path))
  else if (command === 'explorer.duplicate' && movable)
    void duplicateEntries(picked.map(entry => entry.path))
  else if (event.key === 'Escape' && selection.length) selectEntries([])
  else if (event.key === 'Escape' && collection.search) viewContent({ search: '' })
  else return false
  return true
}

export function onFileKey(event: KeyboardEvent<HTMLElement>, entries: readonly ListedEntry[]) {
  if (isTyping(event.target)) return
  // Before the lists' own answer: they move the focus on ArrowUp, which Alt turns into « up ».
  if (event.key === 'ArrowUp' && event.altKey) viewContent({ step: 'up' })
  // Taken already: Enter opened the focused entry, an arrow moved the focus.
  else if (event.defaultPrevented || !answer(event, entries)) return
  event.preventDefault()
  event.stopPropagation()
}
