import { mdiOpenInNew } from '@mdi/js'
import { useMemo } from 'react'
import { useTranslation } from 'react-i18next'
import type { AssetType } from '@shared/domain/asset'
import { DescriptorSection } from '@/components/DescriptorSection'
import { LinkFieldSlot } from '@/components/LinkField/LinkFieldSlot'
import { PropertySection } from '@/components/PropertySection'
import { SelectField } from '@/components/SelectField'
import { ToolButton } from '@/components/ToolButton'
import { fileChoice } from '@/features/content/FilePicture'
import { act } from '@/core/actions/registry'
import {
  airFields,
  attenuationFields,
  needsFile,
  NO_GROUP,
  occlusionFields,
  playbackFields,
  reverbDetailFields,
  reverbFields,
  volumeFields,
  zoneFields,
} from '@/features/sound/soundFields'
import { HINT_LEFT, TIP_LEFT } from '@/helpers/tooltip'
import { useProjectPaths } from '@/hooks/useProjectPaths'
import { isSoundPath } from '@/model/project'
import type { ActorOf } from '@/model/level'
import { basename } from '@/vfs/types'
import type { FieldValue, PropertyField } from '@shared/domain/propertySpec'
import { usePropertyFiltering } from '@/components/propertyFilter'
import { useCommonFields, useKindPeers, usePatch } from './detailsTargets'

/** What « no sound » is called, since a select needs a value for it. */
const NONE = ''
const SOUNDS: readonly AssetType[] = ['audio']

/**
 * The Ambient Sound in the Details panel: the sound it plays, picked from the project's and opened
 * in its editor; how it plays (Auto Activate, the volume and pitch multipliers, its sound class);
 * its attenuation, air absorption and occlusion — every field at its default until set here. All
 * of that waits for a file, greyed until one is chosen (`needsFile`).
 */
export function AmbientSoundSection({ actor }: { actor: ActorOf<'ambientSound'> }) {
  const { t } = useTranslation()
  const patch = usePatch(actor)
  const searching = usePropertyFiltering()
  const peers = useKindPeers(actor)
  // Greyed only where no sound edited together has a file: one that has takes the change.
  const silent = actor.sound === NONE && peers.every(peer => peer.sound === NONE)
  const heard = (rows: PropertyField[]) => (silent ? needsFile(rows) : rows)
  const playbackRows = useCommonFields(actor, playbackFields)
  const attenuationRows = useCommonFields(actor, attenuationFields)
  const airRows = useCommonFields(actor, airFields)
  const occlusionRows = useCommonFields(actor, occlusionFields)
  // What plays, not what lists as a sound: a `.webm` reads as a film, and one of sound alone that
  // an actor already names must not read as missing.
  const sounds = useProjectPaths(isSoundPath, 'sounds')
  const open = () => act('files.open', { path: actor.sound }, 'ui')
  const options = useMemo(
    () => [
      { value: NONE, label: t('sound.actor.none') },
      ...sounds.map(path => fileChoice(path)),
      ...(actor.sound === NONE || sounds.includes(actor.sound)
        ? []
        : [
            {
              value: actor.sound,
              label: t('sound.actor.missing', { name: basename(actor.sound) }),
            },
          ]),
    ],
    [actor.sound, sounds, t],
  )
  const playback = (name: string, value: FieldValue) =>
    patch({ [name]: name === 'group' && value === NO_GROUP ? undefined : value })
  const attenuation = (name: string, value: FieldValue) => patch({ attenuation: { [name]: value } })

  return (
    <>
      <PropertySection
        title={t('sound.actor.title')}
        description={t('sound.actor.description')}
        scId="ambientSound"
      >
        <LinkFieldSlot
          accepts={SOUNDS}
          onDrop={asset => patch({ sound: asset.id })}
          onDoubleClick={actor.sound !== NONE ? open : undefined}
        >
          <SelectField<string>
            label={t('sound.actor.sound')}
            value={peers.some(peer => peer.sound !== actor.sound) ? null : actor.sound}
            unnamedLabel={t('details.multipleValues')}
            options={options}
            onChange={path => patch({ sound: path })}
            hint={HINT_LEFT(t('sound.actor.soundHint'))}
            scId="ambientSound.sound"
            actions={
              actor.sound !== NONE && (
                <ToolButton
                  icon={mdiOpenInNew}
                  label={t('sound.actor.open')}
                  description={t('sound.actor.openHint')}
                  tooltip={TIP_LEFT}
                  variant="header"
                  onClick={open}
                />
              )
            }
          />
        </LinkFieldSlot>
      </PropertySection>
      <DescriptorSection
        title={t('sound.sections.playback')}
        scId="ambientSound.playback"
        fields={heard(playbackRows)}
        labelPrefix="sound.playback."
        hintPrefix="sound.playbackHints."
        onChange={playback}
      />
      <DescriptorSection
        title={t('sound.sections.attenuation')}
        description={t('sound.sectionHints.attenuation')}
        scId="ambientSound.attenuation"
        fields={heard(attenuationRows)}
        labelPrefix="sound.attenuation."
        hintPrefix="sound.attenuationHints."
        onChange={attenuation}
      />
      <DescriptorSection
        title={t('sound.sections.air')}
        description={t('sound.sectionHints.air')}
        scId="ambientSound.air"
        fields={heard(airRows)}
        labelPrefix="sound.attenuation."
        hintPrefix="sound.attenuationHints."
        onChange={attenuation}
        defaultOpen={searching}
      />
      <DescriptorSection
        title={t('sound.sections.occlusion')}
        description={t('sound.sectionHints.occlusion')}
        scId="ambientSound.occlusion"
        fields={heard(occlusionRows)}
        labelPrefix="sound.attenuation."
        hintPrefix="sound.attenuationHints."
        onChange={attenuation}
        defaultOpen={searching}
      />
    </>
  )
}

