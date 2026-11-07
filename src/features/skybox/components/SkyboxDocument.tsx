import { mdiAlertCircleOutline, mdiCubeOutline } from '@mdi/js'
import { useEffect, useMemo, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { clampElevation } from '@shared/domain/angles'
import { bindingOf, type CommandScope } from '@shared/domain/command'
import type { SkyboxContent } from '@shared/domain/skybox'
import { AssetDropTarget } from '@/components/AssetDropTarget'
import { EmptyState } from '@/components/EmptyState'
import { PANE_TOOLBAR } from '@/components/styles'
import { Toolbar } from '@/components/Toolbar/Toolbar'
import { act } from '@/core/actions/registry'
import { inEditGesture, newEditGesture, type EditGesture } from '@/core/gesture'
import { useFrontPath } from '@/features/shell/documents'
import { DocumentsMessage } from '@/features/shell/Documents/DocumentsMessage'
import { cn } from '@/helpers/cn'
import { useDocumentKeys, type DocumentKeys } from '@/hooks/useDocumentKeys'
import { useFileDocument } from '@/hooks/useFileDocument'
import { usePreviewWorld } from '@/hooks/usePreviewWorld'
import { useShortcutLabel } from '@/hooks/useShortcutLabel'
import { isSkyVideo, SKY_SOURCE_KINDS } from '@/model/skybox'
import type { PanoramaProblem } from '@/runtime/sky/hungPanorama'
import { useBindingOverrides } from '@/stores/bindings'
import { writeLog } from '@/stores/editor'
import { projectFs } from '@/stores/project'
import { nextSkyboxView, skyboxViewOf, useSkyboxViews } from '@/stores/skyboxViews'
import { onSkyChange } from '../onSkyChange'
import { pickSkySource } from '../pickSkySource'
import { skyboxDocuments } from '../skyboxDocuments'
import { createSkyboxStage } from '../skyboxStage'
import { SKYBOX_TOOLS, skyboxViewFrom } from '../skyboxTools'
import { ENGINE_CANVAS } from '@/components/panelStyles'

const SCOPES: readonly CommandScope[] = ['skybox']

/** The sky in the centre — AI Desktop Studio's `SkyboxDocument`, its view its own world's. */
function SkyboxView({ path, content }: { path: string; content: SkyboxContent }) {
  const { t } = useTranslation()
  const canvas = useRef<HTMLCanvasElement>(null)
  const flat = useRef<HTMLCanvasElement>(null)
  /** One sun dragged, one undo step: a press opens a gesture the steps of the drag all carry. */
  const drag = useRef<EditGesture | null>(null)
  const { view, fieldOfView, probes } = useSkyboxViews(state => skyboxViewOf(state, path))
  const front = useFrontPath('skybox') === path
  const bindings = useBindingOverrides()
  const label = useShortcutLabel()
  const [problem, setProblem] = useState<PanoramaProblem | null>(null)

  const { preview: stage, status } = usePreviewWorld(
    canvas,
    (engine, target) => {
      // Mounted beside the world's canvas, so here by the time the world opens.
      if (!flat.current) throw new Error('The flat canvas of a sky is not mounted')
      return createSkyboxStage(engine, target, flat.current, {
        readFile: file => projectFs().read(file),
        watch: onSkyChange,
        // A ray straight up is past what a sun may stand at: where the azimuth stops meaning anything.
        onSunChange: ({ elevation, azimuth }) =>
          inEditGesture(drag.current, () =>
            act('skybox.setSun', { path, elevation: clampElevation(elevation), azimuth }, 'ui'),
          ),
        onProblem: message => writeLog('warning', 'engine', message),
        onSourceProblem: setProblem,
      })
    },
    [path],
  )

  useEffect(() => stage?.apply(content), [stage, content])
  useEffect(() => stage?.setView(view), [stage, view])
  useEffect(() => stage?.setFieldOfView(fieldOfView), [stage, fieldOfView])
  useEffect(() => stage?.setProbesVisible(probes), [stage, probes])

  // What the keys and the bar run, each the action an agent would call: the click and the key cycle
  // from what is on screen now.
  const keys = useMemo<DocumentKeys>(
    () => ({
      'skybox.view': { action: 'skybox.setView', input: { view: nextSkyboxView(view) } },
      'skybox.probes': { action: 'skybox.setView', input: { probes: !probes } },
    }),
    [view, probes],
  )
  useDocumentKeys(front, path, SCOPES, keys)

  // Details drives the field of view with a slider, so this redraws on every frame of that drag:
  // the bar must not be rebuilt with it.
  const tools = useMemo(
    () =>
      SKYBOX_TOOLS.map(tool => ({
        ...tool,
        // Read off the registry rather than written on the button: a key remapped moves here too.
        shortcut: label(bindingOf(tool.command, bindings)),
        activeMode: tool.id === 'view' ? view : undefined,
        pressed: tool.id === 'probes' ? probes : undefined,
      })),
    [view, probes, bindings, label],
  )

  return (
    <AssetDropTarget
      accepts={SKY_SOURCE_KINDS}
      onDrop={asset => act('skybox.setSource', { path, source: asset.id }, 'ui')}
      filesAreInternal
      // No frame: it fills the middle of the window, and the pointer's own "+" says it better.
      outlined={false}
      className="relative size-full"
    >
      <div
        className="absolute inset-0"
        onPointerDownCapture={() => {
          drag.current = newEditGesture()
        }}
      >
        <canvas
          ref={canvas}
          aria-label={t('skybox.document.label')}
          className={cn('absolute inset-0 size-full outline-none', ENGINE_CANVAS)}
        />
        {/* Laid over the world for the flat views, which are 2D layouts of the same picture. */}
        <canvas
          ref={flat}
          aria-hidden
          className={cn(
            'absolute inset-0 size-full',
            ENGINE_CANVAS,
            view === 'immersive' && 'hidden',
          )}
        />
      </div>

      {/* Over the canvas, which keeps the pointer: only its buttons take a press. A world that
          cannot start is the one thing to say: nothing else here would draw. */}
      {status === 'unsupported' || status === 'failed' ? (
        <div className="pointer-events-none absolute inset-0">
          <EmptyState
            icon={mdiAlertCircleOutline}
            message={t(
              status === 'unsupported' ? 'skybox.document.unsupported' : 'skybox.document.failed',
            )}
          />
        </div>
      ) : !content.source ? (
        <div className="pointer-events-none absolute inset-0 [&_button]:pointer-events-auto">
          <EmptyState
            icon={mdiCubeOutline}
            message={t('skybox.noSource')}
            action={{
              label: t('skybox.pickSource'),
              hint: t('skybox.pickEmptyHint'),
              onClick: () => pickSkySource(path, t('skybox.panorama')),
            }}
            secondary={{
              label: t('skybox.generate'),
              hint: t('skybox.generateHint'),
              onClick: () => {
                act('generator.aim', { family: 'skybox' }, 'ui')
                act('editor.showPanel', { panel: 'generator' }, 'ui')
              },
            }}
          />
        </div>
      ) : (
        problem && (
          <div className="pointer-events-none absolute inset-0 [&_button]:pointer-events-auto">
            <EmptyState
              icon={mdiAlertCircleOutline}
              message={t(
                problem === 'missing'
                  ? 'skybox.sourceGone'
                  : isSkyVideo(content.source.path)
                    ? 'skybox.videoUnreadable'
                    : 'skybox.pictureUnreadable',
              )}
              detail={content.source.path}
              action={{
                label: t('skybox.pickSource'),
                hint: t('skybox.pickSourceHint'),
                onClick: () => pickSkySource(path, t('skybox.panorama')),
              }}
            />
          </div>
        )
      )}

      <Toolbar
        className={PANE_TOOLBAR}
        tools={tools}
        onTool={id => {
          const command = SKYBOX_TOOLS.find(tool => tool.id === id)?.command
          const run = command && keys[command]
          if (run) act(run.action, { path, ...run.input }, 'ui')
        }}
        onMode={(_tool, mode) => {
          const chosen = skyboxViewFrom(mode)
          if (chosen) act('skybox.setView', { path, view: chosen }, 'ui')
        }}
      />
    </AssetDropTarget>
  )
}

/** A `.gltf` of the skyboxes role in the centre: read, then its view. */
export function SkyboxDocument({ path }: { path: string }) {
  const { t } = useTranslation()
  const file = useFileDocument({
    path,
    documents: skyboxDocuments,
    kind: 'skybox',
    messages: {
      loadFailed: t('skybox.document.loadFailed'),
      invalid: t('skybox.document.invalid'),
      writeFailed: t('skybox.document.writeFailed'),
    },
  })
  if (!file.value) return <DocumentsMessage message={file.error ?? t('skybox.document.loading')} />
  return <SkyboxView path={path} content={file.value} />
}
