import type Scenario from '@scenario-labs/sdk'
import { offsetAfter, tokenAfter } from './cursor'
import type { CatalogPage, ListRequest, ModelCatalog, SearchRequest } from './modelRegistryContract'

/** Binds the registry's narrow catalogue to the Scenario SDK — the only file where the two meet. */
export function catalogOf(client: Scenario): ModelCatalog {
  return {
    /**
     * `GET /models` answers the caller's OWN trained models unless asked for `public`: measured by
     * AI Desktop Studio, 0 private and 642 public on a fresh account. The registry walks private
     * first — a model the user trained outranks the six hundred others.
     */
    list: async ({ privacy, pageSize, token }: ListRequest) => {
      const page = await client.models.list({
        pageSize,
        privacy,
        ...(token ? { paginationToken: token } : {}),
        // The score order is public-only. `score` blends usage and popularity, best first, and
        // takes no `sortDirection`: the API answers 400 beside it.
        ...(privacy === 'public' ? { sortBy: 'score' } : {}),
      })
      return {
        models: page.models,
        token: tokenAfter(page.nextPaginationToken, page.models.length),
      }
    },

    search: async ({ query, limit, offset }: SearchRequest): Promise<CatalogPage> => {
      // `public`: the search index defaults to the caller's own models too.
      const page = await client.search.modelSearch({ query, limit, offset, public: true })
      return {
        models: page.hits,
        token: offsetAfter(offset, page.hits.length, page.estimatedTotalHits),
      }
    },

    retrieve: modelId => client.models.retrieve(modelId),

    /** One round trip for a screen of cards: the models' example pictures, signed. */
    assetUrls: async assetIds => (await client.assets.getBulk({ assetIds: [...assetIds] })).assets,
  }
}
