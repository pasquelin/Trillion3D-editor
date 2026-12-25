import { useSyncExternalStore } from 'react'
import { useTranslation } from 'react-i18next'
import { MODELS, AVATARS, type AssetType } from '@shared/domain/asset'
import { AssetField } from '@/components/AssetField/AssetField'
import { COMPILED_MODELS, type AssetListing } from '@/hooks/useProjectAssets'
import { gameModeOf } from '@/model/gameMode'
import { isAvatarPath } from '@/model/avatar'
import { isIesPath, takesIesProfile, takesSourceTexture } from '@/model/engineFields'
import { useOpenGameMode } from '@/stores/project'
import { cineLoaded, onCineLoaded } from '@/engine/loadEngine'
import { useModuleOn, useProjectModules } from '@/engine/openProjectModules'
import { actorBuilt } from '@/model/animationModule'
import { moduleOfField, moduleOfKind } from '@/model/kindModules'
import { DescriptorSection } from '@/components/DescriptorSection'
import { sameValues } from '@/helpers/objects'
import { MATERIAL_WORDS } from '@/features/settings/fieldWords'
import { PropertySection } from '@/components/PropertySection'
import { SelectField } from '@/components/SelectField'
import { TextField } from '@/components/TextField'
import { ToggleField } from '@/components/ToggleField'
import { act } from '@/core/actions/registry'
import { HINT_LEFT } from '@/helpers/tooltip'
import { PHYSICS, SIX_DOF_AXES, type Actor, type ActorOf } from '@/model/level'
import { actorById } from '@/model/hierarchy'
import { playerStartOf } from '@/model/playerStart'
import { isSceneOnly } from '@/model/sequence'
import { kindOf, kindReads, slotsOf } from '@/runtime/materialParams'
import { editsModel, editsModelFile, useLevelStore } from '@/stores/level'
import type { FieldValue, PropertyField, PropertySpec } from '@shared/domain/propertySpec'
import { FogSphereSection } from './FogSphereSection'
import { entersPartition } from '@/features/level/partitionRule'
import { ActorPartitionSection } from './ActorPartitionSection'
import { ChangeSceneSection } from './ChangeSceneSection'
import { CollisionSection } from './CollisionSection'
import { EngineFields } from './EngineSections'
import { fieldKeys } from '@/features/sequenceEditor/components/FieldKeyButton'
import { LightGroupsRow } from './LightGroupsRow'
import { BodyCapsuleSections, ArmCameraSections } from './AvatarPartSections'
import { CameraRailSections } from './CameraRailSection'
import { CameraCraneSections } from './CameraCraneSection'
import { CameraLensSections } from './CameraLensSections'
import { MachineRow, MachineSections } from './MachineSections'
import { Vec3Field } from '@/components/rows'
import { ParticleEffectSection } from './ParticleEffectSection'
import { ModelAnimationSection } from '@/features/character/components/ModelAnimationSection'
import { ModelRagdollSection } from '@/features/ragdoll/components/ModelRagdollSection'
import { CameraPostSection } from '@/features/camera/components/CameraPostSection'
import { AmbientSoundSection, AudioVolumeSection } from './AmbientSoundSection'
import { SequencePlayerSections } from './SequencePlayerSection'
import { PictureField } from './PictureField'
import { CubeCaptureSection } from './CubeCaptureSection'
import { PlanarReflectionSections } from './PlanarReflectionSection'
import { TexturesSection } from './TexturesSection'
import { WaterExclusionSections } from './WaterExclusionSection'
import { WaterSections } from './WaterSection'
import {
  cameraFields,
  geometryFields,
  lightFields,
  materialFields,
  materialWaitsOn,
  materialValue,
  constraintFields,
  constraintValue,
  jointReads,
  physicalFields,
  placementFields,
  triggerFields,
} from './propertyFields'
import { EDIT_GESTURE } from '@/core/gesture'
import { MaterialSlotSection } from '@/features/material/components/MaterialSlotSection'
import { useActorChoices } from './actorChoices'
import {
  sharedFields,
  useCommonFields,
  useDetailsTargets,
  useDiffer,
  useKindPeers,
  usePatch,
  useSpawned,
} from './detailsTargets'

