import { useTranslation } from 'react-i18next'
import { cn } from '@/helpers/cn'
import { HINT_TOP } from '@/helpers/tooltip'
import type { EmitterSnapshot } from '@/runtime/particles/effectInstance'

/** Where a time of the loop lands on the bar, as a share of its width. */
const share = (seconds: number, span: number) => `${(Math.max(0, seconds) / span) * 100}%`

/**
 * The timeline under the preview, as the engine lets it be: one row per emitter, its loop's
 * delay then its duration, a tick at each burst, the head where its clock stands. It follows the
 * preview and is not scrubbed: the engine's pools only ever step forward with the frames.
 */
export function ParticleTimeline({ emitters }: { emitters: readonly EmitterSnapshot[] }) {
  const { t } = useTranslation()
  const span = Math.max(0.01, ...emitters.map(one => one.delay + one.duration))
  return (
    <div
      role="group"
      aria-label={t('particles.timeline.label')}
      className="border-border bg-panel flex flex-col gap-1 border-t px-(--sc-gutter) py-1.5"
    >
      {emitters.map(emitter => {
        const at = emitter.done ? emitter.delay + emitter.duration : emitter.delay + emitter.time
        return (
          <div key={emitter.id} className="flex items-center gap-2 text-xs">
            <span className="text-muted w-24 shrink-0 truncate">{emitter.name}</span>
            <div className="bg-surface relative h-3 min-w-0 flex-1 rounded-(--radius-sc-sm)">
              <div
                className="bg-accent-soft absolute inset-y-0 rounded-(--radius-sc-sm)"
                style={{ left: share(emitter.delay, span), width: share(emitter.duration, span) }}
              />
              {emitter.bursts.map(burst => (
                <div
                  key={`${burst.time}:${burst.count}`}
                  className="bg-text absolute inset-y-0 w-0.5"
                  style={{ left: share(emitter.delay + burst.time, span) }}
                  {...HINT_TOP(
                    t('particles.timeline.burst', { amount: burst.count, time: burst.time }),
                  )}
                />
              ))}
              <div
                className={cn(
                  'absolute -inset-y-0.5 w-0.5',
                  emitter.done ? 'bg-muted' : 'bg-accent',
                )}
                style={{ left: share(at, span) }}
              />
            </div>
            <span className="text-muted w-20 shrink-0 text-right tabular-nums">
              {emitter.done
                ? t('particles.timeline.done')
                : t('particles.timeline.loop', { loop: emitter.loop + 1 })}
            </span>
          </div>
        )
      })}
    </div>
  )
}
