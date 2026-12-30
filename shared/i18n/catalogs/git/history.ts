/**
 * @file 定义 Git 提交历史双语词条。
 * @implementation 维护 history 词条。
 * @updated 2026-12-26T10:12:00-06:00
 */
export const gitHistory = {
  'history.selectBranch': ['选择分支', 'Select branch'],
  'history.empty': ['暂无可查看的提交。', 'No commits to show.'],
  'history.choose': ['选择提交查看差异。', 'Select a commit to see its diff.'],
  'history.more': ['加载更多提交', 'Load more commits'],
  'history.untitled': ['无提交说明', 'No commit message'],
  'history.searchPlaceholder': ['搜索提交信息、Hash 或作者…', 'Search commits, hash or author…'],
  'history.searchClear': ['清空搜索关键词', 'Clear search query'],
  'history.filterAuthor': ['按作者筛选', 'Filter by author'],
  'history.allAuthors': ['全部作者', 'All authors'],
  'history.filterTime': ['按时间范围筛选', 'Filter by date range'],
  'history.allTime': ['全部时间', 'All time'],
  'history.past7Days': ['最近 7 天', 'Last 7 days'],
  'history.past30Days': ['最近 30 天', 'Last 30 days'],
  'history.resetFilters': ['重置', 'Reset'],
  'history.commitCount_one': ['共 {{count}} 条提交', '{{count}} commit'],
  'history.commitCount_other': ['共 {{count}} 条提交', '{{count}} commits'],
  'history.loadingMore': ['正在加载更多提交…', 'Loading more commits…'],
  'history.initialCommit': ['已到达初始提交', 'Reached initial commit'],
  'history.loadFailed': ['加载失败，点击重试', 'Failed to load, click to retry'],
  'history.copyHash': ['点击复制 Hash', 'Click to copy hash'],
  'history.hashCopied': ['已复制 Commit Hash', 'Commit hash copied'],
  'history.noMatchingCommits': ['未找到匹配的提交记录', 'No matching commits found'],
  'history.noMatchingCommitsHint': [
    '尝试调整关键词、作者或时间范围筛选条件',
    'Try adjusting keywords, author, or date range filters',
  ],
  'compare.openButton': ['对比', 'Compare'],
  'compare.title': ['分支对比', 'Compare branches'],
  'compare.description': [
    '选择基线分支和目标分支以审查累计变更与提交。',
    'Choose base and head refs to review aggregate changes and commits.',
  ],
  'compare.baseRef': ['基线分支 (Base)', 'Base ref'],
  'compare.headRef': ['目标分支 (Head)', 'Head ref'],
  'compare.swapRefs': ['交换 Base 与 Head', 'Swap base and head'],
  'compare.submit': ['开始对比', 'Compare'],
  'compare.sameRefHint': [
    '请选择两个不同的引用进行对比。',
    'Select two different refs to compare.',
  ],
  'compare.withHead': ['与当前 HEAD 对比', 'Compare with HEAD'],
  'compare.tabFiles': ['变更文件 ({{count}})', 'Files changed ({{count}})'],
  'compare.tabCommits': ['提交记录 ({{count}})', 'Commits ({{count}})'],
  'compare.aheadBehind': [
    '领先 {{ahead}} · 落后 {{behind}}',
    '{{ahead}} ahead · {{behind}} behind',
  ],
  'compare.emptyCommits': ['这两个引用之间没有差异提交。', 'No commits differ between these refs.'],
  'compare.truncatedNotice': [
    '文件过大，差异预览已截断。',
    'File is large; diff preview was truncated.',
  ],
  'compare.close': ['关闭分支对比', 'Close branch compare'],
  'diff.ignoreWhitespace': ['忽略空白 (-w)', 'Hide whitespace (-w)'],
  'diff.ignoreWhitespaceShort': ['-w', '-w'],
  'diff.streamCompareFallback': [
    '切换到单文件模式以使用 Monaco 词级 Diff。',
    'Switch to single-file mode for Monaco word-level diff.',
  ],
} as const;
