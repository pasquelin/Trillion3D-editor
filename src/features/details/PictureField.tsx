import { useContext } from 'react'
import { useTranslation } from 'react-i18next'
import { DropAimContext } from '@/components/AssetDropTarget'
import { tipOf } from '@/components/fieldDisabled'
import { fileSlot, PICTURE_WORDS } from '@/components/LinkField/fileSlot'
import { LinkField } from '@/components/LinkField/LinkField'
import { useProjectPictures } from '@/hooks/useProjectPictures'
import { PICTURES } from '@shared/domain/asset'
import { modelImageTitle } from '@/model/modelImage'
import type { ImageTemplate } from '@/features/image/imageTemplates'

export type PictureFieldProps = {
  label: string
  /** What the slot does, in one sentence: the tooltip on its name. */
  hint: string
  /** The project path of the image the slot holds, or null. */
  value: string | null
  onChange: (path: string | null) => void
  scId?: string
  /** Several actors edited together hold different images here: « Multiple Values ». */
  mixed?: boolean
  /** What the slot waits on, already worded: greyed, deaf, and its tooltip opens on it. */
  blocked?: string
  /** What « Nouvelle image » starts from (`image.create`'s template); a white texture by default. */
  template?: ImageTemplate
}

/**
 * A slot filled from the project's own pictures — AI Desktop Studio's `PictureField`, on
 * `LinkField` as the studio's is: the list of the project's images, each beside its picture, the
 * picker window (its thumbnail and its browse button), a drop from the Content Browser, and a
 * double-click that opens the chosen one.
 */
export function PictureField({
  label,
  hint,
  value,
  onChange,
  scId,
  mixed,
  blocked,
  template,
}: PictureFieldProps) {
  const { t } = useTranslation()
  const pictures = useProjectPictures(PICTURES)
  // A picture inside a model — the map of a part of a model open as a scene — is no file of the
  // project: it is listed with them, under the model's name and its rank in it.
  const inModel = value && pictures.every(one => one.id !== value) ? modelImageTitle(value) : null
  const options = inModel && value ? [{ id: value, name: inModel }, ...pictures] : pictures
  const aimAt = useContext(DropAimContext)

  return (
    <LinkField
      {...fileSlot(t, PICTURE_WORDS, {
        label,
        value,
        accepts: PICTURES,
        onChange,
        aimAt,
        template,
      })}
      label={label}
      hint={tipOf(hint, blocked)}
      waiting={blocked}
      scId={scId}
      // No choice named where the actors disagree: the list reads « Multiple Values », and the
      // slot can still be emptied for all of them.
      value={mixed ? null : value}
      unnamedLabel={mixed ? t('details.multipleValues') : undefined}
      clearWhenEmpty={mixed}
      options={options}
      onChange={onChange}
    />
  )
}
