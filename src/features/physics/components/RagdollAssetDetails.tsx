import { mdiAlertCircleOutline, mdiTrashCanOutline } from '@mdi/js'
import { useCallback, useMemo, useState } from 'react'
import { useTranslation } from 'react-i18next'
import type { RagdollProblem } from 'trillion3d'
import { PropertySection } from '@/components/PropertySection'
import { QuietNote } from '@/components/QuietNote'
import { Row } from '@/components/Row'
import { ROW_WRAPPER } from '@/components/styles'
import { ToolButton } from '@/components/ToolButton'
import { Tree } from '@/components/Tree'
import { act } from '@/core/actions/registry'
import type { FieldSchema } from '@/engine/engineSchema'
import { boundedFields } from '@/features/details/engineFieldBounds'
import {
  RagdollTuningSection,
  type Write,
} from '@/features/ragdoll/components/RagdollFamilySection'
import { NO_VALUES, type FamilyValues } from '@/features/ragdoll/ragdollFamilies'
import { fieldWords } from '@/features/settings/fieldWords'
import { SchemaForm } from '@/features/settings/SchemaForm'
import { TIP_BOTTOM } from '@/helpers/tooltip'
import { useEngineSchema } from '@/hooks/useEngineSchema'
import type { PhysicsPart } from '@/model/ragdollAsset'
import { isPlainRecord } from '@shared/guards'
import { partName } from '../partName'
import { usePhysicsEditor } from '../physicsEditor'
import { useRagdollAssetFile } from '../useRagdollAssetFile'

const PART_WORDS = fieldWords('ragdoll.part')
/** What holds the tree: refitted, never typed (`ragdollAsset.setPart`). */
const TREE_FIELDS = new Set(['bone', 'parent'])

const NO_PROBLEM: readonly RagdollProblem[] = []
/** An asset is edited alone: no other one says « Multiple Values ». */
const NO_PEERS: readonly FamilyValues[] = []

/** A part as the tree holds it: its rank its id, its parent's rank its parent. */
type PartNode = { id: string; parentId: string | null; part: PhysicsPart; rank: number }

/**
 * What a change of SchemaForm says of a part. A joint comes whole, a reset field left out of it: it
 * is sent as only the fields that moved, a reset one null (`ragdollAsset.setPart` merges a joint);
 * nothing moved, nothing is sent, no empty undo step.
 */
function partChange(
  part: PhysicsPart,
  field: string,
  value: unknown,
): Record<string, unknown> | null {
  if (field !== 'joint' || !isPlainRecord(value)) return { [field]: value }
  const joint: Record<string, unknown> = {}
  for (const [name, held] of Object.entries(part.joint)) {
    if (!(name in value)) joint[name] = null
    else if (value[name] !== held) joint[name] = value[name]
  }
  return Object.keys(joint).length ? { joint } : null
}

/**
 * A ragdoll asset's Details, as the ragdoll asset editor's skeleton tree and details: its parts
 * from the root down — each its role and its side —, then the picked part's body and joint, the
 * engine's own fields (`RAGDOLL_SCHEMA.part`), and what the engine refuses of it; then the tuning
 * its body changes (`RagdollAsset.tuning`, `ragdollAsset.setTuning`), as a character's is drawn.
 */
