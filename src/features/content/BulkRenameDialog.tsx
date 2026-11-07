import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import { Checkbox } from '@/components/Checkbox'
import { Input } from '@/components/Input'
import { WindowButton } from '@/components/WindowButton'
import { WINDOW_CAPTION } from '@/components/windowStyles'
import { runAction } from '@/core/actions/registry'
import { cn } from '@/helpers/cn'
import { HINT_TOP } from '@/helpers/tooltip'
import { Dialog } from '@/features/shell/Dialog'
import { basename } from '@/vfs/types'
import { renamedPaths, type RenameRule } from './bulkRename'

/** As many names as the preview reads out; the rest is counted. */
const PREVIEWED = 8

type Text = 'prefix' | 'suffix' | 'find' | 'replace'
const TEXTS: readonly Text[] = ['prefix', 'suffix', 'find', 'replace']

/**
 * Several entries renamed at once — a bulk rename: a prefix, a suffix, a text found and
 * replaced, every new name read out before anything moves, then one `files.rename`, so the
 * documents naming them follow as after a single rename.
 */
export function BulkRenameDialog({
  paths,
  onClose,
}: {
  paths: readonly string[]
  onClose: () => void
}) {
  const { t } = useTranslation()
  const [rule, setRule] = useState<RenameRule>({})
  const renames = renamedPaths(paths, rule)
  const changed = renames.filter(({ from, to }) => from !== to)
  // Two entries landing on one name: the second would be refused, so the window says it first.
  const clashing = new Set(
    renames.map(({ to }) => to.toLocaleLowerCase()).filter((to, at, all) => all.indexOf(to) !== at),
  )
  const rename = async () => {
    onClose()
    await runAction('files.rename', { paths, ...rule })
  }

  return (
    <Dialog
      title={t('content.bulkRename.title', { count: paths.length })}
      onClose={onClose}
      actions={
        <>
          <WindowButton size="dialog" variant="secondary" onClick={onClose}>
            {t('common.cancel')}
          </WindowButton>
          <WindowButton
            size="dialog"
            disabled={changed.length === 0 || clashing.size > 0}
            {...(clashing.size > 0
              ? HINT_TOP(t('content.bulkRename.clash'))
              : changed.length === 0
                ? HINT_TOP(t('content.bulkRename.noChange'))
                : undefined)}
            onClick={() => void rename()}
          >
            {t('content.bulkRename.confirm')}
          </WindowButton>
        </>
      }
    >
      <div className="flex flex-col gap-3">
        <div className="grid grid-cols-2 gap-3">
          {TEXTS.map(field => (
            <label key={field} className="flex flex-col gap-1.5">
              <span className={WINDOW_CAPTION}>{t(`content.bulkRename.${field}`)}</span>
              <Input
                autoFocus={field === 'prefix'}
                value={rule[field] ?? ''}
                data-sc={`field:content.bulkRename.${field}`}
                onChange={event => setRule(held => ({ ...held, [field]: event.target.value }))}
              />
            </label>
          ))}
        </div>
        <label className="flex items-center gap-2">
          <Checkbox
            checked={rule.matchCase === true}
            onChange={event => setRule(held => ({ ...held, matchCase: event.target.checked }))}
          />
          <span className={WINDOW_CAPTION}>{t('content.bulkRename.matchCase')}</span>
        </label>
        <ul
          className="m-0 flex list-none flex-col gap-1 p-0"
          aria-label={t('content.bulkRename.preview')}
        >
          {renames.slice(0, PREVIEWED).map(({ from, to }) => (
            <li key={from} className="text-tiny flex min-w-0 items-baseline gap-2">
              <span className="text-muted min-w-0 flex-1 truncate">{basename(from)}</span>
              <span className="text-muted shrink-0">→</span>
              <span
                className={cn(
                  'min-w-0 flex-1 truncate',
                  clashing.has(to.toLocaleLowerCase()) ? 'text-danger' : 'text-text',
                )}
              >
                {basename(to)}
              </span>
            </li>
          ))}
          {renames.length > PREVIEWED && (
            <li className="text-muted text-tiny">
              {t('content.bulkRename.more', { count: renames.length - PREVIEWED })}
            </li>
          )}
        </ul>
        {clashing.size > 0 && (
          <p className="text-danger text-tiny m-0">{t('content.bulkRename.clash')}</p>
        )}
      </div>
    </Dialog>
  )
}
