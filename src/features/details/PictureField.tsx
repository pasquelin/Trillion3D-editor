import { useContext, useMemo } from 'react'
import { useTranslation } from 'react-i18next'
import { mdiImagePlusOutline } from '@mdi/js'
import { DropAimContext } from '@/components/AssetDropTarget'
import { AssetField } from '@/components/AssetField/AssetField'
import { landMade } from '@/components/AssetField/assetLanding'
import { tipOf } from '@/components/fieldDisabled'
import { act } from '@/core/actions/registry'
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
 * A slot filled from the project's own pictures — AI Desktop Studio's `PictureField`, on the
 * editor's one asset field: the project's images, a picture painted for the slot (« New
 * picture », made by `image.create` and put in it as a drop lands), and a picture inside a model,
 * listed by the model's name and its rank in it.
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
  const aimAt = useContext(DropAimContext)
  // A picture inside a model — the map of a part of a model open as a scene — is no file of the
  // project: it is listed with them, under the model's name and its rank in it.
  const inModel = value ? modelImageTitle(value) : null
  const extras = useMemo(
    () => (inModel && value ? [{ id: value, name: inModel, file: false }] : undefined),
    [inModel, value],
  )

  return (
    <AssetField
      label={label}
      hint={tipOf(hint, blocked)}
      waiting={blocked}
      scId={scId}
      accepts={PICTURES}
      extras={extras}
      // No choice named where the actors disagree: the field reads « Multiple Values », and can
      // still be emptied for all of them.
      value={mixed ? null : value}
      unnamedLabel={mixed ? t('details.multipleValues') : undefined}
      onChange={onChange}
      open={
        inModel && value
          ? {
              label: t('assets.field.open'),
              hint: t('assets.field.openHint'),
              run: () => act('image.open', { path: value }, 'ui'),
            }
          : undefined
      }
      create={[
        {
          label: t('inspector.newPicture'),
          hint: t('inspector.newPictureHint'),
          icon: mdiImagePlusOutline,
          // Named after the slot, made and opened by the action an agent runs, then put in it.
          run: () => void landMade(aimAt, 'image.create', { name: label, template }, onChange),
        },
      ]}
    />
  )
}
