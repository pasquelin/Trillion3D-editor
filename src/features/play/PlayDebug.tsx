import { mdiBugOutline } from '@mdi/js'
import { useEffect, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { VIEWPORT_READOUT } from '@/components/styles'
import { ToolButton } from '@/components/ToolButton'
import { cn } from '@/helpers/cn'
import { formatDecimal } from '@/helpers/format'
import { TIP_TOP } from '@/helpers/tooltip'
import { useEditorStore } from '@/stores/editor'
import { runningGame } from './play'

/** What the drawer reads off the engine's frames: the studio's `RuntimeReport`, as far as a frame says. */
type PlayReport = {
  fps: number
  tick: number
  cpuMs: number
  /** `null` where the engine did not time the GPU this frame — said as a dash, never as zero. */
  renderMs: number | null
  drawCalls: number | null
  triangles: number | null
}

/** Four readings a second: a figure that changes every frame cannot be read, and costs a render. */
const PUBLISH_MS = 250

/**
 * The running game's frames, sampled while `listening` — the drawer closed costs nothing. The
 * rate is counted over the window between two readings, not off one interval: a single frame's
 * gap is the noisiest number a game has.
 */
function usePlayReport(listening: boolean): PlayReport | null {
  const [report, setReport] = useState<PlayReport | null>(null)

  useEffect(() => {
    const world = runningGame()?.world
    if (!listening || !world) return
    let since = performance.now()
    let firstFrame: number | null = null

    return world.onFrame(({ frame, metrics }) => {
      firstFrame ??= frame
      const now = performance.now()
      if (now - since < PUBLISH_MS) return
      const frames = frame - firstFrame
      setReport({
        fps: (frames * 1000) / (now - since),
        tick: frame,
        cpuMs: metrics.cpuFrameMs,
        renderMs: metrics.gpuFrameMs ?? null,
        drawCalls: metrics.drawCalls,
        triangles:
          metrics.totalSubmittedTriangles ??
          metrics.submittedTriangles ??
          metrics.selectedTriangles,
      })
      since = now
      firstFrame = frame
    })
  }, [listening])

  return report
}

/**
 * What the game says about itself, behind a button — AI Desktop Studio's `GameWindowDebug`.
 * 🛑 A drawer and not a readout laid over the picture: these figures sit exactly where a game
 * draws its own interface.
 *
 * The studio's object count is left out: the editor's runtime does not publish its entities, and
 * the level's actor count would say nothing of what scripts spawned or destroyed since.
 */
export function PlayDebug() {
  const { t, i18n } = useTranslation()
  const [open, setOpen] = useState(false)
  const faults = useEditorStore(state => state.faults)
  const report = usePlayReport(open)

  const ms = (value: number | null): string =>
    value === null ? '—' : formatDecimal(value, i18n.language, { digits: 2 })

  return (
    <div className="absolute bottom-2 left-2 flex flex-col items-start gap-2">
      {open && (
        <div className={cn(VIEWPORT_READOUT, 'static max-w-96 space-y-2 tabular-nums')}>
          {report && (
            <>
              <div>
                {t('game.play.readout', {
                  fps: formatDecimal(report.fps, i18n.language, { digits: 0 }),
                  tick: report.tick,
                })}
              </div>
              <div>
                {t('game.window.framePerformance', {
                  cpu: ms(report.cpuMs),
                  render: ms(report.renderMs),
                })}
              </div>
              {/* Uncounted rather than zero: a frame the engine did not count is not one that
                  drew nothing, and the line goes rather than lie. */}
              {report.drawCalls !== null && report.triangles !== null && (
                <div>
                  {t('game.window.renderPerformance', {
                    calls: report.drawCalls,
                    triangles: report.triangles,
                  })}
                </div>
              )}
            </>
          )}
          <div className={faults.length > 0 ? 'text-warning' : undefined}>
            {faults.length > 0
              ? t('game.play.faults', { count: faults.length })
              : t('game.window.noFaults')}
          </div>
          {/* The last one in full: a count alone sends a reader to the Output Log to learn what
              broke, which is the trip this drawer exists to save. */}
          {faults.length > 0 && <div className="text-muted break-words">{faults.at(-1)}</div>}
        </div>
      )}

      <ToolButton
        icon={mdiBugOutline}
        label={t('game.window.debug')}
        description={t('play.debugHint')}
        tooltip={TIP_TOP}
        tone={faults.length > 0 ? 'warning' : undefined}
        active={open}
        onClick={() => setOpen(shown => !shown)}
      />
    </div>
  )
}
