import { useTranslation } from 'react-i18next'
import type { AssetType } from '@shared/domain/asset'
import { LinkField } from '@/components/LinkField/LinkField'
import { act } from '@/core/actions/registry'
import { HINT_LEFT } from '@/helpers/tooltip'
import { SKY_SOURCE_KINDS } from '@/model/skybox'
import type { LinkOption } from '@/components/LinkField/linkOption'

const ACCEPTS: readonly AssetType[] = ['skybox', ...SKY_SOURCE_KINDS]

/**
 * What hangs behind the level, ADS's `EnvironmentChoice` as one row: a sky document, a picture or a
 * video, and the row the way a material's channel is. Shown under every backdrop, as ADS shows its
 * own: it is the one place a sky can be dropped, and a level opens with none.
 */
export function LevelSkyRow({
  value,
  options,
  picture,
  onChange,
}: {
  value: string | null
  options: readonly LinkOption[]
  /** The picture a sky document hangs: a sky has none of its own to show. */
  picture?: string
  onChange: (path: string | null) => void
}) {
  const { t } = useTranslation()
  return (
    <LinkField
      label={t('details.settings.skybox')}
      hint={HINT_LEFT(t('details.settings.skyboxHint'))}
      scId="world.skybox"
      value={value}
      options={options}
      files
      picturePath={picture}
      onChange={onChange}
      emptyLabel={t('details.settings.skyboxNone')}
      missingLabel={t('details.settings.skyboxMissing')}
      clearLabel={t('details.settings.skyboxClear')}
      clearHint={t('details.settings.skyboxClearHint')}
      accepts={ACCEPTS}
      open={
        value
          ? {
              label: t('details.settings.skyboxOpen'),
              hint: t('details.settings.skyboxOpenHint'),
              run: () => act('files.open', { path: value }, 'ui'),
            }
          : undefined
      }
    />
  )
}
