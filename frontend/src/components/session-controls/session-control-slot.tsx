/**
 * @file 在主会话内提供用量与扩展动作的显示位置。
 * @implementation 每个宿主保留独立的 Portal 容器。收起更多菜单只移开挂载点，插件状态与输入控制器仍由原会话持有。无宿主时原位显示。
 * @updated 2027-01-01T02:14:35+08:00
 */
import {
  createContext,
  useCallback,
  useContext,
  useMemo,
  useLayoutEffect,
  useState,
  type ReactNode,
} from 'react';
import { createPortal } from 'react-dom';

type Targets = {
  plugins: HTMLDivElement;
  activity: HTMLDivElement;
  usage: HTMLDivElement | null;
  attachUsage: (host: HTMLDivElement | null) => void;
};
type Outlet = Exclude<keyof Targets, 'attachUsage'>;
const SessionTargets = createContext<Targets | null>(null);

export const SessionExecutionHost = createContext<HTMLDivElement | null>(null);
export const SessionGitProject = createContext<string | undefined>(undefined);

export function SessionControlsProvider({
  children,
  enabled,
  gitProjectId,
  docked,
}: {
  children: ReactNode;
  enabled: boolean;
  gitProjectId?: string;
  docked: boolean;
}) {
  const [host, setHost] = useState<HTMLDivElement | null>(null);
  const [wide, setWide] = useState(false);
  useLayoutEffect(() => {
    const shell = host?.parentElement;
    if (!shell) return;
    // 依据主栏总宽判断，避免展开后触发自身折叠。
    const measure = () => setWide(shell.clientWidth >= 960);
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(shell);
    return () => observer.disconnect();
  }, [host]);
  const [usage, attachUsage] = useState<HTMLDivElement | null>(null);
  const [permanent] = useState(() =>
    typeof document === 'undefined'
      ? null
      : {
          activity: document.createElement('div'),
          plugins: document.createElement('div'),
        },
  );
  // 用量弹层跟随可见锚点的生命周期，移动到关闭的菜单时不能留下脱离锚点的弹层。
  const targets = useMemo(
    () => (enabled && permanent ? { ...permanent, usage, attachUsage } : null),
    [enabled, permanent, usage],
  );
  return (
    <SessionTargets.Provider value={targets}>
      <SessionGitProject.Provider value={gitProjectId}>
        <SessionExecutionHost.Provider value={wide && !docked ? host : null}>
          {children}
          {enabled && <div className="session-execution-host" ref={setHost} />}
        </SessionExecutionHost.Provider>
      </SessionGitProject.Provider>
    </SessionTargets.Provider>
  );
}

export function SessionControlSlot({
  name,
  children,
}: {
  name: Outlet | 'inline';
  children: ReactNode;
}) {
  const targets = useContext(SessionTargets);
  if (!targets || name === 'inline') return children;
  const host = targets[name];
  return host ? createPortal(children, host) : null;
}

export function SessionControlOutlet({ name }: { name: Outlet }) {
  const targets = useContext(SessionTargets);
  const node = targets?.[name];
  const attach = useCallback(
    (host: HTMLDivElement | null) => {
      if (!host || !node) return;
      host.append(node);
      return () => {
        if (node.parentNode === host) node.remove();
      };
    },
    [node],
  );
  if (targets && name === 'usage')
    return <div className="session-control-usage" ref={targets.attachUsage} />;
  return node ? <div className={'session-control-' + name} ref={attach} /> : null;
}
