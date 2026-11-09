import { mdiCubeOutline, mdiFolderOutline } from '@mdi/js'
import { useMemo, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { PropertySection } from '@/components/PropertySection'
import { Row } from '@/components/Row'
import { Spinner } from '@/components/Spinner'
import { Tree, type TreeNode } from '@/components/Tree'
import { WindowFailure } from '@/components/WindowFailure'
import { WindowNote } from '@/components/WindowNote'
import { foldTreeBranch } from '@/helpers/treeExpansion'
import { objectSettingsOf, type Options } from './hlodModel'
import { ModelObjectDetails } from './ModelObjectDetails'
import { objectKeyOf, type ModelObject, type ObjectsRead } from './sourceObjects'

/** Past this many nodes, the tree opens on its roots alone. */
const OPEN_ALL = 300

type ObjectItem = TreeNode & { node: ModelObject }

type ModelObjectsProps = {
  model: string
  source: string | null
  /** The source's objects as the window reads them (`useModelObjects`), once for the window. */
  read: ObjectsRead
  effective: Options
}

/**
 * The model's objects as the Outliner draws actors — its source's nodes as the compiler lists
 * them, whatever the format, children under their parent — and the selected one's details beside
 * them, as Details sits beside the Outliner. Read from the source and never written to it.
 */
export function ModelObjects({ model, source, read, effective }: ModelObjectsProps) {
  const { t } = useTranslation()
  const nodes = read.nodes
  const items = useMemo<ObjectItem[]>(
    () =>
      (nodes ?? []).map(node => ({
        id: String(node.index),
        parentId: node.parent === null ? null : String(node.parent),
        node,
      })),
    [nodes],
  )
  const parents = useMemo(
    () => new Set(items.flatMap(item => (item.parentId === null ? [] : [item.parentId]))),
    [items],
  )
  const [folds, setFolds] = useState<{ of: readonly ObjectItem[]; open: ReadonlySet<string> }>()
  const expanded =
    folds?.of === items
      ? folds.open
      : new Set(
          items.length <= OPEN_ALL
            ? parents
            : items.filter(item => !item.parentId).map(item => item.id),
        )
  const [selected, setSelected] = useState<string | null>(null)
  const chosen = items.find(item => item.id === selected)?.node ?? null

  const toggle = (id: string) => {
    const next = new Set(expanded)
    setFolds({
      of: items,
      open: next.delete(id) ? foldTreeBranch(items, expanded, id) : next.add(id),
    })
  }

  const body = () => {
    if (!source) return <WindowNote>{t('compile.inspector.noSource')}</WindowNote>
    if (read.blocked) return <WindowNote>{t('compile.inspector.objectsBlocked')}</WindowNote>
    if (read.error)
      return (
        <WindowFailure>{t('compile.inspector.objectsFailed', { error: read.error })}</WindowFailure>
      )
    if (!nodes) return <Spinner label={t('common.loading')} />
    if (!nodes.length) return <WindowNote>{t('compile.inspector.noObjects')}</WindowNote>
    return (
      <div className="flex min-h-0 gap-3">
        <div className="border-base-300 h-80 w-1/2 shrink-0 rounded border">
          <Tree<ObjectItem>
            nodes={items}
            label={t('compile.inspector.objectsTree')}
            selectedIds={selected ? [selected] : []}
            expandedIds={expanded}
            onSelect={ids => setSelected(ids.at(-1) ?? null)}
            onToggle={toggle}
            renderRow={({ node: { node } }) => <ObjectRow node={node} effective={effective} />}
          />
        </div>
        <div className="flex min-w-0 flex-1 flex-col">
          {chosen ? (
            <ModelObjectDetails model={model} node={chosen} effective={effective} />
          ) : (
            <WindowNote>{t('compile.inspector.noSelection')}</WindowNote>
          )}
        </div>
      </div>
    )
  }

  return (
    <PropertySection
      title={t('compile.inspector.objects')}
      description={t('compile.inspector.objectsNote')}
      scId="compile.objects"
      plate
    >
      {body()}
    </PropertySection>
  )
}

/** A node as a line: its name, and what it sets for itself said at its end. */
function ObjectRow({ node, effective }: { node: ModelObject; effective: Options }) {
  const { t } = useTranslation()
  const title = node.name ?? t('compile.inspector.unnamed', { index: node.index })
  if (!node.mesh) return <Row icon={mdiFolderOutline} title={title} quiet={node.name === null} />
  const own = objectSettingsOf(effective, objectKeyOf(node))
  const said = [
    own.hlodLayer,
    own.includeInHlod === false ? t('compile.inspector.excluded') : null,
    own.keepAsInstance ? t('compile.inspector.kept') : null,
    own.spatiallyLoaded === false ? t('compile.inspector.alwaysLoaded') : null,
    own.runtimeGrid,
  ].filter(word => word !== null)
  const suffix = said.length ? said.join(' · ') : undefined
  return (
    <Row
      icon={mdiCubeOutline}
      title={title}
      suffix={suffix}
      hint={suffix && `${title} · ${suffix}`}
      quiet={own.includeInHlod === false}
    />
  )
}
