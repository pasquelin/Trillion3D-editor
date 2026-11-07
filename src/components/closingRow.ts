import type { MenuRowSpec } from './menuRows'

/** A row before it is wired: `Omit` over the whole union would forget which rows carry a tick. */
type RowWords = MenuRowSpec extends infer Spec
  ? Spec extends MenuRowSpec
    ? Omit<Spec, 'onSelect'>
    : never
  : never

/** A row whose menu closes before it runs, so a dialog it opens is not dismissed with it. */
export function closingRow(spec: RowWords, run: () => void): MenuRowSpec {
  return {
    ...spec,
    onSelect: close => {
      close()
      run()
    },
  }
}
