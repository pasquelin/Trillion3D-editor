/**
 * Starting points of one kind of document, grouped as the library lists them: a family's name is
 * `library.families.<id>`. Every kind's FIRST family is `essentials`, what the « Nouveau document »
 * window's row shows before « Voir plus ».
 */
export type TemplateFamily<Id extends string = string> = {
  id: string
  templates: readonly Id[]
}

/** A table's ids, in the order it writes them: the order a family is browsed in. */
export const idsOf = <Id extends string>(table: Readonly<Record<Id, unknown>>): Id[] =>
  // `as`: a table's keys are exactly `Id`, which `Object.keys` cannot say.
  Object.keys(table) as Id[]

type Tables = Readonly<Record<string, Readonly<Record<string, unknown>>>>

/** The ids a table of families holds. */
export type IdIn<F extends Tables> = { [K in keyof F]: keyof F[K] & string }[keyof F]

type RowIn<F extends Tables> = { [K in keyof F]: F[K][keyof F[K]] }[keyof F]

/** Every family's rows in one table: a family added to `families` is offered everywhere at once. */
export const mergedFamilies = <F extends Tables>(families: F): Record<IdIn<F>, RowIn<F>> =>
  // `as`: `Object.assign` over a list cannot say what spreading each table would.
  Object.assign({}, ...Object.values(families)) as Record<IdIn<F>, RowIn<F>>

/** The same families as the library browses them. */
export const familiesFrom = <F extends Tables>(families: F): TemplateFamily<IdIn<F>>[] =>
  Object.entries(families).map(([id, table]) => ({
    id,
    // `as`: each key of a family is an id of the whole, which `Object.keys` cannot say.
    templates: Object.keys(table) as IdIn<F>[],
  }))
