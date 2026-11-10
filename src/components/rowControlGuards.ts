import type { SyntheticEvent } from 'react'

const stop = (event: SyntheticEvent): void => event.stopPropagation()

/**
 * What a control at the end of a list's row stops, so pressing it is not pressing the row: `Tree`
 * selects its row on pointer down and `Collection` on click, so a control that stopped only one of
 * them would steal the selection in the other list — and the row's own double-click renames or
 * frames, a THIRD event the two above do not carry. Left through, hitting the eye twice flipped
 * the row twice, put two entries in the history and opened the name.
 */
export const ROW_CONTROL_GUARDS = { onPointerDown: stop, onDoubleClick: stop, onClick: stop }
