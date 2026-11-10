import { useTranslation } from 'react-i18next'
import { PropertySection } from '@/components/PropertySection'
import { QuietNote } from '@/components/QuietNote'
import { useCharacterView, useRigged } from '../characterDocs'
import { CharacterNotifies } from './CharacterNotifies'
import {
  CharacterBoneMapping,
  CharacterFit,
  CharacterRetargetSettings,
} from './CharacterRetargetControls'

/**
 * A model's Animation mode in Details: how the motion shown is adapted to its skeleton — its fit,
 * its settings and the name it is saved under —, its notifies, then the bones of the two skeletons
 * paired. A model with no skeleton plays its own clips as they are: nothing to adapt.
 */
export function MotionDetails({ path }: { path: string }) {
  const { t } = useTranslation()
  const view = useCharacterView(path)
  const rigged = useRigged(path)
  const status =
    view.status === 'loading'
      ? t('character.document.loading')
      : view.status === 'failed' && t('character.retarget.failed')
  return (
    <>
      {status && <QuietNote>{status}</QuietNote>}
      {rigged && (
        <>
          <PropertySection
            title={t('character.retarget.settings')}
            description={t('character.retarget.settingsHint')}
            scId="character.retarget"
          >
            {view.shown?.fit && <CharacterFit fit={view.shown.fit} />}
            <CharacterRetargetSettings path={path} />
          </PropertySection>
          <CharacterNotifies path={path} />
          {/* Its rows are the bones of the motion's skeleton: with none, there are none. */}
          {view.source && view.source.kind !== 'own' && <CharacterBoneMapping path={path} />}
        </>
      )}
    </>
  )
}
