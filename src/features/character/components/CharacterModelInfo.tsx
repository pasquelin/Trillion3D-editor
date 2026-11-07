import { mdiImageOutline } from '@mdi/js'
import { useEffect, useState, type ReactNode } from 'react'
import { useTranslation } from 'react-i18next'
import { Button } from '@/components/Button'
import { CategoryRows } from '@/components/CategoryPanel/CategoryRows'
import { IconTile } from '@/components/IconTile'
import { PropertyRow } from '@/components/PropertyRow'
import { PropertySection } from '@/components/PropertySection'
import { QuietNote } from '@/components/QuietNote'
import { Row } from '@/components/Row'
import { Thumbnail } from '@/components/Thumbnail'
import { act } from '@/core/actions/registry'
import { askConfirm } from '@/features/shell/dialogStore'
import { HINT_LEFT } from '@/helpers/tooltip'
import { formatDecimal } from '@/helpers/format'
import { useBytes } from '@/hooks/useBytes'
import { useFilesAnswer } from '@/hooks/useFilesAnswer'
import { useSectionFold } from '@/hooks/useSectionFold'
import { isKeptOriginal, modelNameOf } from '@/model/compiledModel'
import { writeLog } from '@/stores/editor'
import { projectUrl } from '@/vfs/projectUrls'
import { messageOf } from '@shared/guards'
import { modelInfoOf, useCharacterView } from '../characterDocs'
import { hasOriginal } from '../sourceFile'
import { CharacterMaterials } from './CharacterMaterials'
import type { ModelInfo } from '../modelInfo'
import type { SourceImage } from '../modelSource'

/** The hues their kinds wear in the Content Browser (`KIND_INK`). */
const IMAGE_TINT = { ink: 'text-domain-image', tile: 'bg-domain-image/15' }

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

/** One picture of the source: from its file, or from the bytes it holds, let go when it leaves. */
function SourcePicture({ source }: { source: SourceImage }) {
  const [url, setUrl] = useState<string>()
  useEffect(() => {
    const { picture, mime } = source
    if (!picture) return
    if ('path' in picture) return setUrl(projectUrl(picture.path))
    const made = URL.createObjectURL(new Blob([picture.bytes], { type: mime }))
    setUrl(made)
    return () => URL.revokeObjectURL(made)
  }, [source])
  return <Thumbnail url={url} />
}

/** A section of rows to read, standing as those of the panels of things to add. */
function InfoRows({ title, scId, children }: { title: string; scId: string; children: ReactNode }) {
  const { open, toggle } = useSectionFold(true)
  return (
    <CategoryRows title={title} open={open} toggle={toggle} scId={scId} role="list">
      {children}
    </CategoryRows>
  )
}

/** One of them: the row of those panels, with nothing to press. */
function InfoRow({
  media,
  title,
  subtitle,
}: {
  media: ReactNode
  title: string
  subtitle: string
}) {
  return (
    <div role="listitem">
      <Row media={media} title={title} subtitle={subtitle} />
    </div>
  )
}

/** The way back to the source as it first was, once an edit has been written into it. */
function RestoreOriginal({ path }: { path: string }) {
  const { t } = useTranslation()
  const shown = useFilesAnswer(() => hasOriginal(path), {
    none: false,
    // `hasOriginal` answers no rather than fail.
    failed: () => undefined,
    deps: [path],
    touches: change => isKeptOriginal(change.path),
  })
  if (!shown) return null
  return (
    <Button
      {...HINT_LEFT(t('character.info.restoreOriginalHint'))}
      onClick={async () => {
        const yes = await askConfirm(
          t('character.info.restoreTitle'),
          t('character.info.restoreConfirm'),
          t('character.info.restoreDo'),
          true,
        )
        if (yes) act('character.restoreSource', { model: path })
      }}
    >
      {t('character.info.restoreOriginal')}
    </Button>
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
        <RestoreOriginal path={path} />
      </PropertySection>
      {info && info.materials.length > 0 && (
        <CharacterMaterials path={path} materials={info.materials} stale={info.stale} />
      )}
      {images.length > 0 && (
        <InfoRows
          title={t('character.info.textures', { count: images.length })}
          scId="character.textures"
        >
          {images.map(({ image, source, slots, width, height }, at) => (
            <InfoRow
              key={image}
              media={
                source?.picture ? (
                  <SourcePicture source={source} />
                ) : (
                  <IconTile icon={mdiImageOutline} {...IMAGE_TINT} />
                )
              }
              title={source?.name ?? t('character.info.textureAt', { rank: at + 1 })}
              subtitle={[t('character.info.size', { width, height }), slotWords(slots)]
                .filter(Boolean)
                .join(' · ')}
            />
          ))}
        </InfoRows>
      )}
    </>
  )
}
