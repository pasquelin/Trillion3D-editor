import { needSentence } from '@/features/details/fieldNeeds'
import { useEffect } from 'react'
import { useTranslation } from 'react-i18next'
import { Button } from '@/components/Button'
import { PropertySection } from '@/components/PropertySection'
import { QuietNote } from '@/components/QuietNote'
import { SelectField } from '@/components/SelectField'
import { act } from '@/core/actions/registry'
import { tipOf } from '@/components/fieldDisabled'
import { reuseProfileWaitsOn, saveProfileWaitsOn, waitingButton } from '../characterNeeds'
import { profileEdits, readSavedProfiles, useProfileEdits, useSavedProfiles } from '../profileEdits'
import type { RetargetMappingSide } from '../retargetMappingSide'

/** What the select shows while nothing is chosen: it applies, it never holds a value. */
const NOTHING = ''

/**
 * The skeleton profiles of a model's Animation mode — what AI Desktop Studio files when its
 * transfer is applied (`confirmedProfiles`), saved here by hand since the mode applies nothing on
 * its own: the
 * corrections above, kept by skeleton in the project for every motion of that rig, in play and in
 * the exported game. A profile saved for another rig is laid on a side for the bones they share.
 */
export function CharacterProfiles({
  path,
  sides,
}: {
  path: string
  sides: readonly RetargetMappingSide[]
}) {
  const { t } = useTranslation()
  const dirty = useProfileEdits(() => profileEdits.isDirty(path))
  const saved = useSavedProfiles(state => state.saved)
  useEffect(() => void readSavedProfiles().catch(() => undefined), [])
  const known = sides.filter(side => saved.has(side.profile.signature))
  const othersOf = (side: RetargetMappingSide) =>
    [...saved.values()].filter(one => one.signature !== side.profile.signature)
  return (
    <PropertySection
      title={t('character.retarget.profile')}
      description={t('character.retarget.profileHint')}
      scId="retarget.profile"
    >
      {dirty && <QuietNote>{t('character.retarget.profileUnsaved')}</QuietNote>}
      {!dirty && known.length > 0 && (
        <QuietNote>
          {t('character.retarget.profileSaved', {
            sides: known.map(side => t(`character.retarget.${side.id}`)).join(', '),
          })}
        </QuietNote>
      )}
      {sides.map(side => {
        const others = othersOf(side)
        const waiting = reuseProfileWaitsOn(others.length)
        return (
          <SelectField<string>
            key={side.id}
            label={t('character.retarget.profileApply', {
              side: t(`character.retarget.${side.id}`),
            })}
            hint={tipOf(
              t('character.retarget.profileApplyHint'),
              waiting && needSentence(t, waiting, null),
            )}
            disabled={Boolean(waiting)}
            scId={`retarget.profile.${side.id}`}
            value={NOTHING}
            unnamedLabel={t('character.retarget.profileChoose')}
            options={others.map(one => ({
              value: one.signature,
              label: one.provider ?? one.signature,
            }))}
            onChange={signature =>
              act('character.applyProfile', { model: path, side: side.id, signature })
            }
          />
        )
      })}
      <div className="flex justify-end">
        <Button
          variant="primary"
          {...waitingButton(
            t,
            t('character.retarget.profileSaveHint'),
            saveProfileWaitsOn(dirty),
            () => act('character.saveProfile', { model: path }),
          )}
        >
          {t('character.retarget.profileSave')}
        </Button>
      </div>
    </PropertySection>
  )
}
