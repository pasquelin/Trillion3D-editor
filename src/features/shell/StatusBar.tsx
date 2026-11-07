import { mdiRobotOutline } from '@mdi/js'
import { usePanels } from '@pasquelin/panels'
import { useEffect, useState, useSyncExternalStore } from 'react'
import { useTranslation } from 'react-i18next'
import { Button } from '@/components/Button'
import { StatusFlyout } from '@/components/StatusFlyout'
import { STATUS_BUTTON } from '@/components/styles'
import { UiIcon } from '@/components/UiIcon'
import { onAction, type ActionEvent } from '@/core/actions/registry'
import { cn } from '@/helpers/cn'
import { timeAgo } from '@/helpers/relativeTime'
import { HINT_TOP } from '@/helpers/tooltip'
import { bridgeLink, onBridgeLink } from '@/mcp/bridgeClient'
import { ActivityStatus } from '@/features/log/ActivityStatus'
import { useEditorStore, type BridgeState } from '@/stores/editor'
import { useLevelStore } from '@/stores/level'
import { useProjectStore } from '@/stores/project'
import { COMMANDS } from './commands'
import { Footer } from './Footer'
import { JobsStatus } from './JobsStatus'
import { panelSpec, type PanelId } from './panels'
import { TasksStatus } from './TasksStatus'

/**
 * The status bar on the studio's `Footer`: the Content Browser and Output Log drawers ahead of
 * where the level lives, and on the right its counts and the AI connection.
 */
export function StatusBar() {
  const { t } = useTranslation()
  const record = useProjectStore(state => state.record)
  const path = useLevelStore(state => state.path)
  const actors = useLevelStore(state => state.level?.actors.length ?? 0)
  const selected = useLevelStore(state => state.selection.length)

  return (
    <Footer
      start={
        <>
          <DrawerButton panel="content" />
          <DrawerButton panel="log" />
        </>
      }
      left={
        record
          ? `${t(record.storage === 'opfs' ? 'project.inBrowser' : 'project.onDisk')} · ${path ?? t('common.noLevel')}`
          : t('common.noProject')
      }
      right={
        <>
          {path && <span>{t('status.actors', { count: actors, selected })}</span>}
          <BridgeStatus />
          <JobsStatus />
          <TasksStatus />
          <ActivityStatus />
        </>
      }
    />
  )
}

/** A panel of the bottom band, put up or away from the line: a drawer. */
function DrawerButton({ panel }: { panel: PanelId }) {
  const { t } = useTranslation()
  const { toggle, isShown } = usePanels<PanelId>()
  const shown = isShown(panel)
  const spec = panelSpec(panel)

  return (
    <button
      type="button"
      aria-pressed={shown}
      {...HINT_TOP(t(spec.hint))}
      // The line never fills a button: the one in force only takes the text's ink.
      className={cn(STATUS_BUTTON, shown && 'text-text')}
      onClick={() => toggle(panel)}
    >
      <UiIcon path={spec.icon} size={12} />
      {t(spec.title)}
    </button>
  )
}

const subscribeLink = (change: () => void) => onBridgeLink(() => change())

/**
 * The AI connection, in the status line. Only where the page looks for a bridge: on the
 * published site, once « Connecter Claude » is on (Help › Connect an AI).
 */
function BridgeStatus() {
  const { t } = useTranslation()
  const bridge = useEditorStore(state => state.bridge)
  const activity = useEditorStore(state => state.agentActivity)
  const [last, setLast] = useState<ActionEvent | null>(null)
  // Bumped to close the panel: its button opens a modal, and the flyout would sit over it.
  const [shut, setShut] = useState(0)

  useEffect(
    () =>
      onAction(event => {
        if (event.source === 'mcp' || event.source === 'webmcp') setLast(event)
      }),
    [],
  )

  if (bridge === 'disabled') return null

  return (
    <StatusFlyout
      key={shut}
      label={t('status.bridgeOpen')}
      hint={t('status.bridgeOpenHint')}
      face={
        <>
          <UiIcon path={mdiRobotOutline} size={12} />
          <span className="max-w-48 truncate">{activity ?? t(`status.bridge.${bridge}`)}</span>
        </>
      }
      panel={
        <BridgePanel
          bridge={bridge}
          last={last}
          onSetup={() => {
            setShut(count => count + 1)
            COMMANDS.mcpSetup()
          }}
        />
      }
    />
  )
}

function BridgePanel({
  bridge,
  last,
  onSetup,
}: {
  bridge: Exclude<BridgeState, 'disabled'>
  last: ActionEvent | null
  onSetup: () => void
}) {
  const { t, i18n } = useTranslation()
  const link = useSyncExternalStore(subscribeLink, bridgeLink)
  const state =
    bridge === 'connected'
      ? t('mcp.connected', { version: link?.version ?? '?' })
      : bridge === 'connecting'
        ? t('status.bridgeLooking')
        : t('mcp.unavailable')

  return (
    <div className="text-tiny flex w-80 flex-col gap-2 p-2">
      <p className="text-text">{state}</p>
      <p className="text-muted">
        {last
          ? t('status.lastAction', {
              action: last.name,
              when: timeAgo(new Date(last.at).toISOString(), i18n.language),
            })
          : t('status.noAction')}
      </p>
      <Button className="self-start" {...HINT_TOP(t('menus.hints.mcpSetup'))} onClick={onSetup}>
        {t('menus.items.mcpSetup')}
      </Button>
    </div>
  )
}
