import { useTranslation } from 'react-i18next'
import { MODEL_FAMILIES } from '@shared/domain/model'
import { act } from '@/core/actions/registry'
import { SelectField } from '@/components/SelectField'
import { HINT_LEFT } from '@/helpers/tooltip'
import { useGeneration } from '@/stores/generation'

/**
 * What the generator makes. AI Desktop Studio reads it off the workspace in front — image, scene,
 * skybox — and has no such row; the editor has one level and no workspace per medium, so the
 * panel names it (`docs/fr/audit-iso.md`). A family it does not list — the retouches the image
 * editor's AI menu points it at — is shown while the panel is on it, and left by choosing another.
 */
export function GeneratorFamily() {
  const { t } = useTranslation()
  const family = useGeneration(state => state.family)
  const offered = MODEL_FAMILIES.includes(family) ? MODEL_FAMILIES : [...MODEL_FAMILIES, family]

  return (
    <SelectField
      label={t('generation.family')}
      scId="generation.family"
      value={family}
      options={offered.map(one => ({ value: one, label: t(`families.${one}`) }))}
      onChange={next => act('generator.aim', { family: next })}
      hint={HINT_LEFT(t('generation.familyHint'))}
    />
  )
}
