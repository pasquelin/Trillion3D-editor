import { mdiFolderSearchOutline } from '@mdi/js'
import { useTranslation } from 'react-i18next'
import { PropertyRow } from '@/components/PropertyRow'
import { PropertySection } from '@/components/PropertySection'
import { ToolButton } from '@/components/ToolButton'
import { act } from '@/core/actions/registry'
import { formatBytes, formatMoment } from '@/helpers/format'
import { HINT_TOP, TIP_LEFT } from '@/helpers/tooltip'
import type { FileInfo, FileReference } from '../fileInfo'
import type { FileInfoSectionId } from './sections'
import { SizeMap } from './SizeMap'

type Translate = ReturnType<typeof useTranslation>['t']

type FileInfoWindowBodyProps = {
  id: FileInfoSectionId
  info: FileInfo
  /** Shows another file in this window: a citation followed, as the Reference Viewer recentres. */
  onFollow: (path: string) => void
}

/** One run of a file's information, in the inspector's own two columns — ADS's body. */
export function FileInfoWindowBody({ id, info, onFollow }: FileInfoWindowBodyProps) {
  const { t, i18n } = useTranslation()
  if (id === 'uses') return usesSection(info.usedBy, t, onFollow)
  if (id === 'dependencies') return dependenciesSection(info.uses, t, onFollow)
  if (id === 'sizeMap') return <SizeMap info={info} onFollow={onFollow} />
  return generalSection(info, i18n.language, t)
}

/**
 * One citation: its path a press that recentres the window on it — the references are nodes one
 * walks through — and, at the end, the way to the file in the Content Browser.
 */
function ReferenceRow({
  use,
  onFollow,
  t,
}: {
  use: FileReference
  onFollow: (path: string) => void
  t: Translate
}) {
  return (
    <PropertyRow
      label={t(`content.kinds.${use.type}`)}
      shape="path"
      actions={
        <ToolButton
          icon={mdiFolderSearchOutline}
          label={t('fileInfo.reveal')}
          description={t('fileInfo.revealHint')}
          tooltip={TIP_LEFT}
          variant="header"
          onClick={() => act('files.reveal', { path: use.path }, 'ui')}
        />
      }
    >
      <button
        type="button"
        data-sc={`field:fileInfo.follow.${use.path}`}
        {...HINT_TOP(t('fileInfo.followHint'))}
        onClick={() => onFollow(use.path)}
        className="text-text truncate-start w-full cursor-pointer border-none bg-transparent p-0 text-start hover:underline"
      >
        {use.path}
      </button>
    </PropertyRow>
  )
}

/**
 * Which documents cite this file — ADS's « Utilisé par », each row labelled by the document's kind:
 * what a person needs before they move or delete the file is which of their documents would notice.
 * A citation is a project path a document stores, as the move rewriter reads them.
 */
function usesSection(
  usedBy: readonly FileReference[],
  t: Translate,
  onFollow: (path: string) => void,
) {
  return (
    <PropertySection title={t('fileInfo.sections.uses')} scId="fileInfo.uses">
      {usedBy.length === 0 ? (
        <PropertyRow label={t('fileInfo.documents')}>{t('fileInfo.usedByNone')}</PropertyRow>
      ) : (
        usedBy.map(use => <ReferenceRow key={use.path} use={use} onFollow={onFollow} t={t} />)
      )}
    </PropertySection>
  )
}

/** The references the other way: the files this one cites, and so needs to work. */
function dependenciesSection(
  uses: readonly FileReference[],
  t: Translate,
  onFollow: (path: string) => void,
) {
  return (
    <PropertySection title={t('fileInfo.sections.dependencies')} scId="fileInfo.dependencies">
      {uses.length === 0 ? (
        <PropertyRow label={t('fileInfo.documents')}>{t('fileInfo.usesNone')}</PropertyRow>
      ) : (
        uses.map(use => <ReferenceRow key={use.path} use={use} onFollow={onFollow} t={t} />)
      )}
    </PropertySection>
  )
}

function generalSection(info: FileInfo, language: string, t: Translate) {
  const bytes = (count: number) => formatBytes(count, unit => t(`units.${unit}`), language)
  return (
    <PropertySection title={t('fileInfo.sections.general')} scId="fileInfo.general">
      <PropertyRow label={t('inspector.name')}>{info.name}</PropertyRow>
      <PropertyRow label={t('inspector.kind')}>{t(`fileInfo.kind.${info.kind}`)}</PropertyRow>
      {info.type !== 'folder' && (
        <PropertyRow label={t('fileInfo.type')}>{t(`content.kinds.${info.type}`)}</PropertyRow>
      )}
      <PropertyRow label={t('inspector.path')} shape="path">
        {info.path}
      </PropertyRow>
      {/* A folder's own entry says nothing about what it holds; a model's is what it weighs. */}
      {info.bytes !== null && (
        <PropertyRow label={t('inspector.size')}>{bytes(info.bytes)}</PropertyRow>
      )}
      {/* The Size Map, read as one number: what loading this asset brings in with it. */}
      {info.totalBytes !== null && info.uses.length > 0 && (
        <PropertyRow label={t('fileInfo.totalSize')}>{bytes(info.totalBytes)}</PropertyRow>
      )}
      {info.modified > 0 && (
        <PropertyRow label={t('fileInfo.modified')}>
          {formatMoment(new Date(info.modified).toISOString(), language, 'local')}
        </PropertyRow>
      )}
    </PropertySection>
  )
}
