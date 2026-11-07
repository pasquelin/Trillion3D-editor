import { useTranslation } from 'react-i18next'
import type { CloudAsset } from '@shared/domain/cloudAsset'
import { PropertyRow } from '@/components/PropertyRow'
import { PropertySection } from '@/components/PropertySection'
import { SectionFoldScope } from '@/components/SectionFoldScope'
import { ROW_DETAIL } from '@/components/styles'
import { formatDuration } from '@/engines/timeline/timecode'
import { formatBytes, formatMoment } from '@/helpers/format'

/**
 * What one row of the library opens onto — ADS's `AssetDetails` and `CloudAssetInspector`: what the
 * library says of an asset nothing here holds yet, the prompt above all, the field someone weighs
 * before spending a download. Outside the panel's fold order: these sections answer to no button.
 */
export function CloudAssetInspector({ asset }: { asset: CloudAsset }) {
  const { t, i18n } = useTranslation()
  const { durationSeconds, width, height, bytes, generation } = asset

  return (
    <SectionFoldScope.Provider value={null}>
      <section className={ROW_DETAIL} aria-label={t('assets.details')}>
        <PropertySection title={t('inspector.identity')} scId="asset.identity">
          <PropertyRow label={t('inspector.name')}>
            <span className="block w-full truncate">{asset.name}</span>
          </PropertyRow>
          {durationSeconds !== undefined && (
            <PropertyRow label={t('inspector.duration')}>
              {/* The library counts in seconds, the timecodes in microseconds. */}
              {formatDuration(durationSeconds * 1_000_000)}
            </PropertyRow>
          )}
          {width !== undefined && height !== undefined && (
            <PropertyRow label={t('inspector.dimensions')}>
              {width} × {height}
            </PropertyRow>
          )}
          {bytes !== undefined && (
            <PropertyRow label={t('inspector.size')}>
              {formatBytes(bytes, unit => t(`units.${unit}`), i18n.language)}
            </PropertyRow>
          )}
          <PropertyRow label={t('inspector.created')}>
            {formatMoment(asset.createdAt, i18n.language, 'local')}
          </PropertyRow>
        </PropertySection>
        {generation && (
          <PropertySection title={t('inspector.generation')} scId="asset.generation">
            <PropertyRow label={t('inspector.model')}>{generation.modelLabel}</PropertyRow>
            {generation.seed !== undefined && (
              <PropertyRow label={t('inspector.seed')}>{generation.seed}</PropertyRow>
            )}
            {generation.prompt && (
              <PropertyRow label={t('inspector.prompt')} shape="stacked">
                <p className="text-text bg-surface text-tiny rounded-(--radius-sc-sm) p-1.5 whitespace-pre-wrap select-text">
                  {generation.prompt}
                </p>
              </PropertyRow>
            )}
          </PropertySection>
        )}
      </section>
    </SectionFoldScope.Provider>
  )
}
