import { createContext, useContext } from 'react'
import { fieldsShownBy } from './gate'
import { HIDDEN_FIELDS } from './tables/hidden'

/** The answer while nothing is greyed: one map, so a provider can tell it from a real one. */
export const NO_REASONS: ReadonlyMap<string, string> = new Map()

/**
 * Why each greyed field is greyed, by `gateKey`: one answer for the whole window, so a row costs one
 * look-up. Outside `GateProvider` nothing is greyed: a list drawn alone is a list of its fields.
 */
export const GateContext = createContext<ReadonlyMap<string, string>>(NO_REASONS)

export const useGateReasons = (): ReadonlyMap<string, string> => useContext(GateContext)

/** What a screen and the search draw of a run: never what no part of the engine reads. */
export const shownFields = fieldsShownBy(HIDDEN_FIELDS)
