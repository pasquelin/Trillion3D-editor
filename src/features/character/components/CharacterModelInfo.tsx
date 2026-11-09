import { mdiImageEditOutline, mdiImageOutline } from '@mdi/js'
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
import { ToolButton } from '@/components/ToolButton'
import { act } from '@/core/actions/registry'
import { askConfirm } from '@/features/shell/dialogStore'
import { HINT_LEFT, TIP_LEFT } from '@/helpers/tooltip'
import { formatDecimal } from '@/helpers/format'
import { useBytes } from '@/hooks/useBytes'
import { useFilesAnswer } from '@/hooks/useFilesAnswer'
import { useSectionFold } from '@/hooks/useSectionFold'
import { isKeptOriginal, modelNameOf } from '@/model/compiledModel'
import type { ModelImageRefusal } from '@/model/modelImage'
import { writeLog } from '@/stores/editor'
import { useProjectStore } from '@/stores/project'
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

/**
 * One picture of the source: from its file — of the project open, whose id its URL names —, or
 * from the bytes it holds, let go when it leaves.
 */
function SourcePicture({ source }: { source: SourceImage }) {
  const [url, setUrl] = useState<string>()
  const project = useProjectStore(state => state.record?.id)
  useEffect(() => {
    const { picture, mime } = source
    if (!picture) return
    if ('path' in picture) return setUrl(projectUrl(picture.path, project) ?? undefined)
    const made = URL.createObjectURL(new Blob([picture.bytes], { type: mime }))
    setUrl(made)
    return () => URL.revokeObjectURL(made)
  }, [source, project])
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

/** One of them: the row of those panels, and what it opens, if anything. */
function InfoRow({
  media,
  title,
  subtitle,
  actions,
}: {
  media: ReactNode
  title: string
  subtitle: string
  actions?: ReactNode
}) {
  return (
    <div role="listitem">
      <Row media={media} title={title} subtitle={subtitle} actions={actions} />
    </div>
  )
}

/** Why a picture the image editor cannot paint is greyed, by why it is refused. */
const REFUSED: Record<ModelImageRefusal, string> = {
  compressed: 'character.info.editImageCompressed',
  unknown: 'character.info.editImageUnknown',
  unwritable: 'character.info.editImageUnwritable',
}

/**
 * The image editor, opened on a picture of the model's source: painted there, saved into the
 * source, and the model compiled again. Greyed, it says why: no glTF source, a source changed since
 * the compile, a picture the image editor cannot paint or write back.
 */
function EditImage({ source, stale }: { source: SourceImage | null; stale: boolean }) {
  const { t } = useTranslation()
  const reason = stale
    ? t('character.info.editImageStale')
    : !source
      ? t('character.info.editImageNoSource')
      : source.refusal
        ? t(REFUSED[source.refusal.kind])
        : null
  return (
    <ToolButton
      icon={mdiImageEditOutline}
      label={t('character.info.editImage')}
      description={[reason, t('character.info.editImageHint')].filter(Boolean).join(' ')}
      tooltip={TIP_LEFT}
      variant="row"
      disabled={reason !== null}
      onClick={() => source && act('image.open', { path: source.path })}
    />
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
        <CharacterMaterials path={path} materials={info.materials} />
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
              // The source's own size, what the image editor opens, else the compiled one.
              subtitle={[
                t('character.info.size', source?.size ?? { width, height }),
                slotWords(slots),
              ]
                .filter(Boolean)
                .join(' · ')}
              actions={<EditImage source={source} stale={info?.stale ?? false} />}
            />
          ))}
        </InfoRows>
      )}
    </>
  )
}
