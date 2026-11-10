import { DockviewReact, type DockviewReadyEvent, type IDockviewPanelProps } from 'dockview-react'
import { lazy, useEffect, useRef, type FC } from 'react'
import { AssetDropTarget } from '@/components/AssetDropTarget'
import { ErrorBoundary } from '@/components/ErrorBoundary'
import { openEntry } from '@/features/content/contentCommands'
import { OPENABLE } from '@/features/document/documentKinds'
import { isPaintedPicture } from '@/model/project'
import { LevelDocument } from '@/features/viewport/LevelDocument'
import { followFrontTab } from '@/features/model/modelScene'
import { isDocumentDirty, SCENE_DOCUMENT, scenePathOf, useLevelStore } from '@/stores/level'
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
  markDocumentModified,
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

const PhysicsAssetDocument = lazy(async () => ({
  default: byPath(
    (await import('@/features/physics/components/PhysicsAssetDocument')).PhysicsAssetDocument,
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

const PawnDocument = lazy(async () => ({
  default: byPath((await import('@/features/pawn/PawnDocument')).PawnDocument),
}))

const CharacterDocument = lazy(async () => ({
  default: byPath(
    (await import('@/features/character/components/CharacterDocument')).CharacterDocument,
  ),
}))
const SequenceDocument = lazy(async () => ({
  default: byPath(
    (await import('@/features/sequencer/components/SequenceDocument')).SequenceDocument,
  ),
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
 * Every document is opened the same way: the tab checks its document still exists, then renders.
 *
 * The press brings the panel forward — Dockview activates a group off FOCUS, and a viewport is a
 * canvas a click does not always focus. In capture, because the engines below stop the
 * propagation of their own pointer gestures.
 */
function panelFor(Document: DocumentPanel): DocumentPanel {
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
      <ErrorBoundary>
        <DocumentsGuard id={props.api.id}>{() => <Document {...props} />}</DocumentsGuard>
      </ErrorBoundary>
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
  level: panelFor(LevelDocument),
  code: panelFor(CodeDocument),
  image: panelFor(ImagePanel),
  gui: panelFor(GuiDocument),
  inputMap: panelFor(InputMapDocument),
  animationGraph: panelFor(AnimationGraphDocument),
  levelSequence: panelFor(SequenceDocument),
  material: panelFor(MaterialDocument),
  particleSystem: panelFor(ParticleSystemDocument),
  dataTable: panelFor(DataTableDocument),
  skybox: panelFor(SkyboxDocument),
  hlodLayer: panelFor(HlodLayerDocument),
  physicsAsset: panelFor(PhysicsAssetDocument),
  audio: panelFor(AudioDocument),
  character: panelFor(CharacterDocument),
  model: panelFor(ModelSceneDocument),
  pawn: panelFor(PawnDocument),
}

/** A file that fell beside the tabs: filed where the drop asked, and left alone. */
const fileDropped = (): void => undefined

const onReady = (event: DockviewReadyEvent): void => setDocumentsApi(event.api)

/** The centre: document tabs. The level tab follows the open level. */
export function DocumentArea() {
  const path = useLevelStore(scenePathOf)
  // The scene's own, edited or waiting behind a model open as a scene.
  const dirty = useLevelStore(state => isDocumentDirty(state, SCENE_DOCUMENT))
  const dock = useRef<HTMLDivElement>(null)
  useDockWithSize(dock)
  useLoneTabGestures(dock)
  // The document edited is the front tab's: the scene's, a model's open as a scene, a pawn's.
  useEffect(followFrontTab, [])

  useEffect(() => {
    if (path) openDocument('level', path, fileTitleOf(path))
  }, [path])
  useEffect(() => {
    if (path) markDocumentModified('level', path, dirty)
  }, [path, dirty])

  // The tabs of the last visit, once its level is open: a sequence docks under it again.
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
