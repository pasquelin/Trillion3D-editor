import { mdiLockOpenVariantOutline, mdiLockOutline } from '@mdi/js'
import { MenuRow } from '@/components/MenuRow'
import { HINT_RIGHT } from '@/helpers/tooltip'
import type { WorldNode } from './worldNodes'
import { patchNode } from './worldLayers'

type WorldRowLabels = {
  rename: string
  locks: string
  locksHint: string
  lockSculpt: string
  lockSculptHint: string
  lockPlacement: string
  lockPlacementHint: string
  lockEdit: string
  lockEditHint: string
}

export type WorldRowProps = {
  node: WorldNode
  labels: WorldRowLabels
  renaming: boolean
  onRename: () => void
  onRenamed: () => void
}

export function WorldRowLocks({ node, labels }: { node: WorldNode; labels: WorldRowLabels }) {
  const { scatter, terrain, edit } = node
  if (edit && terrain) {
    return (
      <MenuRow
        label={labels.lockEdit}
        icon={edit.locked ? mdiLockOutline : mdiLockOpenVariantOutline}
        checked={edit.locked}
        tick="on-off"
        tip={HINT_RIGHT(labels.lockEditHint)}
        onSelect={() => patchNode(node, { locked: !edit.locked })}
      />
    )
  }
  if (scatter) {
    return (
      <MenuRow
        label={labels.lockEdit}
        icon={scatter.locked ? mdiLockOutline : mdiLockOpenVariantOutline}
        checked={scatter.locked}
        tick="on-off"
        tip={HINT_RIGHT(labels.lockEditHint)}
        onSelect={() => patchNode(node, { locked: !scatter.locked })}
      />
    )
  }
  if (!terrain) return null
  return (
    <>
      <MenuRow
        label={labels.lockSculpt}
        icon={terrain.locked.sculpt ? mdiLockOutline : mdiLockOpenVariantOutline}
        checked={terrain.locked.sculpt}
        tick="on-off"
        tip={HINT_RIGHT(labels.lockSculptHint)}
        onSelect={() => patchNode(node, { locked: { sculpt: !terrain.locked.sculpt } })}
      />
      <MenuRow
        label={labels.lockPlacement}
        icon={terrain.locked.placement ? mdiLockOutline : mdiLockOpenVariantOutline}
        checked={terrain.locked.placement}
        tick="on-off"
        tip={HINT_RIGHT(labels.lockPlacementHint)}
        onSelect={() => patchNode(node, { locked: { placement: !terrain.locked.placement } })}
      />
    </>
  )
}