/**
 * The gameplay sections the studio carries as components (its `RigidBody`, `Collider` and
 * `Trigger`) and the editor carries on the actor itself: drawn right under the components, where
 * the studio shows them.
 */
export function GameplaySections({ actor }: { actor: Actor }) {
  // A mesh's body, its machine and its collision act in the simulation alone.
  const physics = useModuleOn('physics')
  if (actor.kind === 'mesh')
    return physics ? (
      <>
        <PhysicsSection actor={actor} />
        {actor.physics === 'dynamic' && <MachineSections actor={actor} />}
        <CollisionSection actor={actor} />
      </>
    ) : null
  if (actor.kind === 'trigger')
    return (
      <>
        <TriggerSection actor={actor} />
        <ChangeSceneSection actor={actor} />
      </>
    )
  return null
}

/**
 * What the actor draws and how — the studio's descriptor sections, in its order. A Level
 * Sequence's own actor (`useSpawned`) is in no scene: no partition, and of its kind what its
 * template holds alone.
 */
export function DrawingSections({ actor }: { actor: Actor }) {
  const model = useLevelStore(editsModel)
  const spawned = useSpawned(actor)
  return (
    <>
      <KindDrawingSections actor={actor} spawned={spawned} />
      {/* A model's part is cut into cells and stand-ins with the scene it is placed in. */}
      {!model && !spawned && entersPartition(actor) && <ActorPartitionSection actor={actor} />}
    </>
  )
}

function KindDrawingSections({ actor, spawned }: { actor: Actor; spawned: boolean }) {
  // A kind of a module the project switched off (`moduleOfKind`): kept in the scene, with nothing
  // to set while it does nothing.
  const kindOn = useModuleOn(moduleOfKind(actor.kind))
  // A skeleton simulated: the physics' alone.
  const ragdolls = useModuleOn('physics')
  // What a model plays and a camera's lens: the animation's, as their fields are (`moduleOfField`).
  const animated = useModuleOn(moduleOfField('animation'))
  const lensed = useModuleOn(moduleOfField('cine'))
  // What only a scene holds — its player starts, joints, audio volumes, sequence players —: none of
  // a sequence's own actor, though an older file or `levelSequence.set` may carry one.
  if ((spawned && isSceneOnly(actor.kind)) || !kindOn) return null
  switch (actor.kind) {
    case 'mesh':
      return <MeshSections actor={actor} />
    case 'model':
      return (
        <>
          <ModelSection actor={actor} />
          {/* Its animation and its ragdoll are written on a scene's actor. */}
          {!spawned && animated && <ModelAnimationSection actor={actor} />}
          {!spawned && ragdolls && <ModelRagdollSection actor={actor} />}
        </>
      )
    case 'camera':
      return (
        <>
          <CameraSection actor={actor} />
          {/* A lens and a focus are a perspective's: an orthographic view has no field to give. */}
          {lensed && (actor.projection ?? 'perspective') === 'perspective' && (
            <CameraLensSections actor={actor} />
          )}
          {/* Its post-process is written on a scene's actor. */}
          {!spawned && <CameraPostSection actor={actor} />}
        </>
      )
    case 'light':
      return (
        <>
          <LightSection actor={actor} />
          <LightPatternSection actor={actor} />
        </>
      )
    case 'playerStart':
      return <PlayerStartSection actor={actor} />
    case 'armCamera':
      return <ArmCameraSections actor={actor} />
    case 'cameraRail':
      return <CameraRailSections actor={actor} />
    case 'cameraCrane':
      return <CameraCraneSections actor={actor} />
    case 'bodyCapsule':
      return <BodyCapsuleSections actor={actor} />
    case 'constraint':
      return <ConstraintSection actor={actor} />
    case 'particleEffect':
      return <ParticleEffectSection actor={actor} />
    case 'ambientSound':
      return <AmbientSoundSection actor={actor} />
    case 'audioVolume':
      return <AudioVolumeSection actor={actor} />
    case 'fogSphere':
      return <FogSphereSection actor={actor} />
    case 'planarReflection':
      return <PlanarReflectionSections actor={actor} />
    case 'cubeCapture':
      return <CubeCaptureSection actor={actor} />
    case 'water':
      return <WaterSections actor={actor} />
    case 'waterExclusion':
      return <WaterExclusionSections actor={actor} />
    case 'sequencePlayer':
      return <SequencePlayerSections actor={actor} />
    default:
      return null
  }
}

