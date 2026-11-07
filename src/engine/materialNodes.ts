import { useEffect } from 'react'
import { create } from 'zustand'
import { MaterialNodeTable } from '@/model/materialNodeTable'
import { fetchedDocument } from '@/runtime/assetRead'
import { editorUrl } from './loadEngine'

/**
 * The engine's material graph (`public/engine/material-graph.json`, written by
 * `scripts/engine-material-graph.ts` from the engine's own tables): what the material editor's
 * palette offers and what `material.nodes` answers. Fetched once, on first use.
 */

const GRAPH = 'engine/material-graph.json'

let loading: Promise<MaterialNodeTable> | null = null

/** The table once read, for the panels that draw from it. */
export const useMaterialNodes = create<{ table: MaterialNodeTable | null }>(() => ({ table: null }))

export function loadMaterialNodes(): Promise<MaterialNodeTable> {
  loading ??= (async () => {
    const table = MaterialNodeTable.parse(await fetchedDocument(editorUrl(GRAPH), GRAPH))
    useMaterialNodes.setState({ table })
    return table
  })()
  // A failed read is asked again the next time, not kept as the answer.
  loading.catch(() => {
    loading = null
  })
  return loading
}

/** The table for a panel that draws from it, asked for on mount: null until it is read. */
export function useMaterialNodeTable(): MaterialNodeTable | null {
  useEffect(() => {
    void loadMaterialNodes()
  }, [])
  return useMaterialNodes(state => state.table)
}
