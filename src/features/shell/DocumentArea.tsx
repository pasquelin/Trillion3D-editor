import { useArrangement } from '@pasquelin/panels'
import { DockviewReact, type DockviewReadyEvent, type IDockviewPanelProps } from 'dockview-react'
import { lazy, useEffect, useRef, type ComponentType, type FC, type ReactNode } from 'react'
import { AssetDropTarget } from '@/components/AssetDropTarget'
import { ErrorBoundary } from '@/components/ErrorBoundary'
import { openEntry } from '@/features/content/contentCommands'
import { OPENABLE } from '@/features/document/documentKinds'
import { isPaintedPicture } from '@/model/project'
import { LevelDocument } from '@/features/viewport/LevelDocument'
import { followFrontTab } from '@/features/viewport/frontDocument'
import { SceneTabBoundary } from '@/features/viewport/ViewFailed'
import { scenePathOf, useLevelStore } from '@/stores/level'
import { useProjectStore } from '@/stores/project'
import { DocumentOverflow } from './Document/DocumentOverflow'
import { DocumentTab } from './Document/DocumentTab'
import { useDockWithSize } from './Document/useDockWithSize'
import { useLoneTabGestures } from './Document/useLoneTabGestures'
import { DocumentsGuard } from './Documents/DocumentsGuard'
import { DocumentsIdle } from './Documents/DocumentsIdle'
import { reopenDocuments } from './documentsMemory'
import {
  fileTitleOf,
  openDocument,
  setDocumentsApi,
  type DocumentKind,
  type DocumentParams,
} from './documents'

/**
 * Loaded when a document of that kind is first opened, not on startup — as ADS's `documents.tsx`.
 * The level's viewport is what the first screen shows, so it stays in the first chunk.
 */
const CodeDocument = lazy(async () => ({
  default: (await import('@/features/code/CodeDocument')).CodeDocument,
}))
const ImageDocument = lazy(async () => ({
  default: (await import('@/features/content/ImageDocument')).ImageDocument,
}))
const ImageEditor = lazy(async () => ({
  default: (await import('@/features/image/components/ImageEditor')).ImageEditor,
}))
const GuiDocument = lazy(async () => ({
  default: (await import('@/features/gui/GuiDocument')).GuiDocument,
}))
const InputMapDocument = lazy(async () => ({
  default: byPath((await import('@/features/input/components/InputMapDocument')).InputMapDocument),
}))
const AnimationGraphDocument = lazy(async () => ({
  default: byPath(
    (await import('@/features/animation/components/AnimationGraphDocument')).AnimationGraphDocument,
  ),
}))

const MaterialDocument = lazy(async () => ({
  default: byPath(
    (await import('@/features/material/components/MaterialDocument')).MaterialDocument,
  ),
}))

const ParticleSystemDocument = lazy(async () => ({
  default: byPath(
    (await import('@/features/particles/components/ParticleSystemDocument')).ParticleSystemDocument,
  ),
}))

const SkyboxDocument = lazy(async () => ({
  default: byPath((await import('@/features/skybox/components/SkyboxDocument')).SkyboxDocument),
}))

const DataTableDocument = lazy(async () => ({
  default: byPath(
    (await import('@/features/dataTable/components/DataTableDocument')).DataTableDocument,
  ),
}))

const RagdollAssetDocument = lazy(async () => ({
  default: byPath(
    (await import('@/features/physics/components/RagdollAssetDocument')).RagdollAssetDocument,
  ),
}))
const HlodLayerDocument = lazy(async () => ({
  default: byPath((await import('@/features/hlod/HlodLayerDocument')).HlodLayerDocument),
}))

const AudioDocument = lazy(async () => ({
  default: byPath((await import('@/features/audio/components/AudioDocument')).AudioDocument),
}))

const ModelSceneDocument = lazy(async () => ({
  default: byPath((await import('@/features/model/ModelSceneDocument')).ModelSceneDocument),
}))

const AvatarDocument = lazy(async () => ({
  default: byPath((await import('@/features/avatar/AvatarDocument')).AvatarDocument),
}))

const SequenceView = lazy(async () => ({
  default: (await import('@/features/sequenceEditor/components/SequenceView')).SequenceView,
}))

type DocumentPanel = FC<IDockviewPanelProps<DocumentParams>>

/**
 * A document ported from ADS as it is, which ADS's shell hands its path alone (`{ path }`, the
 * file views of `documents.tsx`): the panel's params are read here, once, for all of them.
 */
function byPath(Document: FC<{ path: string }>): DocumentPanel {
  return ({ params }) => <Document path={params.path} />
}

/**
 * Every document is opened the same way: the tab checks its document still exists, then renders;
 * one that throws shows the panel's failure, or what `Boundary` shows where its kind says more.
 *
 * The press brings the panel forward — Dockview activates a group off FOCUS, and a viewport is a
 * canvas a click does not always focus. In capture, because the engines below stop the
 * propagation of their own pointer gestures.
 */
