import { useTranslation } from 'react-i18next'
import type { AssetType } from '@shared/domain/asset'
import { AssetField } from '@/components/AssetField/AssetField'
import { COMPILED_MODELS } from '@/hooks/useProjectAssets'
import { gameModeOf } from '@/model/gameMode'
import { isPawnPath } from '@/model/pawn'
import { useOpenGameMode } from '@/stores/project'
import { useShallow } from 'zustand/react/shallow'
import { DescriptorSection } from '@/components/DescriptorSection'
import { PropertySection } from '@/components/PropertySection'
import { SelectField } from '@/components/SelectField'
import { TextField } from '@/components/TextField'
import { ToggleField } from '@/components/ToggleField'
import { act } from '@/core/actions/registry'
import { HINT_LEFT } from '@/helpers/tooltip'
import { PHYSICS, SIX_DOF_AXES, type Actor, type ActorOf, type Level } from '@/model/level'
import { DAMPING_DEFAULTS } from '@/model/engineFields'
import { actorById } from '@/model/hierarchy'
import { playerStartOf } from '@/model/playerStart'
import { kindOf, kindReads, slotsOf } from '@/runtime/materialParams'
import { editsModel, editsModelFile, useLevelStore } from '@/stores/level'
import type { FieldValue, PropertyField, PropertySpec } from '@shared/domain/propertySpec'
import { isPlainRecord } from '@shared/guards'
import { entersPartition } from '@/features/level/partitionRule'
import { ActorPartitionSection } from './ActorPartitionSection'
import { ChangeSceneSection } from './ChangeSceneSection'
import { CollisionSection } from './CollisionSection'
import { EngineFields } from './EngineSections'
import { LightingChannelsRow } from './LightingChannelsRow'
import { BodyCapsuleSections, SpringArmSections } from './PawnPartSections'
import { MachineRow, MachineSections } from './MachineSections'
import { NumberRow, Vec3Field } from './fields'
import { ParticleEffectSection } from './ParticleEffectSection'
import { ModelAnimationSection } from '@/features/character/components/ModelAnimationSection'
import { ModelRagdollSection } from '@/features/ragdoll/components/ModelRagdollSection'
import { CameraPostSection } from '@/features/camera/components/CameraPostSection'
import { AmbientSoundSection, AudioVolumeSection } from './AmbientSoundSection'
import { PictureField } from './PictureField'
import { TexturesSection } from './TexturesSection'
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
import {
  sameFieldValue,
  sharedFields,
  useCommonFields,
  useDetailsTargets,
  useEngineWrite,
  useKindPeers,
  usePatch,
} from './detailsTargets'

/**
 * The gameplay sections the studio carries as components (its `RigidBody`, `Collider` and
 * `Trigger`) and the editor carries on the actor itself: drawn right under the components, where
 * the studio shows them.
 */
export function GameplaySections({ actor }: { actor: Actor }) {
  if (actor.kind === 'mesh')
    return (
      <>
        <PhysicsSection actor={actor} />
        {actor.physics === 'dynamic' && <MachineSections actor={actor} />}
        <CollisionSection actor={actor} />
      </>
    )
  if (actor.kind === 'trigger')
    return (
      <>
        <TriggerSection actor={actor} />
        <ChangeSceneSection actor={actor} />
      </>
    )
  return null
}

/** What the actor draws and how — the studio's descriptor sections, in its order. */
export function DrawingSections({ actor }: { actor: Actor }) {
  const model = useLevelStore(editsModel)
  return (
    <>
      <KindDrawingSections actor={actor} />
      {/* A model's part is cut into cells and stand-ins with the scene it is placed in. */}
      {!model && entersPartition(actor) && <ActorPartitionSection actor={actor} />}
    </>
  )
}

function KindDrawingSections({ actor }: { actor: Actor }) {
  switch (actor.kind) {
    case 'mesh':
      return <MeshSections actor={actor} />
    case 'model':
      return (
        <>
          <ModelSection actor={actor} />
          <ModelAnimationSection actor={actor} />
          <ModelRagdollSection actor={actor} />
        </>
      )
    case 'camera':
      return (
        <>
          <CameraSection actor={actor} />
          <CameraPostSection actor={actor} />
        </>
      )
    case 'light':
      return (
        <>
          <LightSection actor={actor} />
          <LightFunctionSection actor={actor} />
        </>
      )
    case 'playerStart':
      return <PlayerStartSection actor={actor} />
    case 'springArm':
      return <SpringArmSections actor={actor} />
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
          onChange={setMaterial}
          onPatch={setMaterials}
        />
      )}
      {!actor.materialFile && kindReads(kind).physical && (
        <DescriptorSection
          title={t('details.materialPhysical')}
          scId="material.physical"
          fields={sharedFields(actor, peers, one => physicalFields(one.material))}
          onChange={setMaterial}
          onPatch={setMaterials}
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
      {actor.physics === 'dynamic' && <DampingRows actor={actor} />}
      <EngineFields actor={actor} place="physics" />
    </DescriptorSection>
  )
}

/** The engine's body damping, a pair the schema cannot list: linear and angular damping. */
const dampingOf = (actor: ActorOf<'mesh'>) => {
  const set = actor.engine?.physics?.damping
  return { ...DAMPING_DEFAULTS, ...(isPlainRecord(set) ? numbersOf(set) : {}) }
}

