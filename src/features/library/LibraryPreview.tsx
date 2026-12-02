import { mdiGestureTapHold } from '@mdi/js'
import { useEffect, useRef, useState, type ReactNode, type RefObject } from 'react'
import { useTranslation } from 'react-i18next'
import { QuietNote } from '@/components/QuietNote'
import { UiIcon } from '@/components/UiIcon'
import { createMaterialPreview } from '@/engine/materialPreview'
import { useMaterialNodeTable } from '@/engine/materialNodes'
import { createPreviewWorld } from '@/features/particles/previewWorld'
import { KIND_INK } from '@/features/content/kindStyle'
import { cn } from '@/helpers/cn'
import { usePreviewWorld, type PreviewStatus } from '@/hooks/usePreviewWorld'
import type { MaterialNodeTable } from '@/model/materialNodeTable'
import { ParticleTemplate, particleTemplate } from '@/model/particleTemplates'
import { writeLog } from '@/stores/editor'
import type { LibraryEntry } from './libraryCatalog'
import type { ShelfItem } from './libraryShelf'
import { materialShown, materialSource, type MaterialShown } from './libraryMaterials'
import { ENGINE_CANVAS } from '@/components/panelStyles'

/** How long a played-out effect rests before it plays again, in seconds. */
const REST_SECONDS = 0.8
const CHECKS_PER_SECOND = 5

/** Milliseconds the pointer stays away before a stage gives its world back. */
const REST_MS = 10_000

/**
 * Whether nobody has been at the library for a while: a world costs a WebGPU device and most of a
 * gigabyte, and a looping effect would keep the editor drawing in a band nobody looks at. Read
 * from the surface around the column, where the tiles are too; back at once when the pointer is.
 */
function useResting(column: RefObject<HTMLElement | null>): boolean {
  const [resting, setResting] = useState(false)
  useEffect(() => {
    const surface = column.current?.parentElement
    if (!surface) return
    let timer: ReturnType<typeof setTimeout> | undefined
    const enter = () => {
      clearTimeout(timer)
      setResting(false)
    }
    const leave = () => {
      timer = setTimeout(() => setResting(true), REST_MS)
    }
    surface.addEventListener('pointerenter', enter)
    surface.addEventListener('pointerleave', leave)
    return () => {
      clearTimeout(timer)
      surface.removeEventListener('pointerenter', enter)
      surface.removeEventListener('pointerleave', leave)
    }
  }, [column])
  return resting
}

/** What a stage says until its world is open, or where one cannot be: never a blank square. */
function StageStatus({ status }: { status: PreviewStatus }) {
  const { t } = useTranslation()
  if (status === 'ready') return null
  return (
    <p
      role="status"
      className="text-muted absolute inset-0 m-0 flex items-center justify-center p-2 text-center text-xs"
    >
      {t(`particles.preview.${status}`)}
    </p>
  )
}

/** The effect playing alone, over and over: a shot lasts a frame, and was missed the first time. */
function ParticleStage({ entry }: { entry: LibraryEntry }) {
  const canvas = useRef<HTMLCanvasElement>(null)
  const { preview, status } = usePreviewWorld(
    canvas,
    (engine, target) =>
      createPreviewWorld(engine, target, text => writeLog('warning', 'engine', text)),
    [],
  )

  useEffect(() => {
    if (!preview) return
    const template = ParticleTemplate.safeParse(entry.id)
    if (!template.success) return
    preview.present(particleTemplate(template.data))
    let rested = 0
    const timer = setInterval(() => {
      if (!preview.instance.finished) return
      rested += 1 / CHECKS_PER_SECOND
      if (rested < REST_SECONDS) return
      rested = 0
      preview.restart()
    }, 1000 / CHECKS_PER_SECOND)
    return () => clearInterval(timer)
  }, [entry.id, preview])

  return (
    <>
      <canvas ref={canvas} className={cn('block h-full w-full outline-none', ENGINE_CANVAS)} />
      <StageStatus status={status} />
    </>
  )
}

