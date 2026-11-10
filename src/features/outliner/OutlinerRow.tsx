import { memo } from 'react'
import { nameOf } from '@shared/domain/folder'
import { InlineRename } from '@/components/InlineRename'
import { Row } from '@/components/Row'
import { ROW_WRAPPER } from '@/components/styles'
import { act } from '@/core/actions/registry'
import type { Actor } from '@/model/level'
import { ActorFilesButton } from './ActorFilesButton'
import type { ActorFile } from './actorFileRows'
import { iconOf, KIND_TINTS } from './actorIcons'

export type OutlinerRowProps = {
  actor: Actor
  /** The files it is made of that a tab opens (`useActorFiles`): the same list while it holds. */
  files: readonly ActorFile[]
  /** Accessible name of the field the rename opens. */
  renameLabel: string
  /** The name is being typed over. Held outside: the menu, F2 and « Nouveau dossier » open it. */
  renaming: boolean
  /**
   * Both take the actor's id, which the row already holds: it costs an argument and buys a
   * callback the tree can keep stable across renders — bound per row, they would defeat the memo
   * below on every render of the list, which is the whole of what it is for.
   */
  onRename: (id: string) => void
  onRenamed: (id: string) => void
}

/**
 * An actor as a line of the Outliner — AI Desktop Studio's `SceneNodeRow`, on the level's actors.
 *
 * Memoized: an actor keeps its identity through every edit that does not touch it, so a selection
 * or an edit elsewhere re-renders one row instead of the whole list.
 */
export const OutlinerRow = memo(function OutlinerRow({
  actor,
  files,
  renameLabel,
  renaming,
  onRename,
  onRenamed,
}: OutlinerRowProps) {
  const script = scriptOn(actor)

  if (renaming) {
    return (
      <InlineRename
        value={actor.name}
        label={renameLabel}
        onCommit={name => {
          onRenamed(actor.id)
          if (name !== actor.name) act('level.updateActor', { id: actor.id, patch: { name } }, 'ui')
        }}
      />
    )
  }

  return (
    // On the name alone, as the studio does: a double click meant for the chevron or the eye is
    // not a rename. Stopped here, or the tree would also take it for Enter and frame the actor.
    <div
      className={ROW_WRAPPER}
      onDoubleClick={event => {
        event.stopPropagation()
        onRename(actor.id)
      }}
    >
      <Row
        icon={iconOf(actor)}
        iconInk={KIND_TINTS[actor.kind].ink}
        title={actor.name}
        // What DRIVES it, said on the line, so a reader answers « which script » rather than « one
        // of them ». `ROW_SUFFIX` never shrinks, so the whole line goes in the tooltip.
        suffix={script}
        hint={script && `${actor.name} · ${script}`}
        muted={!actor.visible}
        actions={<ActorFilesButton files={files} />}
      />
    </div>
  )
})

/** The file the first `script` component names, folders left out — nothing when there is none. */
function scriptOn(actor: Actor): string | undefined {
  const held = actor.components.find(one => one.type === 'script')
  const source = held?.props.source
  return typeof source === 'string' && source !== '' ? nameOf(source) : undefined
}
