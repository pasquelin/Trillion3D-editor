import { useSyncExternalStore } from 'react'
import { useTranslation } from 'react-i18next'
import { SelectField } from '@/components/SelectField'
import { act } from '@/core/actions/registry'
import { onPictureChange, refusalAt } from '@/features/image/imageMenus'
import {
  offerOf,
  PICTURE_SOURCES,
  usePictureOffer,
  type PictureSource,
} from '@/features/image/pictureOffer'
import { HINT_LEFT } from '@/helpers/tooltip'
import { useCanvases } from '@/stores/canvases'

/** What the row reads while nothing of the picture is handed over. */
const NONE = ''

/** Each choice's words, written out: a key built from the value is one no search finds. */
const CHOICES: Record<PictureSource | typeof NONE, string> = {
  [NONE]: 'generation.pictureNone',
  picture: 'generation.pictureWhole',
  layer: 'generation.pictureLayer',
}

/**
 * What of the picture in front the generation is handed (`generator.usePicture`): nothing, the
 * whole as it shows, or its active layer alone — for an image-to-image, a reference, a guide. Its
 * result comes back as a layer of that picture. A choice its picture refuses is greyed, the reason
 * said in the row's tooltip.
 */
export function GeneratorPicture({ path }: { path: string }) {
  const { t } = useTranslation()
  const reading = useCanvases(state => state.entries[path]?.generation ?? null)
  const from = usePictureOffer(state => offerOf(state.offer, reading)?.from ?? NONE)
  const refusals: Record<PictureSource, string | null> = {
    picture: useSyncExternalStore(onPictureChange, () => refusalAt(path, 'sendPicture')),
    layer: useSyncExternalStore(onPictureChange, () => refusalAt(path, 'sendLayer')),
  }
  const refused = PICTURE_SOURCES.map(one => refusals[one]).find(reason => reason !== null)
  const hint = [t('generation.pictureHint'), refused].filter(Boolean).join(' ')

  return (
    <SelectField<PictureSource | typeof NONE>
      label={t('generation.picture')}
      scId="generation.picture"
      value={from}
      options={[
        { value: NONE, label: t(CHOICES[NONE]) },
        ...PICTURE_SOURCES.map(value => ({
          value,
          label: t(CHOICES[value]),
          disabled: refusals[value] !== null,
        })),
      ]}
      onChange={next => act('generator.usePicture', { path, from: next === NONE ? null : next })}
      hint={HINT_LEFT(hint)}
    />
  )
}