/** The material worn by the sphere, or the image seen through it: not a file of the project yet. */
function MaterialWorld({ shown, table }: { shown: MaterialShown; table: MaterialNodeTable }) {
  const canvas = useRef<HTMLCanvasElement>(null)
  const { preview, status } = usePreviewWorld(
    canvas,
    (engine, target) =>
      createMaterialPreview(engine, target, shown.path, shown.domain, materialSource(table)),
    [],
  )

  useEffect(() => {
    if (!preview) return
    preview.show(shown.path, shown.domain)
    // A metal is what it reflects: on a plain ground, gold reads as a dark ball.
    preview.setBackground(true)
  }, [preview, shown.domain, shown.path])

  return (
    <>
      <canvas ref={canvas} className={cn('block h-full w-full outline-none', ENGINE_CANVAS)} />
      <StageStatus status={status} />
    </>
  )
}

function MaterialStage({ shown }: { shown: MaterialShown }) {
  const table = useMaterialNodeTable()
  return table ? <MaterialWorld shown={shown} table={table} /> : null
}

/** A tile's glyph, large, in its hue. */
function Glyph({ icon, ink }: { icon: string; ink?: string }) {
  return (
    <div className="flex h-full items-center justify-center">
      <UiIcon path={icon} size={72} className={cn('shrink-0', ink)} />
    </div>
  )
}

/** What a tile can show of itself, played; its glyph otherwise, or while nobody is there. */
function Stage({ entry, resting }: { entry: LibraryEntry; resting: boolean }) {
  // A function and an instance show nothing: nothing to wear until called, or given a parent.
  const shown = entry.kind === 'material' ? materialShown(entry.id) : null
  if (!resting && entry.kind === 'particleSystem') return <ParticleStage entry={entry} />
  if (!resting && shown) return <MaterialStage shown={shown} />
  return <Glyph icon={entry.icon} ink={KIND_INK[entry.kind]} />
}

type LibraryPreviewProps = {
  entry: LibraryEntry | null
  /** A shelf's item picked, shown in the entry's place: its glyph, its name and its hint. */
  item?: ShelfItem | null
  /** What can be done with it. */
  actions?: ReactNode
  /** Said under the description: what else a tile can do here. */
  note?: string
  /** A low stage, in a band too short to hold a square one and the description. */
  compact?: boolean
}

/**
 * What the tile picked is before making it: the effect itself where it can be played, its glyph
 * elsewhere, and the sentence that says what it does, with no hovering to read it. A shelf's item
 * shows its glyph, its name and its hint.
 */
export function LibraryPreview({ entry, item, actions, note, compact }: LibraryPreviewProps) {
  const { t } = useTranslation()
  const column = useRef<HTMLElement>(null)
  const resting = useResting(column)
  const shown = item
    ? { caption: item.caption, hint: item.hint, stage: <Glyph icon={item.icon} ink={item.ink} /> }
    : entry && {
        caption: t(entry.caption),
        hint: t(entry.hint),
        stage: <Stage entry={entry} resting={resting} />,
      }

  return (
    <aside
      ref={column}
      className="border-border flex w-64 shrink-0 flex-col gap-2 overflow-y-auto border-s p-2"
    >
      {shown ? (
        <>
          <div
            className={cn(
              'border-border bg-viewport relative w-full shrink-0 overflow-hidden rounded-(--radius-sc-md) border',
              compact ? 'aspect-video' : 'aspect-square',
            )}
          >
            {shown.stage}
          </div>
          <h3 className="m-0 text-sm font-medium">{shown.caption}</h3>
          <p className="text-muted m-0 text-xs">{shown.hint}</p>
          {note && (
            <div className="text-muted flex items-start gap-1.5 text-xs">
              <UiIcon path={mdiGestureTapHold} size={14} className="shrink-0" />
              {note}
            </div>
          )}
          {actions && <div className="mt-auto flex justify-end gap-2 pt-2">{actions}</div>}
        </>
      ) : (
        <QuietNote>{t('library.pickHint')}</QuietNote>
      )}
    </aside>
  )
}
