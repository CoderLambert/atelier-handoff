/**
 * @file GraphQL Schema Explorer 右侧详情面板子组件。
 * @implementation 展示返回导航、根操作字段详情（生成 Operation / 插入片段 / 参数列表）以及类型定义详情（Interfaces / Possible Types / Fields / Input Fields / Enum Values）。
 * @updated 2026-12-29T23:33:16-08:00
 */
import React from 'react';
import { ArrowLeft, Plus, Sparkles } from 'lucide-react';
import {
  formatGraphqlTypeRef,
  getSchemaType,
  unwrapGraphqlTypeRef,
  type GraphqlSchemaField,
  type GraphqlSchemaModel,
  type GraphqlSchemaType,
} from '../../../shared/graphql.js';
import type { StudioMessageKey } from '../../i18n.js';
import type { ActiveFieldSelection } from './types.js';

interface ExplorerDetailProps {
  t: (key: StudioMessageKey) => string;
  schema: GraphqlSchemaModel;
  activeField: ActiveFieldSelection | null;
  activeType: GraphqlSchemaType | null;
  canGoBack: boolean;
  onBack: () => void;
  onJumpToType: (typeName: string) => void;
  onApplyGenerated: (rootKind: 'query' | 'mutation' | 'subscription', fieldName: string) => void;
  onInsertField: (
    rootKind: 'query' | 'mutation' | 'subscription',
    field: GraphqlSchemaField,
  ) => void;
}

