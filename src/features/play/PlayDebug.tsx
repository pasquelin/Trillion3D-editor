import type { WheelState } from '@game'
import { mdiBugOutline } from '@mdi/js'
import { useEffect, useState } from 'react'
import type { TFunction } from 'i18next'
import { useTranslation } from 'react-i18next'
import { VIEWPORT_READOUT } from '@/components/styles'
import { ToolButton } from '@/components/ToolButton'
import { cn } from '@/helpers/cn'
import { formatDecimal, rateDigits } from '@/helpers/format'
import { TIP_TOP } from '@/helpers/tooltip'
import { readWorld } from '@/engine/frameReadout'
import { useEditorStore } from '@/stores/editor'
import { runningGame } from './play'

/** What the drawer reads off the engine's frames: the studio's `RuntimeReport`, as far as a frame says. */
type PlayReport = {
  /** The images shown a second over the last second, as the header reads them (`readWorld`);
   *  `null` while none was shown. */
  fps: number | null
  tick: number
  /** The engine's CPU and GPU times over the same second; `null` unmeasured — said as a dash,
   *  never as zero. */
  cpuMs: number | null
  renderMs: number | null
  drawCalls: number | null
  triangles: number | null
  /** Each wheel of the vehicle the player drives (`RunningGame.wheels`); none on foot. */
  wheels: WheelState[]
}

/** Four readings a second: a figure that changes every frame cannot be read, and costs a render. */
const PUBLISH_MS = 250

/**
 * The running game's frames, sampled while `listening` — the drawer closed costs nothing. The
 * rate and the times are the header's own reading of the game's world over the last second
 * (`readWorld`): images shown on the canvas, not frames of the loop, a held one included.
 */
function usePlayReport(listening: boolean): PlayReport | null {
  const [report, setReport] = useState<PlayReport | null>(null)

  useEffect(() => {
    const game = runningGame()
    const world = game?.world
    if (!listening || !game || !world) return
    let since = performance.now()

    return world.onFrame(({ frame, metrics }) => {
      const now = performance.now()
      if (now - since < PUBLISH_MS) return
      const read = readWorld(world, now)
      setReport({
        fps: read.fps,
        tick: frame,
        cpuMs: read.cpuMs,
        renderMs: read.gpuMs,
        drawCalls: metrics.drawCalls,
        triangles:
          metrics.totalSubmittedTriangles ??
          metrics.submittedTriangles ??
          metrics.selectedTriangles,
        wheels: game.wheels(),
      })
      since = now
    })
  }, [listening])

  return report
}

/** One wheel of the driven vehicle, as the drawer reads it: what it presses on the ground, how
 *  fast it slides along and across, the ground's normal and what of a terrain it rolls on. */
function wheelLine(wheel: WheelState, at: number, t: TFunction, language: string): string {
  const index = at + 1
  if (!wheel.onGround) return t('game.play.wheelAir', { index })
  const decimal = (value: number) => formatDecimal(value, language, { digits: 2 })
  const [x, y, z] = wheel.contactNormal
  return t('game.play.wheel', {
    index,
    load: formatDecimal(wheel.load, language, { digits: 0 }),
    along: decimal(wheel.slideAlong),
    across: decimal(wheel.slideAcross),
    normal: [x, y, z].map(decimal).join(' '),
    ground: groundOf(wheel.groundMaterial, t),
  })
}

/** What of a terrain a wheel rolls on (`WheelState.groundMaterial`): none, the terrain's own
 *  ground, or the paint layer that rules there. */
function groundOf(rank: number, t: TFunction): string {
  if (rank < 0) return t('game.play.wheelGroundNone')
  return rank === 0 ? t('game.play.wheelGroundOwn') : t('game.play.wheelGround', { rank })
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
                  fps:
                    report.fps === null
                      ? '—'
                      : formatDecimal(report.fps, i18n.language, {
                          digits: rateDigits(report.fps),
                        }),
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
              {report.wheels.map((wheel, at) => (
                // A wheel is its rank among the vehicle's wheels, as `self.wheels` lists them.
                <div key={at}>{wheelLine(wheel, at, t, i18n.language)}</div>
              ))}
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