function MeshSections({ actor }: { actor: ActorOf<'mesh'> }) {
  const { t } = useTranslation()
  // A part of a model wears the model's own material, its maps on the file's coordinates: no
  // material file, no placement of the maps.
  const model = useLevelStore(editsModelFile)
  const patch = usePatch(actor)
  const material = actor.material
  const kind = kindOf(material)
  const peers = useKindPeers(actor)
  const setMaterial = (name: string, value: FieldValue | null) =>
    patch({ material: { [name]: value === null ? undefined : materialValue(name, value) } })
  const setMaterials = (values: Record<string, FieldValue>) =>
    patch({
      material: Object.fromEntries(
        Object.entries(values).map(([name, value]) => [name, materialValue(name, value)]),
      ),
    })
  // Only the slots the kind reads (`materialParams.ts`).
  const read = slotsOf(kind)
  return (
    <>
      {/* A part of a model draws its own geometry: the shape's sizes would change nothing. */}
      {!actor.geometry && (
        <DescriptorSection
          title={t('inspector.geometry')}
          scId="geometry"
          fields={sharedFields(actor, peers, geometryFields)}
          onChange={(name, value) => patch({ size: { [name]: value } })}
          onPatch={values => patch({ size: values })}
        />
      )}
      {!model && <MaterialSlotSection actor={actor} />}
      {/* Worn from a file, the mesh's own material draws nothing: it waits underneath. */}
      {!actor.materialFile && (
        <DescriptorSection
          title={t('inspector.material')}
          scId="material"
          fields={sharedFields(actor, peers, one => materialFields(one.material))}
          engineWords={MATERIAL_WORDS}
          onChange={setMaterial}
          onPatch={setMaterials}
          actionFor={fieldKeys.material}
        />
      )}
      {!actor.materialFile && kindReads(kind).physical && (
        <DescriptorSection
          title={t('details.materialPhysical')}
          scId="material.physical"
          fields={sharedFields(actor, peers, one => physicalFields(one.material))}
          engineWords={MATERIAL_WORDS}
          onChange={setMaterial}
          onPatch={setMaterials}
          actionFor={fieldKeys.material}
        />
      )}
      {!actor.materialFile && (
        <TexturesSection
          scope="material"
          slots={read}
          value={slot => material[slot] ?? null}
          mixed={slot =>
            peers.some(peer => (peer.material[slot] ?? null) !== (material[slot] ?? null))
          }
          onChange={setMaterial}
          // The first actor decides, as it does for the rows above (`commonFields`).
          waits={slot => materialWaitsOn(material, slot)}
        />
      )}
      {/* A kind that reads no map has nothing to place. */}
      {!model && !actor.materialFile && read.length > 0 && (
        <DescriptorSection
          title={t('inspector.placement')}
          scId="material.placement"
          fields={sharedFields(actor, peers, one => placementFields(one.material))}
          onChange={setMaterial}
          onPatch={setMaterials}
        />
      )}
    </>
  )
}

/** The studio's `RigidBody` (« Physique »), as the actor's own body type and mass. */
function PhysicsSection({ actor }: { actor: ActorOf<'mesh'> }) {
  const { t } = useTranslation()
  const patch = usePatch(actor)
  const fields = useCommonFields(actor, physicsFields)
  return (
    <DescriptorSection
      title={t('inspector.physics')}
      scId="physics"
      fields={fields}
      onChange={(name, value) => patch({ [name]: value })}
      onClear={name => patch({ [name]: undefined })}
      onPatch={patch}
    >
      {actor.physics === 'dynamic' && <MachineRow actor={actor} />}
      <EngineFields actor={actor} place="physics" />
    </DescriptorSection>
  )
}

const MASS: PropertySpec = { control: 'number', min: 0.01, step: 0.5 }

