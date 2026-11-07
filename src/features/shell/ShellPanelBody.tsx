import { memo, Suspense } from 'react'
import { useTranslation } from 'react-i18next'
import { EmptyState } from '@/components/EmptyState'
import { ErrorBoundary } from '@/components/ErrorBoundary'
import { SectionFoldScope } from '@/components/SectionFoldScope'
import { panelDefinition } from './panelComponents'
import { panelSpec, type PanelId } from './panels'

/**
 * A panel's own content, loaded on demand.
 *
 * Keyed by the tool: the rail swaps one for another on the same element, and a boundary left
 * standing would hand its failure to the tool that replaced it.
 *
 * 🛑 Memoised. The chassis rebuilds its panel content map on every render of the shell — a
 * document opened, a project named — and without this each of those redrew every panel on
 * screen. Measured at 4 of 4; the drag path was already safe.
 */
export const ShellPanelBody = memo(function ShellPanelBody({ tool }: { tool: PanelId }) {
  const { t } = useTranslation()
  const { Content } = panelDefinition(tool)

  return (
    <ErrorBoundary key={tool}>
      {/* Not `null`: a panel arrives through `import()`, and a dock left blank until the chunk
          lands reads as a bug — `EmptyState` says as much of itself. */}
      <Suspense
        fallback={<EmptyState icon={panelSpec(tool).icon} message={t('collection.loading')} />}
      >
        <SectionFoldScope.Provider value={tool}>
          <Content />
        </SectionFoldScope.Provider>
      </Suspense>
    </ErrorBoundary>
  )
})