/**
 * The Audio Volume: where it stands among the others, the room it makes round the listener
 * inside, and what its walls do to the sounds on their other side. While it is off only its switch
 * and its box take changes, what it no longer does greyed until it is on again.
 */
export function AudioVolumeSection({ actor }: { actor: ActorOf<'audioVolume'> }) {
  const { t } = useTranslation()
  const patch = usePatch(actor)
  const searching = usePropertyFiltering()
  const volume = useCommonFields(actor, volumeFields)
  const reverb = useCommonFields(actor, reverbFields)
  const reverbDetail = useCommonFields(actor, reverbDetailFields)
  const zone = useCommonFields(actor, zoneFields)
  const setReverb = (name: string, value: FieldValue) => patch({ reverb: { [name]: value } })
  return (
    <>
      <DescriptorSection
        title={t('sound.sections.volume')}
        scId="audioVolume"
        fields={volume}
        labelPrefix="sound.volume."
        hintPrefix="sound.volumeHints."
        onChange={(name, value) => patch({ [name]: value })}
      />
      <DescriptorSection
        title={t('sound.sections.reverb')}
        description={t('sound.sectionHints.reverb')}
        scId="audioVolume.reverb"
        fields={reverb}
        labelPrefix="sound.reverb."
        hintPrefix="sound.reverbHints."
        onChange={setReverb}
      />
      <DescriptorSection
        title={t('sound.sections.reverbDetail')}
        description={t('sound.sectionHints.reverbDetail')}
        scId="audioVolume.reverbDetail"
        fields={reverbDetail}
        labelPrefix="sound.reverb."
        hintPrefix="sound.reverbHints."
        onChange={setReverb}
        defaultOpen={searching}
      />
      <DescriptorSection
        title={t('sound.sections.zone')}
        description={t('sound.sectionHints.zone')}
        scId="audioVolume.zone"
        fields={zone}
        labelPrefix="sound.zone."
        hintPrefix="sound.zoneHints."
        onChange={(name, value) => patch({ ambientZone: { [name]: value } })}
        defaultOpen={searching}
      />
    </>
  )
}
