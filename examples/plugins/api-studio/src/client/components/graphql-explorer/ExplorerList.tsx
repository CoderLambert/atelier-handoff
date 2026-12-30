/**
 * @file GraphQL Schema Explorer 左侧条目列表子组件。
 * @implementation 支持搜索命中结果、Types 类型列表以及 Queries/Mutations/Subscriptions 根操作列表三种展示模式。
 * @updated 2026-12-29T23:33:16-08:00
 */
import React from 'react';
import {
  formatGraphqlTypeRef,
  type GraphqlSchemaModel,
  type GraphqlSchemaSearchHit,
} from '../../../shared/graphql.js';
import type { StudioMessageKey } from '../../i18n.js';
import type { ExplorerTab, SelectionTarget } from './types.js';

interface ExplorerListProps {
  t: (key: StudioMessageKey) => string;
  schema: GraphqlSchemaModel;
  searchQuery: string;
  searchHits: GraphqlSchemaSearchHit[];
  effectiveTab: ExplorerTab;
  selected: SelectionTarget | null;
  onSelect: (next: SelectionTarget) => void;
}

export function ExplorerList({
  t,
  schema,
  searchQuery,
  searchHits,
  effectiveTab,
  selected,
  onSelect,
}: ExplorerListProps): React.ReactElement {
  if (searchQuery.trim()) {
    return (
      <div className="as-gql-explorer-list">
        {searchHits.length === 0 ? (
          <div className="as-gql-list-empty">{t('gqlExplorerNoMatches')}</div>
        ) : (
          searchHits.map((hit, i) => (
            <button
              key={`${hit.category}-${hit.parentType ?? ''}-${hit.name}-${i}`}
              type="button"
              className="as-gql-list-item"
              onClick={() => {
                if (
                  hit.category === 'query' ||
                  hit.category === 'mutation' ||
                  hit.category === 'subscription'
                ) {
                  onSelect({ kind: hit.category, name: hit.name });
                } else if (hit.category === 'type') {
                  onSelect({ kind: 'type', name: hit.name });
                } else if (hit.parentType) {
                  onSelect({ kind: 'type', name: hit.parentType });
                }
              }}
            >
              <span className="as-gql-item-main">
                <span className={`as-gql-kind-badge kind-${hit.category}`}>
                  {hit.kind ?? hit.category.toUpperCase()}
                </span>
                <span className="as-gql-item-name">
                  {hit.parentType ? `${hit.parentType}.${hit.name}` : hit.name}
                </span>
              </span>
              <span className="as-gql-item-sig">{hit.signature}</span>
            </button>
          ))
        )}
      </div>
    );
  }

  if (effectiveTab === 'types') {
    return (
      <div className="as-gql-explorer-list">
        {schema.types.length === 0 ? (
          <div className="as-gql-list-empty">{t('gqlExplorerNoItems')}</div>
        ) : (
          schema.types.map((tp) => {
            const isSelected = selected?.kind === 'type' && selected.name === tp.name;
            return (
              <button
                key={tp.name}
                type="button"
                className={`as-gql-list-item ${isSelected ? 'active' : ''}`}
                aria-current={isSelected ? 'true' : undefined}
                onClick={() => onSelect({ kind: 'type', name: tp.name })}
              >
                <span className="as-gql-item-main">
                  <span className={`as-gql-kind-badge kind-${tp.kind.toLowerCase()}`}>
                    {tp.kind === 'INPUT_OBJECT' ? 'INPUT' : tp.kind}
                  </span>
                  <span className="as-gql-item-name">{tp.name}</span>
                </span>
              </button>
            );
          })
        )}
      </div>
    );
  }

  const rootKind: 'query' | 'mutation' | 'subscription' =
    effectiveTab === 'queries'
      ? 'query'
      : effectiveTab === 'mutations'
        ? 'mutation'
        : 'subscription';
  const list =
    rootKind === 'query'
      ? schema.queries
      : rootKind === 'mutation'
        ? schema.mutations
        : schema.subscriptions;

  return (
    <div className="as-gql-explorer-list">
      {list.length === 0 ? (
        <div className="as-gql-list-empty">{t('gqlExplorerNoItems')}</div>
      ) : (
        list.map((f) => {
          const isSelected = selected?.kind === rootKind && selected.name === f.name;
          return (
            <button
              key={f.name}
              type="button"
              className={`as-gql-list-item ${isSelected ? 'active' : ''}`}
              aria-current={isSelected ? 'true' : undefined}
              onClick={() => onSelect({ kind: rootKind, name: f.name })}
            >
              <span className="as-gql-item-main">
                <span className="as-gql-item-name">{f.name}</span>
                {f.isDeprecated && (
                  <span className="as-gql-deprecated-badge">{t('gqlDeprecated')}</span>
                )}
              </span>
              <span className="as-gql-item-sig">{formatGraphqlTypeRef(f.type)}</span>
            </button>
          );
        })
      )}
    </div>
  );
}