export function RagdollAssetDetails({ path }: { path: string }) {
  const { t } = useTranslation()
  const schema = useEngineSchema()
  const file = useRagdollAssetFile(path)
  const asset = file.value
  const picked = usePhysicsEditor(state => state.picked[path] ?? null)
  const pick = usePhysicsEditor(state => state.pick)
  const problems = usePhysicsEditor(state => state.problems[path] ?? NO_PROBLEM)
  const [folded, setFolded] = useState<ReadonlySet<string>>(new Set())
  const nodes = useMemo(
    () =>
      (asset?.parts ?? []).map((part, rank): PartNode => ({
        id: String(rank),
        // A parent the asset lacks hangs the part at the root, where it can still be picked.
        parentId: part.parent !== rank && asset?.parts[part.parent] ? String(part.parent) : null,
        part,
        rank,
      })),
    [asset],
  )
  const expanded = useMemo(
    () => new Set(nodes.flatMap(node => (folded.has(node.id) ? [] : [node.id]))),
    [nodes, folded],
  )
  const fields = useMemo(
    () =>
      boundedFields(
        'ragdoll.part',
        Object.fromEntries(
          Object.entries(schema?.ragdoll.part ?? {}).filter(([name]) => !TREE_FIELDS.has(name)),
        ) satisfies Record<string, FieldSchema>,
      ),
    [schema],
  )
  // The asset's tuning as a character's ragdoll holds one: the same section draws both.
  const held = useMemo(
    (): FamilyValues => (asset?.tuning ? { tuning: asset.tuning } : NO_VALUES),
    [asset?.tuning],
  )
  const writeTuning = useCallback<Write>(
    input => act('ragdollAsset.setTuning', { path, ...input }, 'ui'),
    [path],
  )
  if (!asset) return null
  const part = picked ? asset.parts[picked.part] : undefined

  return (
    <div className="flex flex-col gap-3 p-3">
      <PropertySection
        title={t('physics.details.parts')}
        description={t('physics.details.partsDescription')}
        scId="physics.parts"
        actions={
          picked && picked.part > 0 ? (
            <ToolButton
              icon={mdiTrashCanOutline}
              label={t('physics.details.remove')}
              description={t('physics.details.removeHint')}
              tooltip={TIP_BOTTOM}
              variant="header"
              onClick={() => {
                act('ragdollAsset.removePart', { path, part: picked.part }, 'ui')
                pick(path, null)
              }}
            />
          ) : null
        }
      >
        {asset.parts.length === 0 ? (
          <QuietNote>{t('physics.details.empty')}</QuietNote>
        ) : (
          <Tree
            nodes={nodes}
            label={t('physics.details.parts')}
            selectedIds={picked ? [String(picked.part)] : []}
            expandedIds={expanded}
            onToggle={id =>
              setFolded(was => {
                const next = new Set(was)
                if (!next.delete(id)) next.add(id)
                return next
              })
            }
            onSelect={ids => {
              const id = ids.at(-1)
              pick(path, id === undefined ? null : { part: Number(id), kind: 'capsule' })
            }}
            droppable={() => false}
            renderRow={({ node }) => {
              const wrong = problems.some(problem => problem.part === node.rank)
              return (
                <div className={ROW_WRAPPER}>
                  <Row
                    title={partName(t, node.part)}
                    icon={wrong ? mdiAlertCircleOutline : undefined}
                    iconInk="text-danger"
                  />
                </div>
              )
            }}
          />
        )}
      </PropertySection>
      {part && picked ? (
        <PropertySection
          title={partName(t, part)}
          description={t('physics.details.partDescription')}
          scId="physics.part"
        >
          {problems
            .filter(problem => problem.part === picked.part)
            .map(problem => (
              <QuietNote key={`${problem.field}:${problem.message}`}>
                {t('physics.details.problem', { field: problem.field, message: problem.message })}
              </QuietNote>
            ))}
          <SchemaForm
            fields={fields}
            values={part}
            onChange={(field, value) => {
              const values = partChange(part, field, value)
              if (values) act('ragdollAsset.setPart', { path, part: picked.part, values }, 'ui')
            }}
            scId="physics.part"
            words={PART_WORDS}
          />
        </PropertySection>
      ) : (
        <QuietNote>{t('physics.details.pickHint')}</QuietNote>
      )}
      {schema?.ragdoll.tuning ? (
        <RagdollTuningSection
          groups={schema.ragdoll.tuning}
          description={t('physics.details.tuningDescription')}
          ragdoll={held}
          peers={NO_PEERS}
          write={writeTuning}
        />
      ) : null}
    </div>
  )
}
