/**
 * @file 对照三个本机适配器实际验收的上游版本、仓库子目录与提交。
 * @implementation 只匹配已记录的固定来源和发行版本，同时识别目录与上游清单的各自 ID。
 * @updated 2027-01-01T03:07:32+08:00
 */
import { orcaPackages } from '@shared/plugins/orca-catalog';
const samples = [
  {
    directory: 'draw',
    catalogId: 'stablyai.orca-excalidraw',
    manifestId: 'orca-excalidraw',
    url: 'https://github.com/stablyai/orca-plugins/tree/0a69ea24922d5838559cbb9d93d34d532c53444c/plugins/excalidraw',
  },
  {
    directory: 'scripts',
    catalogId: 'duknd.workspace-script-runner',
    manifestId: 'workspace-script-runner',
    url: 'https://github.com/stablyai/orca-community-mirror/tree/cc1dc54b059cb5078b4a0fd27db931376e3df4f3',
  },
  {
    directory: 'git',
    catalogId: 'satangbudsai.git-control',
    manifestId: 'git-control',
    url: 'https://github.com/stablyai/orca-community-mirror/tree/10da09033e321946844c9078770542604a3b3600',
  },
] as const;
export function verifiedAdapter(id: string, version: string, url: string, commit: string) {
  const match = samples.find(
    (s) =>
      (id === s.catalogId || id === s.manifestId) &&
      s.url === url &&
      s.url.split('/')[6] === commit,
  );
  return (
    match &&
    orcaPackages.find((pkg) => pkg.directory === match.directory && pkg.version === version)
  );
}