export function ExplorerDetail({
  t,
  schema,
  activeField,
  activeType,
  canGoBack,
  onBack,
  onJumpToType,
  onApplyGenerated,
  onInsertField,
}: ExplorerDetailProps): React.ReactElement {
  const renderTypeLink = (refTypeName: string, formatted: string) => {
    const clickable = Boolean(getSchemaType(schema, refTypeName));
    if (!clickable) {
      return <span className="as-gql-type-token">{formatted}</span>;
    }
    return (
      <button type="button" className="as-gql-type-link" onClick={() => onJumpToType(refTypeName)}>
        {formatted}
      </button>
    );
  };

  return (
    <div className="as-gql-explorer-detail">
      {canGoBack && (
        <div className="as-gql-detail-nav">
          <button type="button" className="as-icon-btn" onClick={onBack}>
            <ArrowLeft size={11} />
            <span>{t('gqlBackBtn')}</span>
          </button>
        </div>
      )}

      {activeField ? (
        <div className="as-gql-detail-content">
          <div className="as-gql-detail-head">
            <div className="as-gql-detail-title">
              <span className={`as-gql-kind-badge kind-${activeField.rootKind}`}>
                {activeField.rootKind.toUpperCase()}
              </span>
              <strong>{activeField.field.name}</strong>
              <span className="as-gql-detail-colon">:</span>
              {renderTypeLink(
                unwrapGraphqlTypeRef(activeField.field.type).name,
                formatGraphqlTypeRef(activeField.field.type),
              )}
            </div>
            <div className="as-gql-detail-btns">
              <button
                type="button"
                className="as-icon-btn as-gql-primary-btn"
                onClick={() => onApplyGenerated(activeField.rootKind, activeField.field.name)}
              >
                <Sparkles size={11} />
                <span>{t('gqlGenerateOpBtn')}</span>
              </button>
              <button
                type="button"
                className="as-icon-btn"
                onClick={() => onInsertField(activeField.rootKind, activeField.field)}
              >
                <Plus size={11} />
                <span>{t('gqlInsertFieldBtn')}</span>
              </button>
            </div>
          </div>

          {activeField.field.isDeprecated && (
            <div className="as-gql-deprecation-note">
              {t('gqlDeprecated')}
              {activeField.field.deprecationReason
                ? `: ${activeField.field.deprecationReason}`
                : ''}
            </div>
          )}
          {activeField.field.description && (
            <p className="as-gql-detail-desc">{activeField.field.description}</p>
          )}

          {activeField.field.args.length > 0 && (
            <div className="as-gql-detail-section">
              <div className="as-gql-section-title">{t('gqlArgumentsTitle')}</div>
              <ul className="as-gql-field-list">
                {activeField.field.args.map((arg) => (
                  <li key={arg.name} className="as-gql-field-row">
                    <div className="as-gql-field-sig">
                      <span className="as-gql-arg-name">{arg.name}</span>
                      <span>: </span>
                      {renderTypeLink(
                        unwrapGraphqlTypeRef(arg.type).name,
                        formatGraphqlTypeRef(arg.type),
                      )}
                      {arg.defaultValue !== undefined && arg.defaultValue !== null && (
                        <span className="as-gql-default-val"> = {arg.defaultValue}</span>
                      )}
                    </div>
                    {arg.description && <div className="as-gql-field-desc">{arg.description}</div>}
                  </li>
                ))}
              </ul>
            </div>
          )}
        </div>
      ) : activeType ? (
        <div className="as-gql-detail-content">
          <div className="as-gql-detail-head">
            <div className="as-gql-detail-title">
              <span className={`as-gql-kind-badge kind-${activeType.kind.toLowerCase()}`}>
                {activeType.kind}
              </span>
              <strong>{activeType.name}</strong>
            </div>
          </div>

          {activeType.description && <p className="as-gql-detail-desc">{activeType.description}</p>}

          {activeType.interfaces.length > 0 && (
            <div className="as-gql-detail-section">
              <div className="as-gql-section-title">{t('gqlImplementsTitle')}</div>
              <div className="as-gql-chip-row">
                {activeType.interfaces.map((iface) => (
                  <span key={iface}>{renderTypeLink(iface, iface)}</span>
                ))}
              </div>
            </div>
          )}

          {activeType.possibleTypes.length > 0 && (
            <div className="as-gql-detail-section">
              <div className="as-gql-section-title">{t('gqlPossibleTypesTitle')}</div>
              <div className="as-gql-chip-row">
                {activeType.possibleTypes.map((pt) => (
                  <span key={pt}>{renderTypeLink(pt, pt)}</span>
                ))}
              </div>
            </div>
          )}

          {activeType.fields.length > 0 && (
            <div className="as-gql-detail-section">
              <div className="as-gql-section-title as-tabular">
                {t('gqlFieldsTitle')} ({activeType.fields.length})
              </div>
              <ul className="as-gql-field-list">
                {activeType.fields.map((f) => (
                  <li key={f.name} className="as-gql-field-row">
                    <div className="as-gql-field-sig">
                      <span className="as-gql-arg-name">{f.name}</span>
                      {f.args.length > 0 && (
                        <span className="as-gql-arg-summary">
                          (
                          {f.args
                            .map((a) => `${a.name}: ${formatGraphqlTypeRef(a.type)}`)
                            .join(', ')}
                          )
                        </span>
                      )}
                      <span>: </span>
                      {renderTypeLink(
                        unwrapGraphqlTypeRef(f.type).name,
                        formatGraphqlTypeRef(f.type),
                      )}
                      {f.isDeprecated && (
                        <span className="as-gql-deprecated-badge">{t('gqlDeprecated')}</span>
                      )}
                    </div>
                    {f.description && <div className="as-gql-field-desc">{f.description}</div>}
                  </li>
                ))}
              </ul>
            </div>
          )}

          {activeType.inputFields.length > 0 && (
            <div className="as-gql-detail-section">
              <div className="as-gql-section-title as-tabular">
                {t('gqlInputFieldsTitle')} ({activeType.inputFields.length})
              </div>
              <ul className="as-gql-field-list">
                {activeType.inputFields.map((f) => (
                  <li key={f.name} className="as-gql-field-row">
                    <div className="as-gql-field-sig">
                      <span className="as-gql-arg-name">{f.name}</span>
                      <span>: </span>
                      {renderTypeLink(
                        unwrapGraphqlTypeRef(f.type).name,
                        formatGraphqlTypeRef(f.type),
                      )}
                      {f.defaultValue !== undefined && f.defaultValue !== null && (
                        <span className="as-gql-default-val"> = {f.defaultValue}</span>
                      )}
                    </div>
                    {f.description && <div className="as-gql-field-desc">{f.description}</div>}
                  </li>
                ))}
              </ul>
            </div>
          )}

          {activeType.enumValues.length > 0 && (
            <div className="as-gql-detail-section">
              <div className="as-gql-section-title as-tabular">
                {t('gqlEnumValuesTitle')} ({activeType.enumValues.length})
              </div>
              <ul className="as-gql-field-list">
                {activeType.enumValues.map((ev) => (
                  <li key={ev.name} className="as-gql-field-row">
                    <div className="as-gql-field-sig">
                      <span className="as-gql-enum-val">{ev.name}</span>
                      {ev.isDeprecated && (
                        <span className="as-gql-deprecated-badge">{t('gqlDeprecated')}</span>
                      )}
                    </div>
                    {ev.description && <div className="as-gql-field-desc">{ev.description}</div>}
                  </li>
                ))}
              </ul>
            </div>
          )}
        </div>
      ) : (
        <div className="as-gql-detail-empty">{t('gqlExplorerSelectHint')}</div>
      )}
    </div>
  );
}
