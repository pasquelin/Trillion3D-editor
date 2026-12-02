import type { TreeFoldPanel } from '@/stores/treeFolds'

/**
 * The fold slot of the empty centre's library: its title row's « fold all » folds the families and
 * the documents opened last alike. Apart from `DocumentsLibrary`, which is loaded on demand: the
 * centre names it without pulling the library's tiles into startup.
 */
export const START_FOLD_SLOT: TreeFoldPanel = 'libraryStart'
