import type { ReactNode } from 'react'

/** AI Desktop Studio's one table (`UsageTable`), read a row at a time. */
export function Table({ head, children }: { head: ReactNode; children: ReactNode }) {
  return (
    <table className="w-full text-xs">
      <thead className="text-base-content/70">
        <tr className="border-base-300 border-b text-left">{head}</tr>
      </thead>
      <tbody>{children}</tbody>
    </table>
  )
}
