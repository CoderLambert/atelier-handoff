/**
 * @file 将 Atelier UI Catalog 的 24 个受控组件组装为工作台原生 React 注册表。
 * @implementation 保留薄注册表门面，按类别聚合 layout、display、chart 与 form 子模块，并重导出桥接上下文。
 * @updated 2026-12-26T06:23:00-08:00
 */
import { defineRegistry } from '@json-render/react';
import { atelierUiCatalog } from '@shared/ui-catalog';
import { chartRegistryComponents } from './registry/chart-component';
import { displayRegistryComponents } from './registry/display-components';
import { formRegistryComponents } from './registry/form-components';
import { layoutRegistryComponents } from './registry/layout-components';

export {
  UiCardBridgeContext,
  type UiCardBridgeContextValue,
  type UiFieldValidationEntry,
} from './registry/context';

const noopAsyncAction = async () => undefined;

export const { registry: atelierUiRegistry } = defineRegistry(atelierUiCatalog, {
  components: {
    ...layoutRegistryComponents,
    ...displayRegistryComponents,
    ...chartRegistryComponents,
    ...formRegistryComponents,
  },
  actions: {
    send_reply: noopAsyncAction,
    copy_text: noopAsyncAction,
    open_url: noopAsyncAction,
    open_file: noopAsyncAction,
    open_panel: noopAsyncAction,
    create_ticket_draft: noopAsyncAction,
  },
});
