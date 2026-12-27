/**
 * @file 读取本机 ~/.ssh/config 中可供终端一键连接的 SSH 主机列表（只读，不含密码或私钥）。
 * @implementation 按需启用查询（popover 打开或终端面板可见时拉取），通过 shared sshHostsResponseSchema 校验响应结构。
 * @updated 2026-12-24T15:50:00+08:00
 */
import { useQuery } from '@tanstack/react-query';
import { sshHostsResponseSchema } from '@shared/terminal/enhancements';
import { api } from '@/api/client';
import { terminalKeys } from './keys';

export function useSshHosts(enabled: boolean) {
  return useQuery({
    queryKey: terminalKeys.sshHosts,
    queryFn: async ({ signal }) =>
      await api('/api/terminals/ssh-hosts', { signal, schema: sshHostsResponseSchema }),
    enabled,
    staleTime: 30_000,
    retry: false,
  });
}
