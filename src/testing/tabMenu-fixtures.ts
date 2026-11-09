import type { TFunction } from 'i18next'
import { documentTabMenuRows } from '@/features/shell/Document/documentTabMenu'

// `as`: the rows only hand their keys on, and a key is enough to read which is which.
const t = ((key: string) => key) as unknown as TFunction

/** What a tab's menu offers. */
export const tabMenuRows = (tabId: string) =>
  documentTabMenuRows({ documentId: tabId, t, onRename: () => {} })

/** The row `key` of a tab's menu, as a press on it; throws when the menu has none. */
export function tabMenuPress(tabId: string, key: string): () => void {
  const row = tabMenuRows(tabId).find(one => 'key' in one && one.key === key)
  if (!row || !('onSelect' in row) || !row.onSelect) throw new Error(`no ${key} row`)
  const select = row.onSelect
  return () => select(() => {})
}
