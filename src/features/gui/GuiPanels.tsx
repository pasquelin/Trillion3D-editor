import { Details } from '@/features/details/Details'
import { SpawnDetails } from '@/features/details/SpawnDetails'
import { DetailsSearchFrame } from '@/features/details/DetailsSearchFrame'
import { FoliageDetails, useFoliageDetails } from '@/features/foliage/FoliageDetails'
import { LandscapeDetails, useLandscapeDetails } from '@/features/landscape/LandscapeDetails'
import { MaterialDetails } from '@/features/material/components/MaterialDetails'
import { DataTableDetails } from '@/features/dataTable/components/DataTableDetails'
import { ParticleDetails } from '@/features/particles/components/ParticleDetails'
import { RagdollAssetDetails } from '@/features/physics/components/RagdollAssetDetails'
import { SkyboxDetails } from '@/features/skybox/components/SkyboxDetails'
import {
  SequenceDetails,
  useSequenceDetails,
} from '@/features/sequenceEditor/components/SequenceDetails'
import { usePickedSpawn } from '@/features/sequenceEditor/pickedSpawn'
import { useStageInFront } from '@/features/sequenceEditor/workingScene'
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
import { MotionDetails } from '@/features/character/components/MotionDetails'
import { SceneNotOpen } from '@/features/document/SceneDocumentTab'
import {
  useSceneOpening,
  type SceneDocument,
  type SceneOpening,
} from '@/features/document/sceneDocument'
import { modelScenes } from '@/features/model/modelScene'
import { avatarScenes } from '@/features/avatar/avatarScene'
import { GuiDetails } from './GuiDetails'
import { GuiOutliner } from './GuiOutliner'

/** The files a tab opens as a scene, by kind: every kind (`satisfies`), so none is left out. */
const SCENES = { model: modelScenes, avatar: avatarScenes } satisfies Record<
  SceneDocument['kind'],
  SceneDocument
>

const isSceneKind = (kind: DocumentKind | undefined): kind is SceneDocument['kind'] =>
  kind !== undefined && kind in SCENES

/** A scene's tab in front whose file is not open: read still, or refused. */
type SceneWaiting = { kind: SceneDocument['kind']; opening: Exclude<SceneOpening, 'open'> }

/** The tab in front whose file opens as a scene not open yet, so the panels show nothing of the
 *  scene behind it; null otherwise. */
function useSceneWaiting(): SceneWaiting | null {
  // A scene's tab only: a switch between two others leaves the panels as they are.
  const front = useFrontDocument(state =>
    isSceneKind(documentIdParts(state.id)?.kind) ? state.id : null,
  )
  const parts = documentIdParts(front)
  const kind = parts?.kind
  const sceneKind = isSceneKind(kind) ? kind : null
  const path = parts?.path ?? null
  const opening = useSceneOpening(sceneKind && path !== null ? SCENES[sceneKind].keyOf(path) : null)
  return sceneKind && opening !== null && opening !== 'open' ? { kind: sceneKind, opening } : null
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
  const gui = useFrontPath('gui')
  // A material's tab in front: its properties, parameters and picked node.
  const material = useFrontPath('material')
  // A particle system's tab in front: its emitters, its parameters and the picked emitter's stack.
  const particles = useFrontPath('particleSystem')
  // A ragdoll asset's tab in front: its parts and the picked one's body and joint.
  const ragdollAsset = useFrontPath('ragdollAsset')
  // A sky's tab in front: how it is looked at, its source, its sun, its grading.
  const skybox = useFrontPath('skybox')
  // A data table's tab in front: the picked row and the columns.
  const dataTable = useFrontPath('dataTable')
  // A model or an avatar not open — read still, or refused — has no details of its own, and shows
  // no one else's.
  const waiting = useSceneWaiting()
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
  // A sequence's tab in front: its settings and what its band has picked, over the actor picked —
  // one it carries itself, edited on its template, or one selected in the scene it shows, whose
  // edits Auto Key keys. On its own stage, never the scene's: its actors are not in that world.
  const sequence = useSequenceDetails()
  const stage = useStageInFront()
  const spawn = usePickedSpawn(sequence)
  if (sequence)
    return (
      <Details
        alone={stage || spawn !== null}
        above={
          <>
            <SequenceDetails key={sequence} path={sequence} />
            {spawn && <SpawnDetails path={sequence} actor={spawn} />}
          </>
        }
      />
    )
  // A model's Animation mode: how the motion shown is adapted, alone — a motion poses the bones,
  // whose rest pose is the Skeleton mode's to edit.
  if (animating && model)
    return <Details alone above={<MotionDetails key={model} path={model} />} />
  if (waiting !== null) return <SceneNotOpen kind={waiting.kind} opening={waiting.opening} />
  // The actor's and the scene's face wear the frame themselves: an actor offers favourites.
  const face = gui ? (
    <GuiDetails key={gui} documentId={gui} />
  ) : material ? (
    <MaterialDetails key={material} path={material} />
  ) : particles ? (
    <ParticleDetails key={particles} path={particles} />
  ) : ragdollAsset ? (
    <RagdollAssetDetails key={ragdollAsset} path={ragdollAsset} />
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
