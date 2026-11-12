/** A fault of a material's graph. */
export type GraphFault = {
  /** The editor node it is about, or `null` for the graph as a whole or one of its outputs. */
  node: string | null
  output: string | null
  message: string
}

/** Whether there is a fault, or a notice, beside a material: the one rule of « no cost beside any
 *  fault », held by whoever asks for a cost and whoever shows it. */
export const hasFault = (faults: readonly unknown[], notice: string | null = null): boolean =>
  faults.length > 0 || notice !== null
