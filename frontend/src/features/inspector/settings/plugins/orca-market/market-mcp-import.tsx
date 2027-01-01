/**
 * @file Orca MCP 声明到现有项目导入窗口的交接。
 * @implementation 使用项目清单检查重名，保留原生预览、确认和默认禁用。
 * @updated 2027-01-01T03:07:32+08:00
 */
import { useScopedExtensions, McpImportDialog } from '@features/extensions';
export function MarketMcpImport({
  projectId,
  text,
  onClose,
}: {
  projectId: string;
  text: string;
  onClose: () => void;
}) {
  const items = useScopedExtensions({ type: 'project', projectId });
  return (
    <McpImportDialog
      projectId={projectId}
      initialText={text}
      existingNames={new Set(items.data?.filter((i) => i.kind === 'mcp').map((i) => i.name))}
      onClose={onClose}
      onImported={() => {
        void items.refetch();
      }}
    />
  );
}
