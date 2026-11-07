import { useTranslation } from 'react-i18next'
import { SETTING_COLUMN } from '@/components/Setting/settingStyles'
import { WINDOW_CAPTION, WINDOW_GROUP_LABEL, WINDOW_HELP } from '@/components/windowStyles'
import { allActions } from '@/core/actions/registry'
import { cn } from '@/helpers/cn'
import { bridgeLink, isLocalPage } from '@/mcp/bridgeClient'
import { useEditorStore } from '@/stores/editor'
import { mcpCommand } from './mcpConnection'

/** The one list skin these three runs share, so they cannot drift apart on the same screen. */
const LIST = 'list-inside space-y-1'

/**
 * What no descriptor can express about the way in for an AI — AI Desktop Studio's `McpSettings`,
 * with the editor's facts: whether a bridge drives this tab, what to do to plug one in (the
 * bridge of this checkout on the developer's machine, the visitor's own on the published site),
 * what a client can then do, and what guards it.
 */
export function McpSettings() {
  const { t } = useTranslation()
  const bridge = useEditorStore(state => state.bridge)
  const local = isLocalPage()
  // Read at render: the state above changes with the link, and re-renders this with it.
  const address = bridgeLink()?.http ?? ''

  return (
    <div className={cn(SETTING_COLUMN, 'mt-6 gap-6')}>
      <p className={WINDOW_HELP}>
        {bridge === 'connected'
          ? t('settings.mcpListening', { address })
          : bridge === 'disabled'
            ? t('settings.mcpClosed')
            : t('settings.mcpSearching')}
      </p>

      <section>
        <h3 className={WINDOW_GROUP_LABEL}>{t('settings.mcpHowTo')}</h3>
        {/* Copy first, switch on last: the line holds this site's address, nothing else. */}
        <ol className={cn(WINDOW_CAPTION, LIST, 'list-decimal')}>
          {local ? (
            <>
              <li>{t('help.mcp.step1')}</li>
              <li>{t('help.mcp.step2')}</li>
              <li>{t('help.mcp.step3')}</li>
            </>
          ) : (
            <>
              <li>{t('help.mcp.siteCopy')}</li>
              <li>{t('help.mcp.sitePaste')}</li>
              <li>{t('help.mcp.siteConnect')}</li>
            </>
          )}
        </ol>
        {/* What the Copy line above hands over, shown as well: a command is pasted into a
            terminal, and nobody should have to paste one unread. */}
        <code className={cn(WINDOW_CAPTION, 'mt-2 block font-mono break-all select-all')}>
          {mcpCommand()}
        </code>
        <p className={cn(WINDOW_HELP, 'mt-2')}>
          {t('help.mcp.count', { count: allActions().length })}
        </p>
      </section>

      <section>
        <h3 className={WINDOW_GROUP_LABEL}>{t('settings.mcpExamples')}</h3>
        <ul className={cn(WINDOW_CAPTION, LIST, 'list-disc')}>
          <li>{t('settings.mcpExampleLevel')}</li>
          <li>{t('settings.mcpExampleScript')}</li>
          <li>{t('settings.mcpExampleCheck')}</li>
        </ul>
      </section>

      <section>
        <h3 className={WINDOW_GROUP_LABEL}>{t('settings.mcpGuards')}</h3>
        <ul className={cn(WINDOW_CAPTION, LIST, 'list-disc')}>
          <li>{t('settings.mcpGuardLocal')}</li>
          <li>{t('settings.mcpGuardOrigin')}</li>
          <li>{t('settings.mcpGuardToken')}</li>
          <li>{t('settings.mcpGuardLog')}</li>
        </ul>
      </section>
    </div>
  )
}