function DampingRows({ actor }: { actor: ActorOf<'mesh'> }) {
  const { t } = useTranslation()
  const peers = useKindPeers(actor)
  const damping = dampingOf(actor)
  // The engine takes the pair whole: the action gives each body the half touched, its other half
  // its own.
  const writeDamping = useEngineWrite(actor, 'physics')
  const write = (axis: keyof typeof DAMPING_DEFAULTS, value: number) =>
    writeDamping.edit({ damping: { [axis]: value } })
  return (
    <>
      {(['linear', 'angular'] satisfies (keyof typeof DAMPING_DEFAULTS)[]).map(axis => (
        <NumberRow
          key={axis}
          label={t(`details.damping.${axis}`)}
          hint={t(`details.damping.${axis}Hint`)}
          value={damping[axis]}
          fallback={DAMPING_DEFAULTS[axis]}
          mixed={peers.some(peer => dampingOf(peer)[axis] !== damping[axis])}
          min={0}
          step={0.01}
          scId={`physics.damping.${axis}`}
          onChange={value => write(axis, value)}
        />
      ))}
    </>
  )
}

const numbersOf = (record: Record<string, unknown>) =>
  Object.fromEntries(Object.entries(record).filter(([, value]) => typeof value === 'number'))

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

const MODELS: readonly AssetType[] = ['model']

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
  const fields = useCommonFields(actor, cameraFields)
  return (
    <DescriptorSection
      title={t('inspector.camera')}
      scId="camera"
      fields={fields}
      onChange={(name, value) => patch({ [name]: value })}
      onPatch={patch}
    />
  )
}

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
    >
      <EngineFields actor={actor} place="light" />
      {actor.light !== 'ambient' && actor.light !== 'hemisphere' && (
        <LightingChannelsRow actor={actor} />
      )}
    </DescriptorSection>
  )
}

/** The light function's default scale, 1024 cm a tile, in metres. */
const LIGHT_FUNCTION_SCALE: [number, number, number] = [10.24, 10.24, 10.24]

/** The light function, from an image: what the light's colour is multiplied by, projected. */
function LightFunctionSection({ actor }: { actor: ActorOf<'light'> }) {
  const { t } = useTranslation()
  const patch = usePatch(actor)
  // An ambient or sky light projects nothing.
  if (actor.light === 'ambient' || actor.light === 'hemisphere') return null
  return (
    <PropertySection
      title={t('details.lightFunction')}
      scId="lightFunction"
      defaultOpen={Boolean(actor.lightFunction)}
    >
      <PictureField
        label={t('inspector.fields.lightFunction')}
        hint={t('inspector.fieldHints.lightFunction')}
        value={actor.lightFunction ?? null}
        scId="lightFunction.image"
        onChange={path => patch({ lightFunction: path ?? undefined })}
      />
      <Vec3Field
        label={t('inspector.fields.lightFunctionScale')}
        hint={t('inspector.fieldHints.lightFunctionScale')}
        blocked={actor.lightFunction ? undefined : t('details.needs.say.lightFunction')}
        value={actor.lightFunctionScale ?? LIGHT_FUNCTION_SCALE}
        defaults={LIGHT_FUNCTION_SCALE}
        scId="lightFunction.scale"
        onChange={lightFunctionScale => patch({ lightFunctionScale })}
      />
      <EngineFields actor={actor} place="lightFunction" />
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
  // The bodies' ids and names, one flat list compared item by item: a gizmo step moves a body and
  // leaves this section be.
  const bodies = useLevelStore(useShallow(state => bodyNames(state.level)))
  const patch = usePatch(actor)
  const fields = useCommonFields(actor, constraintFields)
  const peers = useKindPeers(actor)
  const differ = (read: (one: ActorOf<'constraint'>) => unknown) =>
    peers.some(peer => !sameFieldValue(read(peer), read(actor)))
  const choices = (empty: string) => [
    { value: WORLD, label: empty },
    ...bodies.flatMap((id, at) => (at % 2 ? [] : [{ value: id, label: bodies[at + 1] ?? '' }])),
  ]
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

/** Each body a constraint can hold, as id then name: the meshes that simulate. */
function bodyNames(level: Level | null): string[] {
  return (level?.actors ?? []).flatMap(one =>
    one.kind === 'mesh' && one.physics !== 'none' ? [one.id, one.name] : [],
  )
}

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
      <StartPawnRow />
    </DescriptorSection>
  )
}

const PAWNS: readonly AssetType[] = ['pawn']

/**
 * What the game spawns at a start: the pawn the scene plays (its own, else its project's), its
 * tab a click away — the start is a mark only, its body and camera are the pawn's.
 */
function StartPawnRow() {
  const { t } = useTranslation()
  const game = useOpenGameMode()
  const settings = useLevelStore(state => state.level?.settings)
  const pawn = settings ? gameModeOf(game, settings).player.pawn : undefined
  const held = isPawnPath(pawn) ? pawn : null
  // Shown, never picked here: the pawn is the game mode's.
  return (
    <AssetField
      label={t('inspector.startPawn')}
      hint={HINT_LEFT(t('inspector.startPawnHint'))}
      scId="playerStart.pawn"
      value={held}
      accepts={PAWNS}
      emptyLabel={t('inspector.startPawnNone')}
      open={
        held
          ? {
              label: t('assets.field.open'),
              hint: t('assets.field.openHint'),
              run: () => act('pawn.open', { path: held }, 'ui'),
            }
          : undefined
      }
    />
  )
}

/** Actor › Tags: the names scripts find actors by. The studio's nodes carry none. */
export function ActorSection({ actor }: { actor: Actor }) {
  const { t } = useTranslation()
  const patch = usePatch(actor)
  const { actors } = useDetailsTargets(actor)
  const mixedTags = actors.some(one => !sameFieldValue(one.tags, actor.tags))
  return (
    <PropertySection title={t('inspector.actor')} scId="actor">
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
