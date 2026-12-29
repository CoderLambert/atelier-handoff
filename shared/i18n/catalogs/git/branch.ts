/**
 * @file 定义 Git 分支操作与错误提示双语词条。
 * @implementation 维护 branch 与 errors 词条。
 * @updated 2026-12-29T04:10:00-08:00
 */
export const gitBranch = {
  'errors.planStale': [
    '工作区、暂存区或分支已变化，请重新核对。',
    'The working tree, index, or branch changed. Review again.',
  ],
  'errors.planDependency': [
    '请将此文件的已暂存变更放在未暂存变更之前或同一提交中。',
    'Place this file’s staged changes before or in the same commit as its unstaged changes.',
  ],
  'errors.planUnsupported': [
    '所选变更不能安全处理，请检查原因并保留该项。',
    'A selected change cannot be processed safely. Review and keep it uncommitted.',
  ],
  'errors.planCredential': [
    '所选变更可能引入凭据。请在本地核对并修正。',
    'A selected change may introduce a credential. Review and fix it locally.',
  ],
  'errors.planInstructionPrivate': [
    '补充要求可能包含凭据，请删去相关内容后再试。',
    'The instruction may contain a credential. Remove it and try again.',
  ],
  'errors.planRevisionFailed': [
    'AI 修改请求未完成，可以重试。',
    'The AI revision did not complete. Try again.',
  ],
  'errors.planRevisionInvalid': [
    'AI 返回的修改无法应用，草稿保持原样。',
    'The model returned an invalid edit. The draft stayed the same.',
  ],
  'errors.planAnalysisExpired': [
    '此分析记录已过期。重新开始分析时会保留当前分组和编辑。',
    'This analysis expired. Starting again keeps the current groups and edits.',
  ],
  'errors.planAnalysisStale': [
    '模型或网关配置已变化。重新开始分析时会保留当前分组和编辑。',
    'The model or gateway configuration changed. Starting again keeps the current groups and edits.',
  ],
  'errors.planInvalid': [
    '提交计划无效，请检查重复、未分配项和空提交。',
    'The commit plan is invalid. Check duplicates, unassigned items, and empty commits.',
  ],
  'errors.planLimit': [
    '提交预览超过可处理的大小，请减少本次选择。',
    'The commit preview exceeds the size limit. Select fewer changes.',
  ],
  'errors.planRecovery': [
    '提交需要恢复核对；请勿重试或修改暂存区。',
    'The commit requires recovery. Do not retry or modify the index.',
  ],
  'errors.planDetached': [
    '当前处于游离 HEAD，请先切换到本机分支。',
    'HEAD is detached. Switch to a local branch first.',
  ],
  'errors.planIndex': [
    '当前暂存索引类型或状态无法安全处理，请先用本机 Git 检查。',
    'This index type or state cannot be processed safely. Check it with local Git first.',
  ],
  'errors.planPlatform': [
    '当前系统暂不支持安全执行多提交。',
    'Safe multi-commit execution is not supported on this platform.',
  ],
  'errors.planConflict': [
    '操作编号已用于其他提交计划，请重新核对。',
    'This operation ID belongs to another plan. Review again.',
  ],
  'errors.commitEmpty': [
    '当前暂存区没有可提交的改动。请先暂存文件，再提交。',
    'There are no staged changes. Stage files before committing.',
  ],
  'errors.commitStale': [
    '暂存区或当前分支已变化，请重新核对后确认。你编辑的文字会保留。',
    'The staged files or branch changed. Review them again before committing. Your edits are kept.',
  ],
  'errors.commitIdentity': [
    '请先为本机 Git 配置提交者姓名和邮箱，再重试。',
    'Configure your local Git name and email, then retry.',
  ],
  'errors.commitSigning': [
    'Git 配置要求签名，请使用本机 Git 工具提交。',
    'Your Git configuration requires signing. Commit with your local Git tools.',
  ],
  'errors.commitWrite': [
    '无法取得 Git 暂存区写锁，请检查目录权限后重试。',
    'Could not lock the Git index. Check the checkout permissions and retry.',
  ],
  'branch.local': ['本地分支', 'Local branches'],
  'branch.remote': ['远端跟踪分支', 'Remote-tracking branches'],
  'branch.head': ['工作树 HEAD', 'Worktree HEAD'],
  'branch.headTag': ['HEAD', 'HEAD'],
  'branch.mergedTag': ['已合并', 'Merged'],
  'branch.mergedTooltip': [
    '已合并到默认分支，可安全清理',
    'Merged into default branch; safe to clean up',
  ],
  'branch.aheadTooltip_one': [
    '领先上游 {{count}} 个未推送提交',
    '{{count}} unpushed commit ahead of upstream',
  ],
  'branch.aheadTooltip_other': [
    '领先上游 {{count}} 个未推送提交',
    '{{count}} unpushed commits ahead of upstream',
  ],
  'branch.occupied': ['已检出于 {{path}}', 'Checked out at {{path}}'],
  'branch.searchPlaceholder': ['筛选分支…', 'Filter branches…'],
  'branch.searchClear': ['清空分支筛选', 'Clear branch filter'],
  'branch.sortByTime': [
    '当前按时间排序，点击切换为按名称排序',
    'Sorted by recent commit; click to sort by name',
  ],
  'branch.sortByName': [
    '当前按名称排序，点击切换为按时间排序',
    'Sorted by name; click to sort by recent commit',
  ],
  'branch.sortTimeLabel': ['时间', 'Time'],
  'branch.sortNameLabel': ['名称', 'Name'],
  'branch.checkedOut': ['已检出', 'Checked out'],
  'branch.notFound': ['未找到匹配的分支', 'No matching branches found'],
  'branch.notFoundHint': ['试试更简短的关键词', 'Try a shorter keyword'],
  'branch.newBranch': ['新建分支', 'New branch'],
  'branch.createTitle': ['新建本地分支', 'Create local branch'],
  'branch.nameLabel': ['分支名称', 'Branch name'],
  'branch.namePlaceholder': ['例如 feature/my-feature', 'e.g. feature/my-feature'],
  'branch.switchAfterCreate': ['创建后立即切换', 'Switch to branch after creating'],
  'branch.invalidName': ['分支名称无效', 'Invalid branch name'],
  'branch.nameRequired': ['分支名称不能为空', 'Branch name is required'],
  'branch.checkoutTitle': ['切换分支', 'Switch branch'],
  'branch.checkoutConfirmDirty': [
    '当前工作区存在未提交的改动。是否自动暂存并在切换后恢复？',
    'Working tree has uncommitted changes. Automatically stash and reapply changes after switching?',
  ],
  'branch.autoStashSwitch': ['自动暂存并切换', 'Auto-stash & switch'],
  'branch.contextSwitch': ['切换到此分支', 'Switch to this branch'],
  'branch.contextMerge': ['合并到当前分支', 'Merge into current branch'],
  'branch.contextMergeCurrentInto': [
    '将当前分支合并到此分支',
    'Merge current branch into this branch',
  ],
  'branch.contextRename': ['重命名', 'Rename'],
  'branch.contextDelete': ['删除本地分支', 'Delete local branch'],
  'branch.contextDeleteRemote': ['删除远端分支', 'Delete remote branch'],
  'branch.actions': ['{{name}} 的分支操作', 'Branch actions for {{name}}'],
  'branch.deleteRemoteDesc': [
    '从远端删除 {{name}}。其他协作者将不再看到此分支，本地分支不会删除。如果远端分支已更新，请先获取最新状态。',
    'Delete {{name}} on the remote. This affects collaborators but does not delete local branches. Fetch and review again if the remote branch has changed.',
  ],
  'branch.deleted': ['已删除分支 {{name}}', 'Deleted branch {{name}}'],
  'branch.deleteFailed': ['无法删除分支 {{name}}', 'Could not delete branch {{name}}'],
  'branch.contextCheckoutRemote': ['检出为本地分支', 'Checkout as local branch'],
  'branch.deleteConfirmTitle': ['确认删除分支', 'Confirm delete branch'],
  'branch.deleteConfirmDesc': [
    '确定要删除分支 {{name}} 吗？',
    'Are you sure you want to delete branch {{name}}?',
  ],
  'branch.forceDeleteConfirmDesc': [
    '分支 {{name}} 尚未完全合并，确定要强制删除 (-D) 吗？',
    'Branch {{name}} is not fully merged. Force delete (-D)?',
  ],
  'branch.forceDeleteButton': ['强制删除', 'Force delete'],
  'branch.renameTitle': ['重命名分支', 'Rename branch'],
  'branch.renameNewName': ['新分支名称', 'New branch name'],
  'branch.cannotDeleteActive': [
    '无法删除当前正在检出的分支',
    'Cannot delete current active branch',
  ],
  'branch.createDescHead': [
    '以当前 HEAD 为起点创建本地分支',
    'Create local branch from current HEAD',
  ],
  'branch.createDescCommit': ['以提交 {{oid}} 为起点创建分支', 'Create branch from commit {{oid}}'],
  'branch.creating': ['创建中…', 'Creating…'],
  'branch.createSubmit': ['创建分支', 'Create branch'],
  'branch.renameDesc': ['重命名分支 {{name}}', 'Rename branch {{name}}'],
  'branch.saving': ['保存中…', 'Saving…'],
  'branch.renameSubmit': ['确认重命名', 'Confirm rename'],
  'branch.deleting': ['删除中…', 'Deleting…'],
  'branch.deleteSubmit': ['确认删除', 'Confirm delete'],
  'branch.switching': ['切换中…', 'Switching…'],
  'branch.checkoutFailed': ['检出分支失败', 'Could not check out branch'],
  'branch.switchFailed': ['切换分支失败', 'Could not switch branch'],
  'branch.checkoutDone': ['已检出分支 {{name}}', 'Checked out branch {{name}}'],
  'branch.switchDone': ['已切换到分支 {{name}}', 'Switched to branch {{name}}'],
  'branch.switchError': ['切换分支异常', 'Branch switch failed unexpectedly'],
  'branch.merging': ['合并中…', 'Merging…'],
  'branch.mergeSubmit': ['确认合并', 'Confirm merge'],
  'branch.mergeConfirmTitle': ['确认合并分支', 'Confirm merge branch'],
  'branch.mergeConfirmDesc': [
    '即将把分支 {{name}} 合并到 {{target}}。是否继续？',
    'Merge branch {{name}} into {{target}}?',
  ],
  'branch.mergeCurrentIntoConfirmDesc': [
    '即将把当前分支 {{name}} 的已提交内容合并到 {{target}}，当前工作区仍保持在 {{name}}。是否继续？',
    'Merge committed changes from current branch {{name}} into {{target}} while staying on {{name}}?',
  ],
  'branch.mergeDone': ['已将 {{name}} 合并到 {{target}}', 'Merged {{name}} into {{target}}'],
  'branch.mergeUpToDate': [
    '{{target}} 已包含 {{name}} 的全部提交，分支未移动。',
    '{{target}} already contains all commits from {{name}}.',
  ],
  'branch.mergeTargetChanged': [
    '工作树当前分支已变更，请核对后重新合并。',
    'The checked-out branch changed. Check the target and try again.',
  ],
  'branch.mergeConflicts': [
    '无法直接合并：将 {{name}} 合并到 {{target}} 存在冲突，请先切换到 {{target}} 后再合并并解决冲突。',
    'Cannot merge directly: merging {{name}} into {{target}} has conflicts. Switch to {{target}} and merge to resolve them.',
  ],
  'branch.mergeTargetWorktreeDirty': [
    '目标分支 {{target}} 在其他工作树中存在未提交改动或进行中的操作，请先处理该工作树后再合并。',
    'Target branch {{target}} is checked out in another worktree with uncommitted changes or an in-progress operation. Clean that worktree and try again.',
  ],
  'branch.mergeFailed': ['合并分支失败', 'Could not merge branch'],
  'errors.unavailable': ['请安装系统 Git 后刷新。', 'Install system Git, then refresh.'],
  'errors.notRepository': [
    '请选择 Git 仓库的检出根目录。',
    'Choose the root directory of a Git checkout.',
  ],
  'errors.invalidBranch': ['请输入有效的 Git 分支名。', 'Enter a valid Git branch name.'],
  'errors.branchExists': [
    '该分支名已被使用，请输入新名称。',
    'That branch name is in use. Enter a new name.',
  ],
  'errors.baseMissing': ['找不到所选的本机提交。', 'The selected commit is unavailable locally.'],
  'errors.baseChanged': [
    '基线已变化，请重新预览。',
    'The starting commit changed. Preview the session again.',
  ],
  'errors.dirty': [
    '请先通过 Git 处理原目录的文件变动。',
    'Resolve the changes in the original checkout in Git first.',
  ],
  'errors.busy': [
    '目录正在执行 Git 操作或有任务待处理。',
    'A Git operation or task is using this checkout.',
  ],
  'errors.overlap': [
    '受管工作树位置与已授权的项目目录重叠。',
    'The managed worktree location overlaps a project checkout.',
  ],
  'errors.changed': [
    '工作树位置、仓库或分支已变化。请在 Git 中检查后刷新。',
    'The worktree, repository or branch changed. Check it in Git, then refresh.',
  ],
  'errors.missing': [
    '工作树缺失，请查看恢复状态。',
    'The checkout is missing. Check its recovery status.',
  ],
  'errors.branchRequired': [
    '原分支已移动或被占用，请确认新分支。',
    'The saved branch moved or is occupied. Confirm a new branch.',
  ],
  'errors.snapshotCorrupt': [
    '快照校验失败。已保留快照供核查。',
    'Snapshot verification failed. The snapshot was kept for inspection.',
  ],
  'errors.occupied': [
    '目标目录已被占用，请检查当前工作树。',
    'The destination is occupied. Check the current worktree.',
  ],
  'errors.inProgress': [
    '请先完成原目录的 Git 操作。',
    'Finish the Git operation in the original checkout first.',
  ],
  'errors.outputLimit': [
    '差异超过工作台的显示上限，可在本机 Git 工具中查看。',
    'This diff exceeds the display limit. View it in your local Git tool.',
  ],
  'errors.fileChanged': [
    '文件状态已变化，请刷新看板。',
    'The file status changed. Refresh the Git view.',
  ],
  'errors.previousFailed': [
    '上一次 Git 操作未完成，请核对后重试。',
    'The previous Git operation did not finish. Review the worktree and try again.',
  ],
  'branch.contextWorktree': ['工作树', 'Worktree'],
  'branch.contextWorktreeSwitch': ['切换到此工作树', 'Switch to this worktree'],
  'branch.contextWorktreeOpenDir': ['打开对应目录', 'Open directory'],
  'branch.contextDeleteHeadHint': [
    '无法删除当前工作树检出的分支',
    'Cannot delete the branch checked out in the current worktree',
  ],
  'branch.contextDeleteWorktreeHint': [
    '该分支正被工作树检出，请在「工作树 ▸ 删除此工作树」中勾选同时删除本地分支',
    'Checked out in a worktree. Use "Worktree ▸ Remove worktree" and check "Also delete local branch".',
  ],
  'branch.contextWorktreeOpenDirFailed': [
    '无法打开工作树目录，请检查目录是否仍存在。',
    'Could not open the worktree directory. Check whether it still exists.',
  ],
  'branch.contextWorktreeRemove': ['删除此工作树', 'Remove this worktree'],
  'errors.worktreeProtected': [
    '不能删除项目主工作树。',
    'The main project worktree cannot be removed.',
  ],
  'errors.worktreeLocked': [
    '工作树已在 Git 中锁定，请先解锁后再删除。',
    'This worktree is locked in Git. Unlock it before removing.',
  ],
  'errors.worktreeSessionsUnarchived': [
    '存在未归档的关联会话，请先归档会话或改用「解除关联并删除」。',
    'Unarchived linked sessions remain. Archive them first or choose "Unbind and remove".',
  ],
  'errors.worktreeDirty': [
    '工作树存在未提交改动或未跟踪文件，需要强制删除确认。',
    'This worktree has uncommitted changes or untracked files and requires force confirmation.',
  ],
  'errors.ignoredFiles': [
    '工作树包含未标记为可重建的忽略文件，无法快照回收。',
    'This worktree contains ignored files not marked rebuildable and cannot be snapshotted.',
  ],
  'errors.worktreeChanged': [
    '工作树在快照期间发生变更，请重试。',
    'The worktree changed while creating the snapshot. Please retry.',
  ],
  'errors.snapshotFailed': [
    '快照回收失败，工作目录已保留。',
    'Snapshot reclaim failed; the working directory was retained.',
  ],
  'errors.failed': [
    '操作失败。请检查系统 Git 和工作树后重试。',
    'The operation failed. Check Git and the worktree, then try again.',
  ],
  'branch.createFailed': ['创建分支失败', 'Could not create branch'],
  'branch.createDone': ['已创建分支 {{name}}', 'Created branch {{name}}'],
  'branch.createError': ['创建分支异常', 'Branch creation failed unexpectedly'],
  'branch.renameFailed': ['重命名分支失败', 'Could not rename branch'],
  'branch.renameDone': ['已将分支重命名为 {{name}}', 'Renamed branch to {{name}}'],
  'branch.renameError': ['重命名分支异常', 'Branch rename failed unexpectedly'],
} as const;
