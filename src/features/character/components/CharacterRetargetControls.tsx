import { useMemo, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { Button } from '@/components/Button'
import { Collection } from '@/components/Collection/Collection'
import { rowState } from '@/components/fieldDisabled'
import { NumberField } from '@/components/NumberField'
import { QuietNote } from '@/components/QuietNote'
import { Row } from '@/components/Row'
import { INLINE_LINK } from '@/components/styles'
import { TextField } from '@/components/TextField'
import { ToggleField } from '@/components/ToggleField'
import { act } from '@/core/actions/registry'
import { EDIT_GESTURE } from '@/core/gesture'
import { needSentence } from '@/features/details/fieldNeeds'
import { ChoiceRow } from '@/features/details/fields'
import type { RetargetFit, RetargetRootMotion } from '@/runtime/animation/retarget'
import { mappingSide, useCharacterView } from '../characterDocs'
import { fittingWaitsOn, saveMotionWaitsOn, scaleWaitsOn, waitingButton } from '../characterNeeds'
import { useProfileEdits, useSavedProfiles } from '../profileEdits'
import type { MappingSide, RetargetMappingSide } from '../retargetMappingSide'
import { CharacterAlignment } from './CharacterAlignment'
import { CharacterChains } from './CharacterChains'
import { CharacterMapping } from './CharacterMapping'
import { CharacterProfiles } from './CharacterProfiles'

/** ADS's `RetargetProfiles`: the mapping, both reference poses, the chains, the profile. */
export function CharacterBoneMapping({ path }: { path: string }) {
  const view = useCharacterView(path)
  // The corrections and the saved profiles are what the two sides' profiles are read from.
  const edits = useProfileEdits(state => state.entries[path]?.edits)
  const saved = useSavedProfiles(state => state.saved)
  const sides = useMemo(
    (): RetargetMappingSide[] =>
      (['source', 'target'] satisfies MappingSide[]).flatMap(id => mappingSide(path, id) ?? []),
    // What `mappingSide` reads: the view's skeletons and meshes, the drafts and saved profiles.
    [path, view.bones, view.meshes, edits, saved],
  )
  const [source, target] = sides
  if (!source || !target || source.id !== 'source') return null
  return (
    <>
      <CharacterMapping path={path} source={source} target={target} locked={view.locked} />
      <CharacterAlignment
        key={`source:${source.profile.signature}`}
        path={path}
        side={source}
        other={target}
      />
      <CharacterAlignment
        key={`target:${target.profile.signature}`}
        path={path}
        side={target}
        other={source}
      />
      <CharacterChains path={path} source={source} target={target} />
      <CharacterProfiles path={path} sides={sides} />
    </>
  )
}

/** How a transfer moves the hips, in the order the row lists them: the default first. */
const RETARGET_ROOT_MOTIONS: readonly RetargetRootMotion[] = ['inPlace', 'travel']

/** ADS's retarget settings — root motion, scale — then the name and « Enregistrer le mouvement ». */
export function CharacterRetargetSettings({ path }: { path: string }) {
  const { t } = useTranslation()
  const view = useCharacterView(path)
  const tune = (input: Record<string, unknown>) =>
    act('character.retune', { model: path, ...input })
  const scale = view.settings.scale
  const fitting = fittingWaitsOn(view.source)
  const blocked = fitting && needSentence(t, fitting, null)
  const handSet = scaleWaitsOn(view.source, scale === undefined)
  return (
    <>
      <ChoiceRow
        label={t('character.retarget.root')}
        hint={t('character.document.rootHint')}
        blocked={blocked}
        value={view.settings.rootMotion}
        options={RETARGET_ROOT_MOTIONS}
        prefix="character.retarget."
        onChange={rootMotion => tune({ rootMotion })}
        scId="character.rootMotion"
      />
      <ToggleField
        label={t('character.retarget.autoScale')}
        {...rowState(t('character.document.autoScaleHint'), blocked)}
        value={scale === undefined}
        onChange={auto => tune({ scale: auto ? null : 1 })}
        scId="character.autoScale"
      />
      <NumberField
        {...EDIT_GESTURE}
        label={t('character.retarget.scale')}
        {...rowState(t('character.document.scaleHint'), handSet && needSentence(t, handSet, null))}
        // While automatic, the 1 that turning it off starts from.
        value={scale ?? 1}
        min={0.01}
        max={100}
        step={0.01}
        onChange={next => tune({ scale: next })}
        scId="character.scale"
      />
      <TextField
        label={t('character.retarget.name')}
        {...rowState(t('character.document.nameHint'), blocked)}
        value={view.label}
        onChange={label => act('character.retune', { model: path, name: label })}
        scId="character.name"
      />
      <div className="flex justify-end">
        <Button
          variant="primary"
          {...waitingButton(
            t,
            t('character.document.saveHint'),
            saveMotionWaitsOn(view.source, Boolean(view.shown?.clip)),
            () => act('character.saveMotion', { model: path }),
          )}
        >
          {t('character.motionSave')}
        </Button>
      </div>
    </>
  )
}

/** Whether the motion fits this skeleton, and which joints it does not. */
export function CharacterFit({ fit }: { fit: Omit<RetargetFit, 'matched'> }) {
  const { t } = useTranslation()
  const [open, setOpen] = useState(false)
  const missing = [...fit.missingInSource, ...fit.missingInTarget]
  if (missing.length === 0) return <QuietNote>{t('inspector.animationFits')}</QuietNote>
  return (
    <div className="flex flex-col gap-2">
      <QuietNote>{t('inspector.animationFitsPartly')}</QuietNote>
      <button type="button" className={INLINE_LINK} onClick={() => setOpen(!open)}>
        {t(open ? 'inspector.animationHideJoints' : 'inspector.animationShowJoints')}
      </button>
      {open && (
        <Collection
          label={t('inspector.animationShowJoints')}
          rowHeight="stacked"
          items={[
            ...fit.missingInSource.map(role => ({
              id: `source:${role}`,
              role,
              note: t('inspector.animationJointAtRest'),
            })),
            ...fit.missingInTarget.map(role => ({
              id: `target:${role}`,
              role,
              note: t('inspector.animationJointDropped'),
            })),
          ]}
          renderRow={joint => (
            <Row title={t(`character.retarget.roles.${joint.role}`)} subtitle={joint.note} />
          )}
        />
      )}
    </div>
  )
}
