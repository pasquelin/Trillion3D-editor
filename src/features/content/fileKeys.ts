import type { KeyboardEvent } from 'react'
import type { CommandId } from '@shared/domain/command'
import { hearKey, type KeyAnswer } from '@/features/shell/shortcuts'
import { isTyping, takesKey } from '@/helpers/typing'
import { deleteEntries, duplicateEntries, openEntries, viewContent } from './contentCommands'
import { selectEntries, startRename, useContentStore } from './contentStore'
import { isMovable, type ListedEntry } from './fileOps'

/**
 * The files' keyboard, on top of what `Collection` and `Tree` answer themselves (arrows move the
 * focus, Space picks, Enter opens): the keys every file browser has, read from the keymap.
 */
function answer(command: CommandId, entries: readonly ListedEntry[]): KeyAnswer {
  const { selection } = useContentStore.getState()
  const picked = entries.filter(entry => selection.includes(entry.path))
  const paths = picked.map(entry => entry.path)
  const anchor = entries.find(entry => entry.path === selection.at(-1))
  const movable = picked.length > 0 && paths.every(isMovable)
  if (command === 'explorer.open' && picked.length) return () => void openEntries(picked)
  if (command === 'explorer.rename' && anchor && isMovable(anchor.path))
    return () => startRename(anchor.path)
  if (command === 'explorer.delete' && movable) return () => void deleteEntries(paths)
  if (command === 'explorer.selectAll') return () => selectEntries(entries.map(entry => entry.path))
  if (command === 'explorer.duplicate' && movable) return () => void duplicateEntries(paths)
  return null
}

/** Escape lets go of what is picked, then of the search. */
function escape(): boolean {
  const { selection, collection } = useContentStore.getState()
  if (selection.length) selectEntries([])
  else if (collection.search) viewContent({ search: '' })
  else return false
  return true
}

/** Whether the files' keyboard took the key. */
function heard(event: KeyboardEvent<HTMLElement>, entries: readonly ListedEntry[]): boolean {
  // Before the lists' own answer: they move the focus on ArrowUp, which Alt turns into « up » —
  // but in a field, whose caret it moves.
  if (event.key === 'ArrowUp' && event.altKey && !isTyping(event.target)) {
    viewContent({ step: 'up' })
    return true
  }
  // One the list answered is taken already: Enter opened the focused entry, an arrow moved the
  // focus. A key the focused control uses is its own — a name typed, a button's Enter.
  if (event.nativeEvent.defaultPrevented) return false
  if (hearKey(event.nativeEvent, ['explorer'], command => answer(command, entries))) return true
  return event.key === 'Escape' && !takesKey(event) && escape()
}

export function onFileKey(event: KeyboardEvent<HTMLElement>, entries: readonly ListedEntry[]) {
  if (!heard(event, entries)) return
  event.preventDefault()
  event.stopPropagation()
}
