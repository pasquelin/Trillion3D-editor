import { memo } from 'react'
import { InlineRename } from '@/components/InlineRename'
import { ROW_WRAPPER } from '@/components/styles'
import type { WorldNode } from './worldNodes'
import { type WorldRowProps } from './WorldRowLocks'
import { WorldRowTitle } from './WorldRowTitle'
import { patchNode } from './worldLayers'

export const WorldRow = memo(function WorldRow(props: WorldRowProps) {
  const name = nameOf(props.node)
  return (
    <div className={ROW_WRAPPER} onDoubleClick={props.onRename}>
      {props.renaming ? (
        <InlineRename
          value={name}
          label={props.labels.rename}
          onCommit={next => renameNode(props, name, next)}
        />
      ) : (
        <WorldRowTitle name={name} {...props} />
      )}
    </div>
  )
})

function nameOf(node: WorldNode): string {
  return node.edit?.name ?? node.scatter?.name ?? node.terrain?.name ?? ''
}

function renameNode(props: WorldRowProps, name: string, next: string): void {
  props.onRenamed()
  if (next !== name) patchNode(props.node, { name: next })
}
