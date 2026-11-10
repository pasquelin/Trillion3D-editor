import { mdiCropFree, mdiPlay, mdiRestore, mdiStepForward } from '@mdi/js'
import { useEffect, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { ENGINE_CANVAS, PANE_TOOLBAR, TRANSPARENCY_CHECKER } from '@/components/panelStyles'
import { Toolbar } from '@/components/Toolbar/Toolbar'
import type { ToolbarItem } from '@/components/Toolbar/tools'
import { DocumentsMessage } from '@/features/shell/Documents/DocumentsMessage'
import { cn } from '@/helpers/cn'
import { TIP_RIGHT } from '@/helpers/tooltip'
import { useFileDocument } from '@/hooks/useFileDocument'
import { usePreviewWorld } from '@/hooks/usePreviewWorld'
import { withinClick, type Point } from '@/engine/marqueeSelection'
import { ragdollAssetOf } from '@/runtime/ragdolls'
import { writeLog } from '@/stores/editor'
import { editorAssets } from '@/vfs/projectUrls'
import { messageOf } from '@shared/guards'
import { physicsAssetDocuments } from '../physicsAssetDocuments'
import { usePhysicsEditor } from '../physicsEditor'
import { createPhysicsPreview } from '../physicsPreview'

const tool = (id: string, icon: string): ToolbarItem => ({
  id,
  labelKey: `physics.document.${id}`,
  descriptionKey: `physics.document.${id}Hint`,
  icon,
  acts: true,
  tip: TIP_RIGHT,
})
const SIMULATE = { ...tool('simulate', mdiPlay), acts: undefined }
const STEP = tool('step', mdiStepForward)
const RESET = tool('reset', mdiRestore)
const FRAME = tool('frame', mdiCropFree)

/**
 * A physics asset's tab, as the physics asset editor's viewport: its model with its ragdoll's
 * capsules and joint cones over it, a part picked by a click (its capsule, or its cone), and the
 * simulation — Simulate lets the body fall on the floor, Step plays one image of it, Reset puts it
 * back on its pose. Its parts and their fields are in Details.
 */
export function PhysicsAssetDocument({ path }: { path: string }) {
  const { t } = useTranslation()
  const canvas = useRef<HTMLCanvasElement | null>(null)
  const file = useFileDocument({
    path,
    documents: physicsAssetDocuments,
    kind: 'physicsAsset',
    messages: {
      loadFailed: t('physics.document.loadFailed'),
      invalid: t('physics.document.invalid'),
      writeFailed: t('physics.document.writeFailed'),
    },
  })
  const asset = file.value
  const model = asset?.model ?? null
  const { preview } = usePreviewWorld(
    canvas,
    (engine, target) =>
      createPhysicsPreview(engine, target, model ?? '', editorAssets, {
        problem: text => writeLog('error', 'engine', `${path}: ${text}`),
      }),
    // Another model is another world; the asset's parts are handed to the one standing.
    [path, model],
  )
  const [simulating, setSimulating] = useState(false)
  const picked = usePhysicsEditor(state => state.picked[path] ?? null)
  const pick = usePhysicsEditor(state => state.pick)
  const found = usePhysicsEditor(state => state.found)
  /** Where the press began, null once it left a click's reach: a drag orbits, it picks nothing. */
  const press = useRef<Point | null>(null)

  useEffect(() => {
    if (!preview || !asset) return
    const made = ragdollAssetOf(asset)
    preview.setAsset(made)
    // Checked once the model stands, its bones against its skeleton; a later edit's answer wins.
    let gone = false
    void preview.ready
      .then(() => preview.check(made))
      .then(problems => {
        if (problems && !gone) found(path, problems)
      })
      .catch((error: unknown) => writeLog('error', 'engine', `${path}: ${messageOf(error)}`))
    return () => {
      gone = true
    }
  }, [preview, asset, path, found])
  // Parts taken away or brought back (an undo, an agent's edit) renumber them: the pick, a rank,
  // would land on another part, so it is let go.
  const count = asset?.parts.length
  const counted = useRef(count)
  useEffect(() => {
    if (counted.current !== undefined && count !== counted.current) pick(path, null)
    counted.current = count
  }, [count, path, pick])
  const held = picked && asset && picked.part < asset.parts.length ? picked : null
  useEffect(() => preview?.select(held), [preview, held])

  if (!asset) return <DocumentsMessage message={file.error ?? t('physics.document.loading')} />

  return (
    <div
      className={cn(
        'relative flex size-full min-h-0 min-w-0 flex-col overflow-hidden',
        TRANSPARENCY_CHECKER,
      )}
    >
      <div className="relative min-h-0 flex-1">
        <canvas
          ref={canvas}
          aria-label={t('physics.document.label')}
          className={cn('absolute inset-0 size-full', ENGINE_CANVAS)}
          onPointerDown={event => {
            press.current = { x: event.clientX, y: event.clientY }
          }}
          onClick={event => {
            if (!press.current) return
            pick(
              path,
              preview?.pickAt(event.nativeEvent.offsetX, event.nativeEvent.offsetY) ?? null,
            )
          }}
          onPointerMove={event => {
            const from = press.current
            if (from && !withinClick(event.clientX - from.x, event.clientY - from.y))
              press.current = null
            preview?.hover(preview.pickAt(event.nativeEvent.offsetX, event.nativeEvent.offsetY))
          }}
        />
        <Toolbar
          className={PANE_TOOLBAR}
          label={t('physics.document.tools')}
          tools={[{ ...SIMULATE, pressed: simulating }, STEP, RESET, FRAME]}
          onTool={id => {
            if (!preview) return
            if (id === SIMULATE.id) {
              preview.simulate(!simulating)
              setSimulating(!simulating)
            } else if (id === STEP.id) {
              preview.step()
              setSimulating(false)
            } else if (id === RESET.id) {
              preview.reset()
              setSimulating(false)
            } else preview.frame()
          }}
        />
      </div>
    </div>
  )
}