function panelFor(
  Document: DocumentPanel,
  Boundary: ComponentType<{ children: ReactNode }> = ErrorBoundary,
): DocumentPanel {
  return props => (
    // Outside the boundary, so a document that threw is still a panel one can bring forward.
    <div
      className="size-full"
      onPointerDownCapture={() => {
        if (!props.api.isActive) props.api.setActive()
      }}
    >
      {/* Above the `Suspense` of the guard: a rejected `lazy()` import is an error, not a
          fallback — the tab stays closable. */}
      <Boundary>
        <DocumentsGuard id={props.api.id}>{() => <Document {...props} />}</DocumentsGuard>
      </Boundary>
    </div>
  )
}

/**
 * A picture the editor paints — a `.hdr` or `.exr` sky among them — opens in the image editor; a
 * film or a KTX2 is only shown.
 */
function ImagePanel(props: IDockviewPanelProps<DocumentParams>) {
  const { path } = props.params
  return isPaintedPicture(path) ? <ImageEditor path={path} /> : <ImageDocument {...props} />
}

/** Document components handed to Dockview, keyed by `DocumentKind`. */
const DOCUMENT_COMPONENTS: Record<DocumentKind, DocumentPanel> = {
  // A level document that threw says its view failed, so what waits for it stops, and writes why
  // in the Output Log; its panel only says it failed.
  level: panelFor(LevelDocument, SceneTabBoundary),
  code: panelFor(CodeDocument),
  image: panelFor(ImagePanel),
  gui: panelFor(GuiDocument),
  inputMap: panelFor(InputMapDocument),
  animationGraph: panelFor(AnimationGraphDocument),
  levelSequence: panelFor(SequenceView),
  material: panelFor(MaterialDocument),
  particleSystem: panelFor(ParticleSystemDocument),
  dataTable: panelFor(DataTableDocument),
  skybox: panelFor(SkyboxDocument),
  hlodLayer: panelFor(HlodLayerDocument),
  ragdollAsset: panelFor(RagdollAssetDocument),
  audio: panelFor(AudioDocument),
  model: panelFor(ModelSceneDocument),
  avatar: panelFor(AvatarDocument),
}

/** A file that fell beside the tabs: filed where the drop asked, and left alone. */
const fileDropped = (): void => undefined

const onReady = (event: DockviewReadyEvent): void => setDocumentsApi(event.api)

/** The centre: document tabs. The level tab follows the open level. */
export function DocumentArea() {
  const path = useLevelStore(scenePathOf)
  const dock = useRef<HTMLDivElement>(null)
  // Laid out again as the panels round it are declared or put away (`useDockWithSize`).
  useDockWithSize(dock, useArrangement())
  useLoneTabGestures(dock)
  // The document edited is the front tab's: the scene's, a model's open as a scene, an avatar's.
  useEffect(followFrontTab, [])

  useEffect(() => {
    if (path) openDocument('level', path, fileTitleOf(path))
  }, [path])

  // The tabs of the last visit, once its level is open: a sequence's view draws its world.
  const projectId = useProjectStore(state => state.project?.id ?? null)
  useEffect(() => {
    if (projectId && path) void reopenDocuments(projectId)
  }, [projectId, path])

  /**
   * The FALLBACK of every drop, as in ADS: a target that handles a drop consumes it, so anything
   * still reaching this one is a drop nobody wanted — the empty middle, a document that refuses
   * the kind. It opens the file, as the Content Browser's double-click does.
   */
  return (
    <AssetDropTarget
      accepts={OPENABLE}
      onDrop={asset => void openEntry({ path: asset.id, asset: asset.type })}
      // A FILE of the disk dropped here is filed and nothing more: copying is not opening.
      onFiles={fileDropped}
      // No frame: this surface is the whole middle of the window, so outlining it says nothing
      // the user cannot already see. The pointer's own "+" carries the answer.
      outlined={false}
      className="size-full"
    >
      <DockviewReact
        ref={dock}
        components={DOCUMENT_COMPONENTS}
        // Every tab, not a per-panel choice: closing a document has to ask about unsaved work
        // whichever kind it is.
        defaultTabComponent={DocumentTab}
        // Dockview's own overflow dropdown, off: it mounts outside `.dv-dockview`, where the
        // studio's tokens are scoped, so it drew in the library's default navy.
        disableTabsOverflowList
        // Wholly inside the centre: pushed under the header, a floating tab lost the bar it is moved
        // by, and could never be brought back.
        floatingGroupBounds="boundedWithinViewport"
        // Its tab row is its header, moved by the row's empty space: no blank bar above the tabs.
        floatingGroupDragHandle="tabbar"
        rightHeaderActionsComponent={DocumentOverflow}
        watermarkComponent={DocumentsIdle}
        onReady={onReady}
      />
    </AssetDropTarget>
  )
}
