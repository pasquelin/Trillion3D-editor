import { useEffect, useLayoutEffect, useRef, type ReactNode } from 'react'
import { useTranslation } from 'react-i18next'
import { PANE_TOOLBAR } from '@/components/styles'
import { Toolbar } from '@/components/Toolbar/Toolbar'
import { act } from '@/core/actions/registry'
import type { Engine } from '@/engine/loadEngine'
import { createMaterialPreview, type MaterialPreview } from '@/engine/materialPreview'
import { usePreviewWorld } from '@/hooks/usePreviewWorld'
import {
  PREVIEW_SHAPES,
  type MaterialDomain,
  type MaterialPreview as PreviewSettings,
} from '@/model/materialAsset'
import { nextIn, previewTools, shapeFrom } from './materialTools'
import { ENGINE_CANVAS } from '@/components/panelStyles'
import { cn } from '@/helpers/cn'

type MaterialPreviewStageProps = {
  path: string
  preview: PreviewSettings
  domain: MaterialDomain
  /** The Aperçu panel's: its world outlives the panel a while (`takeKept`). */
  kept?: boolean
  /** What stands over the preview: a problem, a missing parent. */
  children?: ReactNode
}

/**
 * How long the Aperçu's world outlives its panel — `usePreviewWorld`'s grace for a tab put behind,
 * which a panel the chassis takes away as soon as the level is in front never gets: the level
 * glanced at, the graph brought back finds its preview drawn.
 */
const KEPT_MS = 10_000

/** The Aperçu's canvas and the world on it, held from one panel to the next. */
type Kept = {
  canvas: HTMLCanvasElement
  preview: MaterialPreview | null
  release: ReturnType<typeof setTimeout> | null
  /** Whether a panel holds the canvas now. */
  taken: boolean
}

let kept: Kept | null = null

/** The kept canvas, put in `host`: the world on it, if one is held, is not let go. */
function takeKept(host: HTMLElement): HTMLCanvasElement {
  if (!kept) {
    const canvas = document.createElement('canvas')
    canvas.className = 'block size-full outline-none'
    canvas.tabIndex = 0
    kept = { canvas, preview: null, release: null, taken: false }
  }
  if (kept.release) clearTimeout(kept.release)
  kept.release = null
  kept.taken = true
  host.append(kept.canvas)
  return kept.canvas
}

function giveBackKept(): void {
  if (!kept) return
  kept.taken = false
  kept.canvas.remove()
}

/**
 * The world on the kept canvas: the one held when there is one. Its `dispose`, the hook's, lets it
 * go at once while a panel holds the canvas (the hook already waited), else after `KEPT_MS`.
 */
function openKept(
  engine: Engine,
  canvas: HTMLCanvasElement,
  path: string,
  domain: MaterialDomain,
): MaterialPreview {
  const held = kept
  if (!held || held.canvas !== canvas) return createMaterialPreview(engine, canvas, path, domain)
  held.preview ??= createMaterialPreview(engine, canvas, path, domain)
  const preview = held.preview
  const letGo = () => {
    held.release = null
    if (held.preview === preview) held.preview = null
    preview.dispose()
    if (!held.taken && kept === held) kept = null
  }
  return {
    ...preview,
    dispose: () => {
      if (held.taken) letGo()
      else held.release = setTimeout(letGo, KEPT_MS)
    },
  }
}

/**
 * The material lit on its shape, with the bar that turns it — the Aperçu panel beside a graph,
 * and the whole centre of an instance. Every tool is the action an agent calls.
 */
export function MaterialPreviewStage({
  path,
  preview,
  domain,
  kept: keep = false,
  children,
}: MaterialPreviewStageProps) {
  const { t } = useTranslation()
  const canvas = useRef<HTMLCanvasElement | null>(null)
  const host = useRef<HTMLDivElement>(null)
  // Before the hook's effect, which opens the world on the canvas it finds.
  useLayoutEffect(() => {
    if (!keep || !host.current) return
    canvas.current = takeKept(host.current)
    return () => {
      giveBackKept()
      canvas.current = null
    }
  }, [keep])
  // Another file or domain is shown in the same world: never a reason to open another.
  const { preview: made, status } = usePreviewWorld(
    canvas,
    (engine, target) =>
      keep
        ? openKept(engine, target, path, domain)
        : createMaterialPreview(engine, target, path, domain),
    [],
  )
  const label = t('material.preview')
  useEffect(() => {
    if (keep) canvas.current?.setAttribute('aria-label', label)
  }, [keep, label])
  useEffect(() => {
    made?.show(path, domain)
  }, [made, path, domain])
  useEffect(() => {
    made?.setShape(preview.shape)
  }, [made, preview.shape])
  useEffect(() => {
    made?.setBackground(preview.background)
  }, [made, preview.background])
  useEffect(() => {
    made?.setSpin(preview.spin)
  }, [made, preview.spin])

  const onTool = (id: string) => {
    if (id === 'shape')
      act('material.setPreview', { path, shape: nextIn(PREVIEW_SHAPES, preview.shape) }, 'ui')
    if (id === 'background')
      act('material.setPreview', { path, background: !preview.background }, 'ui')
    if (id === 'spin') act('material.setPreview', { path, spin: !preview.spin }, 'ui')
    if (id === 'frame') made?.frame()
  }
  const onMode = (toolId: string, modeId: string) => {
    const shape = shapeFrom(modeId)
    if (toolId === 'shape' && shape) act('material.setPreview', { path, shape }, 'ui')
  }

  return (
    <div className="relative size-full">
      {keep ? (
        <div ref={host} className="size-full" />
      ) : (
        <canvas
          ref={canvas}
          className={cn('block size-full outline-none', ENGINE_CANVAS)}
          aria-label={label}
          tabIndex={0}
        />
      )}
      {/* The particle preview's words: the same hook, the same two dead ends. */}
      {(status === 'unsupported' || status === 'failed') && (
        <p
          role="status"
          className="text-muted pointer-events-none absolute inset-0 m-0 flex items-center justify-center px-4 text-center text-xs"
        >
          {t(
            status === 'unsupported' ? 'particles.preview.unsupported' : 'particles.preview.failed',
          )}
        </p>
      )}
      <Toolbar
        className={PANE_TOOLBAR}
        label={t('material.toolbar')}
        tools={previewTools({ preview, domain })}
        onTool={onTool}
        onMode={onMode}
      />
      {children}
    </div>
  )
}