function physicsFields(actor: ActorOf<'mesh'>): PropertyField[] {
  const kind: PropertyField = {
    name: 'physics',
    value: actor.physics,
    spec: { control: 'choice', options: PHYSICS, labelPrefix: 'inspector.physicsTypes.' },
  }
  // A mass only weighs on a body the simulation moves.
  if (actor.physics !== 'dynamic') return [kind]
  // No mass named is a state of its own (the engine works it out from the density): it reads
  // empty, and its reset unsets it instead of writing 1.
  const mass: PropertyField = {
    name: 'mass',
    value: actor.mass ?? 1,
    spec: MASS,
    optional: true,
    ...(actor.mass === undefined ? { unset: true } : undefined),
  }
  return [kind, mass]
}

/** The studio's `Trigger` (« Détecteur »): its box, which the studio takes from a `Collider`. */
function TriggerSection({ actor }: { actor: ActorOf<'trigger'> }) {
  const { t } = useTranslation()
  const patch = usePatch(actor)
  const fields = useCommonFields(actor, triggerFields)
  return (
    <DescriptorSection
      title={t('inspector.trigger')}
      scId="trigger"
      fields={fields}
      onChange={(name, value) => patch({ [name]: value })}
      onPatch={patch}
    />
  )
}

/** A compiled model: the manifest it draws, picked as the model it stands for. */
function ModelSection({ actor }: { actor: ActorOf<'model'> }) {
  const { t } = useTranslation()
  const patch = usePatch(actor)
  const mixed = useKindPeers(actor).some(peer => peer.source !== actor.source)
  return (
    <PropertySection title={t('inspector.model')} scId="model">
      <AssetField
        label={t('inspector.fields.source')}
        hint={HINT_LEFT(t('inspector.fieldHints.source'))}
        scId="model.source"
        value={mixed ? null : actor.source || null}
        unnamedLabel={mixed ? t('details.multipleValues') : undefined}
        accepts={MODELS}
        only={COMPILED_MODELS}
        clearable={false}
        onChange={source => source !== null && patch({ source })}
      />
    </PropertySection>
  )
}

function CameraSection({ actor }: { actor: ActorOf<'camera'> }) {
  const { t } = useTranslation()
  const patch = usePatch(actor)
  // Its field as the worlds draw it: by its lens only while the animation is on (`actorBuilt`).
  const modules = useProjectModules()
  // Its lens is read through the film camera, fetched apart: read again once it is in.
  useSyncExternalStore(onCineLoaded, cineLoaded)
  const fields = useCommonFields(actor, one => cameraFields(actorBuilt(one, modules)))
  return (
    <DescriptorSection
      title={t('inspector.camera')}
      scId="camera"
      fields={fields}
      onChange={(name, value) => patch({ [name]: value })}
      onPatch={patch}
      actionFor={fieldKeys.camera}
    />
  )
}

/** What the IES row lists: the project's IES files, which it files as `other`. */
const IES_FILES: readonly AssetType[] = ['other']
const IES_LISTING: AssetListing = { key: 'ies', keep: isIesPath }

function LightSection({ actor }: { actor: ActorOf<'light'> }) {
  const { t } = useTranslation()
  const patch = usePatch(actor)
  const fields = useCommonFields(actor, lightFields)
  return (
    <DescriptorSection
      title={t('inspector.light')}
      scId="light"
      fields={fields}
      onChange={(name, value) => patch({ [name]: value })}
      onPatch={patch}
      actionFor={fieldKeys.light}
    >
      {takesIesProfile(actor.light) && (
        <AssetField
          label={t('inspector.fields.iesProfile')}
          hint={HINT_LEFT(t('inspector.fieldHints.iesProfile'))}
          scId="light.iesProfile"
          value={actor.iesProfile ?? null}
          accepts={IES_FILES}
          only={IES_LISTING}
          onChange={path => patch({ iesProfile: path })}
        />
      )}
      {takesSourceTexture(actor.light) && (
        <PictureField
          label={t('inspector.fields.sourceTexture')}
          hint={t('inspector.fieldHints.sourceTexture')}
          value={actor.sourceTexture ?? null}
          scId="light.sourceTexture"
          onChange={path => patch({ sourceTexture: path })}
        />
      )}
      <EngineFields actor={actor} place="light" />
      {actor.light !== 'ambient' && actor.light !== 'hemisphere' && (
        <LightGroupsRow actor={actor} />
      )}
    </DescriptorSection>
  )
}

