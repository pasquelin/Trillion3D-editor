import { useTranslation } from 'react-i18next'
import type { AssetType } from '@shared/domain/asset'
import { AssetField } from '@/components/AssetField/AssetField'
import { HINT_LEFT } from '@/helpers/tooltip'
import { SKY_SOURCE_KINDS } from '@/model/skybox'

const ACCEPTS: readonly AssetType[] = ['skybox', ...SKY_SOURCE_KINDS]

/**
 * What hangs behind the level, ADS's `EnvironmentChoice` as one row: a sky document, a picture or a
 * video, on the editor's one asset field. Shown under every backdrop, as ADS shows its own: it is
 * the one place a sky can be dropped, and a level opens with none.
 */
export function LevelSkyRow({
  value,
  files,
  picture,
  onChange,
}: {
  value: string | null
  /** The skies, then the pictures and videos a level can hang (`useLevelSkyOptions`). */
  files: readonly string[]
  /** The picture a sky document hangs: a sky has none of its own to show. */
  picture?: string
  onChange: (path: string | null) => void
}) {
  const { t } = useTranslation()
  return (
    <AssetField
      label={t('details.settings.skybox')}
      hint={HINT_LEFT(t('details.settings.skyboxHint'))}
      scId="world.skybox"
      accepts={ACCEPTS}
      files={files}
      value={value}
      picturePath={picture}
      onChange={onChange}
      emptyLabel={t('details.settings.skyboxNone')}
    />
  )
}
