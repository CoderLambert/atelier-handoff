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
} as const;
