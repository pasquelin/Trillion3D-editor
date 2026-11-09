/**
 * The value of a list's default or « none » entry — the first grid, the scene's layer, no parent:
 * a select keeps `''` for « Multiple Values ».
 */
export const DEFAULT_CHOICE = 'default'

/**
 * What a name wears as a list's choice: neither the default, nor « Multiple Values », nor a list's
 * own entries (« always loaded ») start so, whatever a grid, a layer or a file is called.
 */
const NAMED = 'name:'

/** What a select shows for a value: `DEFAULT_CHOICE` for none, the name marked otherwise. */
export const choiceOf = (value: string | null): string =>
  value === null ? DEFAULT_CHOICE : NAMED + value

/** The name a select's choice stands for: null for `DEFAULT_CHOICE` and a list's own entries. */
export const chosen = (choice: string): string | null =>
  choice.startsWith(NAMED) ? choice.slice(NAMED.length) : null
