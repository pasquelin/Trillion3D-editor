import { useEffect, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { LinkField } from '@/components/LinkField/LinkField'
import { PICTURE_WORDS } from '@/components/LinkField/fileSlot'
import { PropertyRow } from '@/components/PropertyRow'
import { PropertySection } from '@/components/PropertySection'
import { QuietNote } from '@/components/QuietNote'
import { act } from '@/core/actions/registry'
import { HINT_LEFT } from '@/helpers/tooltip'
import { formatDecimal } from '@/helpers/format'
import { useBytes } from '@/hooks/useBytes'
import { modelNameOf } from '@/model/compiledModel'
import type { ModelImageRefusal } from '@/model/modelImage'
import { writeLog } from '@/stores/editor'
import { messageOf } from '@shared/guards'
import { modelInfoOf, useCharacterView } from '../characterDocs'
import { CharacterMaterials } from './CharacterMaterials'
import type { ModelInfo } from '../modelInfo'
import type { SourceImage } from '../modelSource'

/** The model's numbers, read once its tab has loaded it; null until then, or if that failed. */
function useModelInfo(path: string): ModelInfo | null {
  const [info, setInfo] = useState<ModelInfo | null>(null)
  const { world } = useCharacterView(path)
  useEffect(() => {
    let live = true
    void modelInfoOf(path)
      .catch((error: unknown) => {
        writeLog('warning', 'character', messageOf(error))
        return null
      })
      .then(next => {
        if (live) setInfo(next)
      })
    return () => {
      live = false
    }
  }, [path, world])
  return info
}

/** Why a picture the image editor cannot paint is greyed, by why it is refused. */
const REFUSED: Record<ModelImageRefusal, string> = {
  compressed: 'character.info.editImageCompressed',
  unknown: 'character.info.editImageUnknown',
  unwritable: 'character.info.editImageUnwritable',
}

/**
 * One texture of the model, on the slot every picture of Details wears (`LinkField`): what reads
 * it, its picture and name; opened, the image editor paints it, saved into the source and the model
 * compiled again. Greyed, the tooltip says why it cannot be painted: no glTF source, a source
 * changed since the compile, a picture the image editor cannot paint or write back.
 */
function TextureField(props: {
  label: string
  name: string
  source: SourceImage | null
  stale: boolean
  size: string
}) {
  const { label, name, source, stale, size } = props
  const { t } = useTranslation()
  const reason = stale
    ? t('character.info.editImageStale')
    : !source
      ? t('character.info.editImageNoSource')
      : source.refusal
        ? t(REFUSED[source.refusal.kind])
        : null
  const id = source?.path ?? name
  return (
    <LinkField
      label={label}
      value={id}
      // Its picture by the path that names it in its source, which the project serves.
      options={[{ id, name }]}
      files
      // One picture of the file, painted rather than swapped: nothing else to choose.
      onChange={() => undefined}
      missingLabel={name}
      clearLabel={t(PICTURE_WORDS.clear)}
      clearHint={t(PICTURE_WORDS.clearHint)}
      hint={HINT_LEFT([size, reason ?? t('character.info.editImageHint')].join(' · '))}
      open={
        reason === null && source
          ? {
              label: t('character.info.editImage'),
              hint: t('character.info.editImageHint'),
              run: () => act('image.open', { path: source.path }),
            }
          : undefined
      }
    />
  )
}

/**
 * What a model is made of, at the head of its Details: its numbers, its materials to change, its
 * textures with a picture of each. Only what it has: no row for a memory no image takes, no section
 * for what is not there.
 */
export function CharacterModelInfo({ path }: { path: string }) {
  const { t, i18n } = useTranslation()
  const bytes = useBytes()
  const info = useModelInfo(path)
  const number = (value: number): string => formatDecimal(value, i18n.language, { digits: 0 })
  const slotWords = (slots: readonly string[]) =>
    slots.map(slot => t(`character.info.slots.${slot}`)).join(' · ')

  const images = info?.images ?? []

  return (
    <>
      <PropertySection title={t('inspector.model')} scId="character.model">
        <PropertyRow label={t('character.info.name')}>{modelNameOf(path)}</PropertyRow>
        {info && (
          <>
            <PropertyRow label={t('character.info.skeleton')}>
              {info.bones > 0
                ? t('character.info.bones', { count: info.bones })
                : t('character.info.noSkeleton')}
            </PropertyRow>
            <PropertyRow label={t('character.info.triangles')}>
              {number(info.triangles)}
            </PropertyRow>
            <PropertyRow label={t('character.info.vertices')}>{number(info.vertices)}</PropertyRow>
            <PropertyRow label={t('character.info.draws')}>{number(info.draws)}</PropertyRow>
            {info.imageBytes > 0 && (
              <PropertyRow label={t('character.info.imageMemory')}>
                {bytes(info.imageBytes)}
              </PropertyRow>
            )}
          </>
        )}
        {info?.stale && <QuietNote>{t('character.info.staleSource')}</QuietNote>}
      </PropertySection>
      {info && info.materials.length > 0 && (
        <CharacterMaterials path={path} materials={info.materials} />
      )}
      {images.length > 0 && (
        <PropertySection
          title={t('character.info.textures', { count: images.length })}
          scId="character.textures"
        >
          {images.map(({ image, source, slots, width, height }, at) => {
            const name = source?.name ?? t('character.info.textureAt', { rank: at + 1 })
            return (
              <TextureField
                key={image}
                label={slots.length ? slotWords(slots) : name}
                name={name}
                source={source}
                stale={info?.stale ?? false}
                // The source's own size, what the image editor opens, else the compiled one.
                size={t('character.info.size', source?.size ?? { width, height })}
              />
            )
          })}
        </PropertySection>
      )}
    </>
  )
}
