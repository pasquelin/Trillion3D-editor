import { runAction, type ActionResult, type ActionSource } from '@/core/actions/registry'
import { freeRowName, fittingValues } from '@/model/dataTableEdits'
import { dataTableDocuments } from './dataTableDocuments'
import { chosenRowOf, useRowClipboard } from './dataTableEditor'

/**
 * What the bar, the row's menu and the Edit verbs do to a table's rows, each the action an agent
 * calls, on the row picked as it stands when asked (none when nothing is picked).
 */
export function rowCommands(path: string, source: ActionSource = 'ui') {
  const table = () => dataTableDocuments.entryOf(path)?.value ?? null
  const picked = () => {
    const held = table()
    // Only a row somebody picked: with none, the first row is no row to remove or move.
    return held && chosenRowOf(path, held)
  }
  const run = (name: string, input: object): Promise<ActionResult> =>
    runAction(`dataTable.${name}`, { path, ...input }, source)
  const withPicked = (name: string, input: (key: string, at: number) => object) => {
    const held = table()
    const row = picked()
    if (held && row) void run(name, input(row.name, held.rows.indexOf(row)))
  }
  return {
    add: () => void run('addRow', {}),
    duplicate: () => withPicked('addRow', key => ({ copyOf: key })),
    remove: () => withPicked('removeRow', key => ({ key })),
    moveUp: () => withPicked('moveRow', (key, at) => ({ key, index: Math.max(at - 1, 0) })),
    moveDown: () => {
      const last = (table()?.rows.length ?? 1) - 1
      withPicked('moveRow', (key, at) => ({ key, index: Math.min(at + 1, last) }))
    },
    copy: () => {
      const row = picked()
      if (row) useRowClipboard.setState({ row })
    },
    paste: () => {
      const held = table()
      const { row } = useRowClipboard.getState()
      if (held && row)
        void run('addRow', {
          name: freeRowName(held, row.name),
          values: fittingValues(held, row.values),
        })
    },
  }
}
