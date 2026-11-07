import { create } from 'zustand'

/**
 * Which row of the Outliner has its name open. A store rather than the tree's own state, as the
 * studio keeps it in `SceneTree`, because three doors open it from outside the row: the menu,
 * F2, and « Nouveau dossier » in the panel's title row. Session state: never in the undo history.
 */
export const useOutlinerRename = create<{ renaming: string | null }>(() => ({ renaming: null }))

/** Module-level, so a memoized row is handed the same function on every render of the tree. */
export const openRename = (id: string): void => useOutlinerRename.setState({ renaming: id })

export const closeRename = (): void => useOutlinerRename.setState({ renaming: null })
