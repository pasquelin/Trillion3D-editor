import { mdiFlash, mdiPause, mdiPlay, mdiRestart } from '@mdi/js'
import { useEffect, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { Toolbar } from '@/components/Toolbar/Toolbar'
import type { ToolbarItem } from '@/components/Toolbar/tools'
import { act } from '@/core/actions/registry'
import { TIP_BOTTOM } from '@/helpers/tooltip'
import { usePreviewWorld } from '@/hooks/usePreviewWorld'
import type { ParticleSystem } from '@/model/particleSystem'
import type { EmitterSnapshot } from '@/runtime/particles/effectInstance'
import { writeLog } from '@/stores/editor'
import { particlePreviews } from '../previewRegistry'
import { createPreviewWorld } from '../previewWorld'
import { ParticleTimeline } from './ParticleTimeline'
import { ENGINE_CANVAS } from '@/components/panelStyles'
import { cn } from '@/helpers/cn'

/** How often the readouts and the timeline read the preview, a second: enough to follow it. */
const READS_PER_SECOND = 10

/** The bar's tools: restart, stop and burst, what the engine lets a preview do. */
function previewTools(active: boolean): ToolbarItem[] {
  const onBar = (tool: ToolbarItem): ToolbarItem => ({
    ...tool,
    variant: 'header',
    tip: TIP_BOTTOM,
  })
  return [
    onBar({
      id: 'restart',
      labelKey: 'particles.preview.restart',
      descriptionKey: 'particles.preview.restartHint',
      icon: mdiRestart,
      acts: true,
    }),
    onBar({
      id: active ? 'deactivate' : 'activate',
      labelKey: active ? 'particles.preview.deactivate' : 'particles.preview.activate',
      descriptionKey: active
        ? 'particles.preview.deactivateHint'
        : 'particles.preview.activateHint',
      icon: active ? mdiPause : mdiPlay,
      acts: true,
    }),
    onBar({
      id: 'burst',
      labelKey: 'particles.preview.burst',
      descriptionKey: 'particles.preview.burstHint',
      icon: mdiFlash,
      acts: true,
    }),
  ]
}

/**
 * The preview and its timeline: the system playing alone in a world of its own, the
 * bar that restarts, stops or bursts it (each the `particleSystem.preview` action an agent calls),
 * what it costs, and its emitters' loops. An edit plays live; « Relancer » starts it from nothing.
 */
export function ParticlePreview({ path, system }: { path: string; system: ParticleSystem }) {
  const { t } = useTranslation()
  const canvas = useRef<HTMLCanvasElement>(null)
  const { preview, status } = usePreviewWorld(
    canvas,
    (engine, target) =>
      createPreviewWorld(engine, target, text => writeLog('warning', 'engine', text)),
    [],
  )
  const [emitters, setEmitters] = useState<EmitterSnapshot[]>([])
  const [active, setActive] = useState(true)

  useEffect(() => preview?.show(system), [preview, system])

  useEffect(() => {
    if (!preview) return
    const { instance } = preview
    const controls = {
      restart: () => preview.restart(),
      activate: () => (instance.activate(), preview.world.invalidate()),
      deactivate: () => instance.deactivate(),
      burst: (count: number, emitter?: string) => (
        instance.burst(count, emitter),
        preview.world.invalidate()
      ),
      active: () => instance.active,
      snapshot: () => instance.snapshot(),
    }
    const unregister = particlePreviews.hold(path, () => controls)
    const timer = setInterval(() => {
      // Behind another tab, nobody reads them.
      if (!canvas.current?.isConnected) return
      setEmitters(instance.snapshot())
      setActive(instance.active)
    }, 1000 / READS_PER_SECOND)
    return () => {
      unregister()
      clearInterval(timer)
    }
  }, [path, preview])

  const alive = emitters.reduce((sum, one) => sum + one.alive, 0)
  const pools = emitters.reduce((sum, one) => sum + one.pools, 0)

  return (
    <div className="flex min-h-0 min-w-0 flex-1 flex-col">
      <div className="border-border bg-panel flex items-center gap-2 border-b px-1">
        <Toolbar
          orientation="horizontal"
          label={t('particles.preview.tools')}
          className="border-none bg-transparent p-0 shadow-none"
          tools={previewTools(active)}
          onTool={command => act('particleSystem.preview', { path, command }, 'ui')}
        />
        <span className="text-muted ml-auto pr-2 text-xs tabular-nums">
          {t('particles.preview.readout', { alive, pools })}
        </span>
      </div>
      <div className="relative min-h-0 flex-1">
        <canvas
          ref={canvas}
          aria-label={t('particles.preview.label')}
          className={cn('absolute inset-0 size-full', ENGINE_CANVAS)}
        />
        {status !== 'ready' && (
          <p
            role="status"
            className="text-muted absolute inset-0 m-0 flex items-center justify-center text-xs"
          >
            {t(`particles.preview.${status}`)}
          </p>
        )}
      </div>
      <ParticleTimeline emitters={emitters} />
    </div>
  )
}