/** The light pattern's default scale, 1024 cm a tile, in metres. */
const LIGHT_PATTERN_SCALE: [number, number, number] = [10.24, 10.24, 10.24]

/** The light pattern, from an image: what the light's colour is multiplied by, projected. */
function LightPatternSection({ actor }: { actor: ActorOf<'light'> }) {
  const { t } = useTranslation()
  const patch = usePatch(actor)
  // An ambient or sky light projects nothing.
  if (actor.light === 'ambient' || actor.light === 'hemisphere') return null
  return (
    <PropertySection
      title={t('details.lightPattern')}
      scId="lightPattern"
      defaultOpen={Boolean(actor.lightPattern)}
    >
      <PictureField
        label={t('inspector.fields.lightPattern')}
        hint={t('inspector.fieldHints.lightPattern')}
        value={actor.lightPattern ?? null}
        scId="lightPattern.image"
        onChange={path => patch({ lightPattern: path ?? undefined })}
      />
      <Vec3Field
        label={t('inspector.fields.lightPatternScale')}
        hint={t('inspector.fieldHints.lightPatternScale')}
        blocked={actor.lightPattern ? undefined : t('details.needs.say.lightPattern')}
        value={actor.lightPatternScale ?? LIGHT_PATTERN_SCALE}
        defaults={LIGHT_PATTERN_SCALE}
        scId="lightPattern.scale"
        onChange={lightPatternScale => patch({ lightPatternScale })}
      />
      <EngineFields actor={actor} place="lightPattern" />
    </PropertySection>
  )
}

/** The empty choice of the second body: the world itself. */
const WORLD = ''

/**
 * The physics constraint: the two bodies (the second the world when none), then what the joint
 * reads — limits, spring, motor, break — by its kind.
 */
function ConstraintSection({ actor }: { actor: ActorOf<'constraint'> }) {
  const { t } = useTranslation()
  const bodies = useActorChoices(isBody)
  const patch = usePatch(actor)
  const fields = useCommonFields(actor, constraintFields)
  const differ = useDiffer(actor)
  const choices = (empty: string) => [{ value: WORLD, label: empty }, ...bodies]
  const reads = jointReads(actor.joint)
  return (
    <DescriptorSection
      title={t('inspector.constraint')}
      scId="constraint"
      fields={fields}
      onChange={(name, value) => patch({ [name]: constraintValue(name, value) })}
      onPatch={values =>
        patch(
          Object.fromEntries(
            Object.entries(values).map(([name, value]) => [name, constraintValue(name, value)]),
          ),
        )
      }
    >
      <SelectField<string>
        label={t('inspector.fields.actorA')}
        value={differ(one => one.actorA) ? null : actor.actorA}
        unnamedLabel={t('details.multipleValues')}
        options={choices(t('details.constraintNone'))}
        hint={HINT_LEFT(t('inspector.fieldHints.actorA'))}
        scId="constraint.actorA"
        onChange={actorA => patch({ actorA })}
      />
      <SelectField<string>
        label={t('inspector.fields.actorB')}
        value={differ(one => one.actorB ?? WORLD) ? null : (actor.actorB ?? WORLD)}
        unnamedLabel={t('details.multipleValues')}
        options={choices(t('details.constraintWorld'))}
        hint={HINT_LEFT(t('inspector.fieldHints.actorB'))}
        scId="constraint.actorB"
        onChange={actorB => patch({ actorB: actorB || undefined })}
      />
      {reads.axes &&
        SIX_DOF_AXES.map(axis => (
          <ToggleField
            key={axis}
            label={t(`details.sixDofAxes.${axis}`)}
            value={actor.axes?.[axis] === 'free'}
            mixed={differ(one => one.axes?.[axis] === 'free')}
            hint={HINT_LEFT(t('details.sixDofAxisHint'))}
            scId={`constraint.axes.${axis}`}
            onChange={free =>
              // The one axis: merged into each constraint's own, so their other axes stay theirs.
              patch({ axes: { [axis]: free ? 'free' : 'locked' } })
            }
          />
        ))}
    </DescriptorSection>
  )
}

