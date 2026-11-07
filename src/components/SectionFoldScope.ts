import { createContext } from 'react'

/**
 * The panel whose fold order the sections below answer — the one its title row offers as « fold
 * everything » — or `null` where no order reaches them: a window, a document's own sections.
 *
 * Several panels with sections stand on screen at once, and each button folds its own: Details
 * folding the generator would be a press that closes what one is not looking at.
 *
 * Set in one place per panel (`ShellPanelBody`, `ShellPanelActions`) rather than passed down
 * through every section a face happens to draw.
 */
export const SectionFoldScope = createContext<string | null>(null)
