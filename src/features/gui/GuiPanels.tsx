import { useTranslation } from 'react-i18next'
import { EmptyState } from '@/components/EmptyState'
import { KIND_ICON } from '@/features/content/kindStyle'
import { Details } from '@/features/details/Details'
import { DetailsSearchFrame } from '@/features/details/DetailsSearchFrame'
import { FoliageDetails, useFoliageDetails } from '@/features/foliage/FoliageDetails'
import { LandscapeDetails, useLandscapeDetails } from '@/features/landscape/LandscapeDetails'
import { MaterialDetails } from '@/features/material/components/MaterialDetails'
import { DataTableDetails } from '@/features/dataTable/components/DataTableDetails'
import { ParticleDetails } from '@/features/particles/components/ParticleDetails'
import { PhysicsAssetDetails } from '@/features/physics/components/PhysicsAssetDetails'
import { SkyboxDetails } from '@/features/skybox/components/SkyboxDetails'
import {
  SequenceDetails,
  useSequenceDetails,
} from '@/features/sequencer/components/SequenceDetails'
import {
  documentIdParts,
  useFrontDocument,
  useFrontPath,
  type DocumentKind,
} from '@/features/shell/documents'
import { ImageDetails } from '@/features/image/components/ImageDetails'
import { useFrontPicture } from '@/features/image/components/frontPicture'
import { Outliner } from '@/features/outliner/Outliner'
import { OutlinerActions } from '@/features/outliner/OutlinerActions'
import { useEditorStore } from '@/stores/editor'
import { documentIn, useLevelStore } from '@/stores/level'
import { MotionDetails } from '@/features/character/components/MotionDetails'
import { SCENE_DOCUMENT_SAID } from '@/features/document/SceneDocumentTab'
import type { SceneDocument } from '@/features/document/sceneDocument'
import { levelDocumentOfTab } from '@/features/viewport/frontDocument'
import { GuiDetails } from './GuiDetails'
import { GuiOutliner } from './GuiOutliner'

const isSceneKind = (kind: DocumentKind | undefined): kind is SceneDocument['kind'] =>
  kind === 'model' || kind === 'pawn'

/** The kind of the tab in front whose file opens as a scene not open yet — read still —, so the
 *  panels show nothing of the scene behind it; null otherwise. */
function useSceneWaiting(): SceneDocument['kind'] | null {
  // A scene's tab only: a switch between two others leaves the panels as they are.
  const front = useFrontDocument(state =>
    isSceneKind(documentIdParts(state.id)?.kind) ? state.id : null,
  )
  const kind = documentIdParts(front)?.kind
  // The tab's level document as the viewport edits it (`levelDocumentOfTab`).
  const key = levelDocumentOfTab(front)
  return useLevelStore(state =>
    isSceneKind(kind) && key !== null && documentIn(state, key) === null ? kind : null,
  )
}

/**
 * The Outliner and the Details panel answer for the document in front: the actors of the level —
 * the scene, or a model open as one —, or the tree and the properties of the interface whose tab
 * is up (ADS's `GuiTree` dock tool).
 */
export function OutlinerPanel() {
  const gui = useFrontPath('gui')
  const waiting = useSceneWaiting()
  // `key`: the tree's fold state opens on the root's id, which differs per interface.
  if (gui) return <GuiOutliner key={gui} documentId={gui} />
  return waiting !== null ? null : <Outliner />
}

/** The level's folder and fold buttons; nothing while an interface is in front. */
export function OutlinerPanelActions() {
  return useFrontPath('gui') ? null : <OutlinerActions />
}

export function DetailsPanel() {
  const { t } = useTranslation()
  const gui = useFrontPath('gui')
  // A material's tab in front: its properties, parameters and picked node.
  const material = useFrontPath('material')
  // A particle system's tab in front: its emitters, its parameters and the picked emitter's stack.
  const particles = useFrontPath('particleSystem')
  // A physics asset's tab in front: its parts and the picked one's body and joint.
  const physics = useFrontPath('physicsAsset')
  // A sky's tab in front: how it is looked at, its source, its sun, its grading.
  const skybox = useFrontPath('skybox')
  // A data table's tab in front: the picked row and the columns.
  const dataTable = useFrontPath('dataTable')
  // A model or a pawn still read has no details of its own, and shows no one else's.
  const reading = useSceneWaiting()
  const model = useFrontPath('model')
  const animating = useEditorStore(state => state.mode === 'animation')
  // A picture's tab in front: the picture, then its armed layer.
  const picture = useFrontPicture()
  // In Landscape mode the armed world layer is the selection the Details show.
  const landscape = useEditorStore(state => state.mode === 'landscape')
  const layer = useLandscapeDetails()
  // In Foliage mode, the palette's current type or volume.
  const foliage = useEditorStore(state => state.mode === 'foliage')
  const foliageShown = useFoliageDetails()
  // A sequence's tab in front: its settings and what its band has picked, over the selected actor.
  // The scene's panels stay offered with it, and Auto Key keys what Details edits on that actor.
  const sequence = useSequenceDetails()
  if (sequence) return <Details above={<SequenceDetails key={sequence} path={sequence} />} />
  // A model's Animation mode: how the motion shown is adapted, alone — a motion poses the bones,
  // whose rest pose is the Skeleton mode's to edit.
  if (animating && model)
    return <Details alone above={<MotionDetails key={model} path={model} />} />
  if (reading !== null)
    return (
      <EmptyState icon={KIND_ICON[reading]} message={t(SCENE_DOCUMENT_SAID[reading].reading)} />
    )
  // The actor's and the scene's face wear the frame themselves: an actor offers favourites.
  const face = gui ? (
    <GuiDetails key={gui} documentId={gui} />
  ) : material ? (
    <MaterialDetails key={material} path={material} />
  ) : particles ? (
    <ParticleDetails key={particles} path={particles} />
  ) : physics ? (
    <PhysicsAssetDetails key={physics} path={physics} />
  ) : skybox ? (
    <SkyboxDetails key={skybox} path={skybox} />
  ) : dataTable ? (
    <DataTableDetails key={dataTable} path={dataTable} />
  ) : picture ? (
    <ImageDetails key={picture} path={picture} />
  ) : foliage && foliageShown ? (
    <FoliageDetails />
  ) : landscape && layer ? (
    <LandscapeDetails />
  ) : null
  return face ? <DetailsSearchFrame>{face}</DetailsSearchFrame> : <Details />
}