/** Each body a constraint can hold: the meshes that simulate. */
const isBody = (one: Actor) => one.kind === 'mesh' && one.physics !== 'none'

/**
 * The Player Start's tag, and whether the game begins here: the level names the label of its
 * start (`settings.player.start`), the first start where it names none.
 */
function PlayerStartSection({ actor }: { actor: ActorOf<'playerStart'> }) {
  const { t } = useTranslation()
  // An answer, not the level: a gizmo step elsewhere leaves this section be.
  const begins = useLevelStore(
    state => state.level !== null && playerStartOf(state.level)?.id === actor.id,
  )
  const patch = usePatch(actor)
  const several = useKindPeers(actor).length > 0
  const label = useCommonFields(actor, one => [
    { name: 'label', value: one.label ?? '', fallback: '' },
  ])
  // Where the game begins is one start's answer: several selected share only their tag.
  const fields: PropertyField[] = several ? label : [...label, { name: 'begins', value: begins }]
  return (
    <DescriptorSection
      title={t('inspector.playerStart')}
      scId="playerStart"
      fields={fields}
      onChange={(name, value) => {
        // Read at the click: the section holds no level of its own.
        const level = useLevelStore.getState().level
        if (!level) return
        const choose = (label: string) =>
          act('level.updateSettings', { player: { start: label } }, 'ui')
        if (name === 'label' && typeof value === 'string') {
          patch({ label: value || undefined })
          // The start the game begins at keeps doing so under its new label.
          if (begins && level.settings.player.start === actor.label) choose(value)
        }
        if (name === 'begins' && value === true) {
          // A start is chosen by its label: one without takes its name as its label — read off the
          // level, since Details hands its sections the actor with its name aside.
          const label = actor.label || actorById(level, actor.id)?.name || ''
          if (!actor.label) act('level.updateActor', { id: actor.id, patch: { label } }, 'ui')
          choose(label)
        }
      }}
    >
      <StartAvatarRow />
    </DescriptorSection>
  )
}

/**
 * What the game spawns at a start: the avatar the scene plays (its own, else its project's), its
 * tab a click away (`files.open`) — the start is a mark only, its body and camera are the avatar's.
 */
function StartAvatarRow() {
  const { t } = useTranslation()
  const game = useOpenGameMode()
  const settings = useLevelStore(state => state.level?.settings)
  const avatar = settings ? gameModeOf(game, settings).player.avatar : undefined
  const held = isAvatarPath(avatar) ? avatar : null
  // Shown, never picked here: the avatar is the game mode's.
  return (
    <AssetField
      label={t('inspector.startAvatar')}
      hint={HINT_LEFT(t('inspector.startAvatarHint'))}
      scId="playerStart.avatar"
      value={held}
      accepts={AVATARS}
      emptyLabel={t('inspector.startAvatarNone')}
    />
  )
}

/**
 * Actor › Tags: the names scripts find actors by. The studio's nodes carry none. A Level Sequence's
 * own actor is named here too: it has no Transform section, whose first row names a scene's.
 */
export function ActorSection({ actor }: { actor: Actor }) {
  const { t } = useTranslation()
  const patch = usePatch(actor)
  const { actors, spawn } = useDetailsTargets(actor)
  const mixedTags = actors.some(one => !sameValues(one.tags, actor.tags))
  return (
    <PropertySection title={t('inspector.actor')} scId="actor">
      {spawn && (
        <TextField
          {...EDIT_GESTURE}
          label={t('inspector.name')}
          value={actor.name}
          hint={HINT_LEFT(t('inspector.fieldHints.name'))}
          scId="actor.name"
          onChange={name => spawn({ name })}
        />
      )}
      <TextField
        {...EDIT_GESTURE}
        label={t('inspector.tags')}
        value={actor.tags.join(', ')}
        hint={HINT_LEFT(t('inspector.fieldHints.tags'))}
        scId="actor.tags"
        mixed={mixedTags}
        onReset={actor.tags.length || mixedTags ? () => patch({ tags: [] }) : undefined}
        onChange={text => patch({ tags: tagsOf(text) })}
      />
    </PropertySection>
  )
}

const tagsOf = (text: string) =>
  text
    .split(',')
    .map(tag => tag.trim())
    .filter(Boolean)
