/**
 * @file 内置 React / TypeScript 高频代码片段扩展（builtin.react-snippets）。
 * @implementation 基于可复用 snippet-pack 引擎声明 React Hooks、组件、TypeScript 与前端请求模块模板，附带官方文档注释、使用要点与展开后代码预览，停用时完整 dispose。
 * @updated 2026-12-29T21:18:00-08:00
 */
import type { PluginSnippetPackContribution } from '@shared/editor-extensions';
import { createSnippetPackExtension } from './snippet-pack';
import type { MonacoClientExtension } from './types';

export const REACT_TS_SNIPPET_PACK: PluginSnippetPackContribution = {
  id: 'react-snippets',
  kind: 'snippet-pack',
  name: 'React & TypeScript Snippets',
  description:
    'Official-docs-annotated React Hooks, components, TypeScript, and typed API request templates.',
  previewLanguage: 'tsx',
  languages: ['typescriptreact', 'javascriptreact', 'typescript', 'javascript'],
  snippets: [
    {
      prefix: ['rafce', 'rfc-arrow'],
      detail: 'React Function Component Export',
      category: 'React Components',
      description:
        '声明并导出一个函数组件（Function Component），适用于页面区块或无外部 Props 的独立展示组件。',
      notes: [
        '组件名须以大写字母开头，以便 JSX 区分自定义组件与原生 HTML 标签。',
        '保持渲染逻辑纯函数化，避免在渲染期间直接修改外部状态。',
      ],
      docsUrl: 'https://react.dev/learn/your-first-component',
      body: [
        'export function ${1:ComponentName}() {',
        '  return (',
        '    <div>',
        '      $0',
        '    </div>',
        '  );',
        '}',
      ],
    },
    {
      prefix: ['rfc', 'rfcp'],
      detail: 'React Function Component with Props',
      category: 'React Components',
      description:
        '声明带显式 TypeScript Props 接口的导出函数组件，确保调用方获得完整的属性类型提示与编译期校验。',
      notes: [
        '优先使用 readonly 属性接口约束只读 Props，避免在组件内部直接改写 props。',
        '解构参数可直接声明默认值，减少渲染函数内的空值判断。',
      ],
      docsUrl: 'https://react.dev/learn/passing-props-to-a-component',
      body: [
        'interface ${1:ComponentName}Props {',
        '  readonly ${2:title}: ${3:string};',
        '}',
        '',
        'export function ${1:ComponentName}({ ${2:title} }: ${1:ComponentName}Props) {',
        '  return <div>{$0${2:title}}</div>;',
        '}',
      ],
    },
    {
      prefix: ['usestate', 'uss'],
      detail: 'React useState Hook',
      category: 'React Hooks',
      description:
        '在函数组件中声明局部响应式状态变量，返回当前状态值与触发重新渲染的 setter 函数。',
      notes: [
        '基于上一次状态计算新值时，优先使用函数式更新：setState((prev) => next)。',
        '初始化开销较大时传入惰性初始化函数 useState(() => computeInitial())，避免每次重渲染重复执行。',
      ],
      docsUrl: 'https://react.dev/reference/react/useState',
      body: 'const [${1:state}, set${1/(.*)/${1:/capitalize}/}] = useState(${2:initialValue});',
      example: 'const [count, setCount] = useState(0);',
    },
    {
      prefix: ['useeffect', 'usef'],
      detail: 'React useEffect Hook (with cleanup)',
      category: 'React Hooks',
      description:
        '将组件与外部系统（订阅、定时器、DOM 事件、网络请求）同步，并在依赖变更或卸载时执行清理函数。',
      notes: [
        '依赖数组须完整包含 Effect 内部读取的所有响应式值；派生状态无需放入 useEffect。',
        '异步请求或订阅务必在 return () => { ... } 清理函数中取消，防止竞态与内存泄漏。',
      ],
      docsUrl: 'https://react.dev/reference/react/useEffect',
      body: ['useEffect(() => {', '  $1', '  return () => {', '    $2', '  };', '}, [$3]);'],
    },
    {
      prefix: ['usememo', 'usm'],
      detail: 'React useMemo Hook',
      category: 'React Hooks',
      description:
        '在多次重新渲染之间缓存昂贵计算的结果，仅当依赖数组中的值发生变化时才重新执行计算函数。',
      notes: [
        '计算函数必须是无副作用的纯函数，且不接收参数。',
        '仅用于确有性能开销的计算或向 React.memo 子组件稳定传递引用，避免对简单运算过度缓存。',
      ],
      docsUrl: 'https://react.dev/reference/react/useMemo',
      body: ['const ${1:memoized} = useMemo(() => {', '  return $2;', '}, [$3]);'],
      example: 'const visibleItems = useMemo(() => items.filter((i) => i.active), [items]);',
    },
    {
      prefix: ['usecallback', 'uscb'],
      detail: 'React useCallback Hook',
      category: 'React Hooks',
      description:
        '在多次重新渲染之间缓存函数引用本身，避免因回调引用变化触发 memoized 子组件或 Effect 的无效重跑。',
      notes: [
        '与 React.memo 子组件或自定义 Hook 依赖配合时收益最大。',
        '若回调内部引用了最新状态，请列入依赖数组或改用 setState(prev => ...) 减少依赖。',
      ],
      docsUrl: 'https://react.dev/reference/react/useCallback',
      body: ['const ${1:callback} = useCallback(($2) => {', '  $3', '}, [$4]);'],
    },
    {
      prefix: ['useref', 'usr'],
      detail: 'React useRef Hook',
      category: 'React Hooks',
      description:
        '创建一个跨渲染持久化的可变引用对象（{ current }），常用于持有 DOM 节点或存储不触发重渲染的实例值。',
      notes: [
        '修改 ref.current 不会触发组件重新渲染；需要驱动视图更新的数据应使用 useState。',
        '避免在渲染过程中读写 ref.current，应在事件处理器或 useEffect 中访问。',
      ],
      docsUrl: 'https://react.dev/reference/react/useRef',
      body: 'const ${1:ref} = useRef<${2:HTMLDivElement} | null>(null);',
    },
    {
      prefix: ['usecontext', 'usc'],
      detail: 'React useContext Hook',
      category: 'React Hooks',
      description: '读取并订阅最近的祖先 Context.Provider 提供的值，避免跨多层组件逐级透传 props。',
      notes: [
        '当 Provider 的 value 发生变化时，所有消费该 Context 的组件都会重新渲染。',
        '建议封装自定义 Hook（如 useAuth）并在缺失 Provider 时抛出清晰错误。',
      ],
      docsUrl: 'https://react.dev/reference/react/useContext',
      body: 'const ${1:value} = useContext(${2:MyContext});',
    },
    {
      prefix: ['usereducer', 'usrd'],
      detail: 'React useReducer Hook',
      category: 'React Hooks',
      description:
        '通过纯函数 reducer 集中管理多字段或含复杂状态流转的组件状态，使更新逻辑可独立单测。',
      notes: [
        'reducer 必须返回全新的状态对象，禁止直接原地修改 state。',
        'dispatch 函数引用在组件生命周期内保持稳定，可安全传给子组件或列入依赖。',
      ],
      docsUrl: 'https://react.dev/reference/react/useReducer',
      body: 'const [${1:state}, ${2:dispatch}] = useReducer(${3:reducer}, ${4:initialState});',
    },
    {
      prefix: ['customhook', 'uhook'],
      detail: 'Custom React Hook',
      category: 'React Hooks',
      description:
        '抽取可复用的有状态逻辑为以 use 开头的自定义 Hook，在多个组件间共享状态行为而非共享同一份状态值。',
      notes: [
        '自定义 Hook 名称必须以 use 开头，确保 React Linter 能正确检查 Hook 调用规则。',
        '返回对象或元组时尽量保持字段语义清晰，便于调用方按需解构。',
      ],
      docsUrl: 'https://react.dev/learn/reusing-logic-with-custom-hooks',
      body: [
        'export function use${1:Feature}(${2:initialValue}: ${3:string}) {',
        '  const [value, setValue] = useState(${2:initialValue});',
        '  $0',
        '  return { value, setValue };',
        '}',
      ],
    },
    {
      prefix: ['fetchapi', 'reqapi'],
      detail: 'Typed Fetch API Request Module',
      category: 'HTTP Request API',
      description:
        '类型安全的前端 Fetch 请求封装模板，内置 AbortSignal 取消、JSON 解析与非 2xx HTTP 状态码错误归一化。',
      notes: [
        'fetch 仅在网络断开时 reject，4xx/5xx 响应须显式检查 response.ok。',
        '传入 AbortController.signal 可在组件卸载或竞态切换时及时中断旧请求。',
      ],
      docsUrl: 'https://developer.mozilla.org/en-US/docs/Web/API/Fetch_API/Using_Fetch',
      previewLanguage: 'ts',
      body: [
        'export async function ${1:requestJson}<TResponse>(',
        '  url: string,',
        '  init: RequestInit = {},',
        '): Promise<TResponse> {',
        '  const response = await fetch(url, {',
        '    headers: {',
        "      'Content-Type': 'application/json',",
        '      ...init.headers,',
        '    },',
        '    ...init,',
        '  });',
        '  if (!response.ok) {',
        '    throw new Error(`HTTP \\${response.status}: \\${response.statusText}`);',
        '  }',
        '  return (await response.json()) as TResponse;',
        '}',
      ],
      example:
        "const user = await requestJson<User>('/api/users/me', { signal: controller.signal });",
    },
    {
      prefix: ['tsint', 'tsi'],
      detail: 'TypeScript Readonly Interface',
      category: 'TypeScript',
      description: '定义导出只读 TypeScript 接口，用于约束领域模型、DTO 或组件 Props 契约。',
      notes: ['readonly 修饰符可在编译期拦截意外属性改写，适合不可变状态与 API 响应建模。'],
      docsUrl: 'https://www.typescriptlang.org/docs/handbook/2/objects.html',
      previewLanguage: 'ts',
      body: ['export interface ${1:Name} {', '  readonly ${2:id}: ${3:string};', '  $0', '}'],
    },
    {
      prefix: ['tryc', 'trycatch'],
      detail: 'Try / Catch Error Boundary Block',
      category: 'Control Flow',
      description:
        '捕获同步或 async/await 异常块，配合 unknown 类型收窄（error instanceof Error）安全处理错误信息。',
      notes: [
        'TypeScript 严格模式下 catch 参数默认为 unknown，读取 message 前建议先用 instanceof Error 收窄。',
      ],
      docsUrl:
        'https://developer.mozilla.org/en-US/docs/Web/JavaScript/Reference/Statements/try...catch',
      previewLanguage: 'ts',
      body: [
        'try {',
        '  $1',
        '} catch (error: unknown) {',
        '  const message = error instanceof Error ? error.message : String(error);',
        '  $0',
        '}',
      ],
    },
    {
      prefix: ['clg', 'log'],
      detail: 'console.log(...)',
      category: 'Debugging',
      description: '快速输出变量或表达式到控制台用于临时调试（提交代码前记得清理）。',
      previewLanguage: 'ts',
      body: 'console.log($1);',
    },
  ],
};

export const reactSnippetsExtension: MonacoClientExtension = createSnippetPackExtension(
  'builtin.react-snippets',
  REACT_TS_SNIPPET_PACK,
);
