/** A script's own fault names where it threw: `path:line:column (actor, hook): message`. */
const AT_LINE = /^(\S+?):(\d+):(\d+) /

type Addressable = { path: string; line: number; column: number }

/** The last fault an editor can OPEN. A line that names no place in a script opens nothing. */
export function lastAddressable(faults: readonly string[]): Addressable | null {
  for (const fault of [...faults].reverse()) {
    const at = AT_LINE.exec(fault)
    if (at?.[1] && Number(at[2]) > 0) {
      return { path: at[1], line: Number(at[2]), column: Number(at[3]) || 1 }
    }
  }
  return null
}
