import { memo, useContext } from 'react'
import { useTranslation } from 'react-i18next'
import { DropAimContext } from '@/components/AssetDropTarget'
import { fileSlot, type FileSlotWords } from '@/components/LinkField/fileSlot'
import { LinkField } from '@/components/LinkField/LinkField'
import { PropertySection } from '@/components/PropertySection'
import { act } from '@/core/actions/registry'
import { HINT_LEFT } from '@/helpers/tooltip'
import { SKY_SOURCE_KINDS } from '@/model/skybox'
import { useSkyFiles } from '../useSkyOptions'

/** A sky's own words for the slot: it is made of a picture or a 360° video. */
const SKY_SOURCE_WORDS: FileSlotWords = {
  none: 'inspector.noTexture',
  missing: 'skybox.sourceNotFound',
  clear: 'skybox.clearSource',
  clearHint: 'skybox.clearSourceHint',
  press: { label: 'skybox.pickSource', hint: 'skybox.pickSourceHint' },
  browse: 'skybox.browseSource',
  browseHint: 'skybox.browseSourceHint',
  open: 'skybox.openSource',
  openHint: 'skybox.openSourceHint',
  action: 'files.open',
  create: { label: 'skybox.newSource', hint: 'skybox.newSourceHint', action: 'image.create' },
}

/**
 * The panorama this sky is made of, as ADS's `SkyboxInspectorSource` draws it: the project's
 * pictures, the picker, a drop. A slot of project files (`fileSlot`) in a sky's words, taking what
 * `PictureField` does not: a 360° video, listed, picked and dropped like a picture.
 *
 * `memo` for ADS's reason: Details redraws on every frame a slider drag emits, and this subtree
 * lists every picture the project holds.
 */
export const SkyboxDetailsSource = memo(function SkyboxDetailsSource({
  path,
  source,
}: {
  path: string
  source: string | null
}) {
  const { t } = useTranslation()
  const options = useSkyFiles(source)
  const aimAt = useContext(DropAimContext)
  const label = t('skybox.panorama')

  const place = (chosen: string | null): void =>
    act('skybox.setSource', { path, source: chosen }, 'ui')

  return (
    <PropertySection title={t('skybox.source')} scId="skybox.source">
      <LinkField
        {...fileSlot(t, SKY_SOURCE_WORDS, {
          label,
          value: source,
          accepts: SKY_SOURCE_KINDS,
          onChange: place,
          aimAt,
          template: 'sky',
        })}
        label={label}
        hint={HINT_LEFT(t('skybox.panoramaHint'))}
        scId="skybox.source"
        value={source}
        options={options}
        onChange={place}
      />
    </PropertySection>
  )
})
