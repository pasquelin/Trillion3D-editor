import type { ReactNode } from 'react'
import { useSeenParent } from '@/hooks/useSeenParent'
import { PROPERTY_SHOWN, usePropertyFiltering } from './propertyFilter'
import { FIELD_ROW } from './styles'

/**
 * `count` property lines, mounted once their place nears the screen: one letter typed in the
 * Details search finds some 400 of a ragdoll's tuning values, each a field, a slider, a clipboard
 * and a tooltip. Until then as many empty lines of the shared gauge (`FIELD_ROW`) keep their room,
 * each standing for a line the search draws: the panel scrolls as far and its sections keep their
 * place. Lines on screen as they mount are drawn in that same paint (`useSeenParent`, `lines`);
 * seen once, they stay. Its host draws exactly `count` lines, one each, in a section's body.
 */
export function LinesOnSight({ count, children }: { count: number; children: ReactNode }) {
  const [marker, seen] = useSeenParent({ lines: true })
  const filtering = usePropertyFiltering()
  if (seen) return children
  return (
    <>
      <span ref={marker} hidden />
      {Array.from({ length: count }, (_, at) => (
        <div
          key={at}
          aria-hidden
          className={FIELD_ROW}
          {...(filtering ? { [PROPERTY_SHOWN]: '' } : undefined)}
        />
      ))}
    </>
  )
}
