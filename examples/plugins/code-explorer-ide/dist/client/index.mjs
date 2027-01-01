// Built by scripts/build-plugins.mts from src/client — do not edit dist/ directly.
import{useEffect,useMemo as useMemo2,useState}from"react";function mergeFileDiagnostics(prev,eventPath,nextForPath,eventSource){let normalizedSource=eventSource?.trim(),others=normalizedSource?prev.filter(item=>item.path!==eventPath||item.source!==normalizedSource&&item.serverId!==normalizedSource):prev.filter(item=>item.path!==eventPath);return nextForPath.length===0?others:[...others,...nextForPath]}function diagnosticDedupeKey(d){return`${d.path}:${d.line}:${d.column}:${d.severity}:${d.source??""}:${d.code??""}:${d.message}`}function buildMergedProjectDiagnostics(lspDiagnostics,editorDiagnosticsByPath){if(editorDiagnosticsByPath.size===0)return lspDiagnostics;let merged=[...lspDiagnostics],seen=new Set(lspDiagnostics.map(diagnosticDedupeKey));for(let items of editorDiagnosticsByPath.values())for(let item of items){let key=diagnosticDedupeKey(item);seen.has(key)||(seen.add(key),merged.push(item))}return merged}function aggregateDiagnosticsByTreePath(diagnostics){let fileTotals=new Map,dirTotals=new Map,totalErrors=0,totalWarnings=0;for(let item of diagnostics){let isError=item.severity==="error",isWarning=item.severity==="warning";if(!isError&&!isWarning)continue;isError&&(totalErrors+=1),isWarning&&(totalWarnings+=1);let filePath=item.path.replace(/^\/+/u,"");if(!filePath)continue;let existingFile=fileTotals.get(filePath)??{errors:0,warnings:0};isError&&(existingFile.errors+=1),isWarning&&(existingFile.warnings+=1),fileTotals.set(filePath,existingFile);let parts=filePath.split("/");for(let i=1;i<parts.length;i+=1){let dirPath=parts.slice(0,i).join("/"),existingDir=dirTotals.get(dirPath)??{errors:0,warnings:0};isError&&(existingDir.errors+=1),isWarning&&(existingDir.warnings+=1),dirTotals.set(dirPath,existingDir)}}return{byFile:fileTotals,byDir:dirTotals,totalErrors,totalWarnings}}var EN_CORE_MESSAGES={"slot.explorer":"Explorer","slot.search":"Search","slot.extensions":"Extensions","slot.problems":"Problems","slot.problemsFull":"Problems & References","slot.branchStatus":"Repository Status","slot.quickOpen":"Quick Open","surface.codeViewer":"Code Editor","surface.workspaceSearch":"Code Search","editor.openProblemsPanel":"Open Problems panel ({count} in current file)","editor.refsCount":"{count} refs","editor.cursorPosition":"Ln {line}, Col {column}","editor.lineCount":"{count} lines","editor.updatedAt":"Updated {time}","editor.unsavedStatus":"Unsaved \xB7 Cmd/Ctrl+S","editor.syncedStatus":"Synced","editor.lspProgressStarting":"Starting {server}\u2026","editor.lspProgressIndexing":"Indexing {server}\u2026","editor.lspProgressQuerying":"Analyzing {server}\u2026","editor.lspProgressReady":"Index ready","explorer.title":"Explorer","explorer.tabFiles":"Files","explorer.tabPinned":"Pinned","explorer.openSearch":"Open global workspace search","explorer.filterPlaceholder":"Filter loaded files...","explorer.filterAria":"Filter loaded files","explorer.sectionTitle":"EXPLORER","explorer.newFile":"New file","explorer.newFolder":"New folder","explorer.revealActive":"Reveal active file in Explorer","explorer.expandAll":"Expand all folders in Explorer","explorer.expandAllTruncated":"Expanded first {count} folders (truncated)","explorer.collapseAll":"Collapse folders in Explorer","explorer.refreshTree":"Refresh explorer tree","explorer.loadingRoot":"Loading workspace...","explorer.emptyFilter":"No loaded files match your filter.","explorer.emptyWorkspace":"Workspace directory is empty.","explorer.noPinned":"No pinned files yet. Click the pin icon in the editor toolbar to pin files here.","explorer.noPinnedFilter":"No pinned files match filter.","explorer.clearFilter":"Clear filter","explorer.aiModifiedHeader":"AI MODIFIED","explorer.aiBadge":"AI","explorer.aiBadgeTitle":"Modified by AI in recent run","explorer.clearAiTouched":"Clear AI modified badges","explorer.rename":"Rename","explorer.delete":"Delete","explorer.confirmDelete":"Delete","explorer.cancel":"Cancel","explorer.newFilePlaceholder":"path/to/file.ts","explorer.newFolderPlaceholder":"path/to/folder","outline.title":"OUTLINE","outline.filterPlaceholder":"Filter symbols...","outline.filterAria":"Filter document symbols","outline.noActiveFile":"Open a file to inspect its symbols.","outline.empty":"No symbols found in current file.","outline.count":"{count}","outline.symbolTitle":"{name} (Ln {line})","outline.resizeAria":"Resize outline panel","outline.resizeTitle":"Drag to resize outline (double-click to reset)","outline.sortByPosition":"Sort by position (line order)","outline.sortByName":"Sort alphabetically (A-Z)","outline.structureOnly":"Hide local variables & properties (structure only)","outline.showAllSymbols":"Show all symbols (including variables & properties)","outline.collapseAll":"Collapse all outline nodes","outline.expandAll":"Expand all outline nodes","outline.toggleNode":"Toggle {name}","outline.clearFilter":"Clear symbol filter","timeline.title":"TIMELINE","timeline.scopeWorkspace":"Workspace","timeline.switchToWorkspace":"Show Workspace History","timeline.switchToFile":"Show Active File History","timeline.refresh":"Refresh Timeline","timeline.loading":"Loading history...","timeline.empty":"No Git history found.","timeline.loadMore":"Load more commits","timeline.resizeAria":"Resize timeline panel","timeline.resizeTitle":"Drag to resize timeline (double-click to reset)","timeline.diffTitle":"Commit Diff","timeline.diffLoading":"Loading commit diff...","timeline.diffEmpty":"No diff changes in this commit.","timeline.diffBinary":"Binary file changes cannot be displayed as text diff.","timeline.filesCount":"{count} files","timeline.compareWithWorkingTree":"Compare with Working Tree","timeline.showCommitDiff":"Show Commit Changes","timeline.workingTreeModeBadge":"vs Working Tree","timeline.copyHash":"Copy Hash","timeline.copiedOid":"Copied commit {oid}","timeline.openFile":"Open File","editor.binaryInactiveDraft":"Reopen this file with its editor to continue working on the retained draft.","editor.binaryDisabledDraft":"The editor is unavailable. The draft is retained in this tab.","editor.binarySizeLimit":"This editor supports files up to 16 MiB.","editor.binaryLoadFailed":"The file could not be loaded completely.","editor.binarySaveUnavailable":"The editor could not save this version of the file.","editor.navBack":"Go Back","editor.navForward":"Go Forward","editor.navBackWithTarget":"Go Back ({target})","editor.navForwardWithTarget":"Go Forward ({target})","editor.navTargetDeleted":"Skipped deleted file: {name}","editor.savedAllCount":"Saved {count} file(s)","editor.savedAllPartial":"Saved {saved} file(s), {failed} failed","editor.noDirtyTabsToSave":"All open files are already saved","editor.quoteToChatShortcut":"Quote selection or current line to AI chat ({shortcut})","editor.wrapShortcut":"Toggle word wrap ({shortcut})","tabs.reopenClosed":"Reopen Closed Tab","tabs.splitActions":"Split editor actions","tabs.splitRight":"Split Right","tabs.splitDown":"Split Down","tabs.closeGroup":"Close Split Group","tabs.dropToMoveTab":"Drop tab here","editor.splitEmptyPane":"Open a file to edit in this pane.","tabs.saveAll":"Save All","editor.empty":"Select a file from the Code Explorer sidebar to start viewing or editing.","editor.streaming":"Streaming...","editor.externalReadOnly":"External Stdlib (Read-only)","editor.save":"Save","editor.saving":"Saving...","editor.saveDirtyTitle":"Save changes (Cmd/Ctrl+S)","editor.saveCleanTitle":"All changes saved","editor.format":"Format","editor.formatTitle":"Format document (Shift+Alt+F)","editor.autoFixAll":"Auto Fix","editor.autoFixAllTitle":"Auto fix all issues in current file (Cmd/Ctrl+Shift+.)","editor.formatMissingInstallable":"{name} is not installed. Click Install in the Extensions sidebar.","editor.formatMissingCli":"{name} not found on PATH. Run: {cmd}","editor.refs":"Refs","editor.refsTitle":"Find semantic references at cursor (Shift+F12)","editor.openReferencesPanel":"Open References panel","editor.findTitle":"Find in file (Cmd/Ctrl+F)","editor.replaceTitle":"Find and replace in file (Cmd/Ctrl+H)","editor.wrap":"Wrap","editor.wrapTitle":"Toggle line wrap","editor.diff":"Diff","editor.diffTitle":"Inspect Git diff for this file","editor.quoteToChat":"Ask AI","editor.quoteRangeToChat":"Ask AI (L{start}-{end})","editor.quoteToChatTitle":"Insert file/selection reference into active chat composer","editor.quoteInserted":"Reference inserted into chat composer","editor.quoteFailed":"Could not insert reference into chat","editor.pin":"Pin file","editor.unpin":"Unpin file","editor.copyPath":"Copy relative file path","editor.copiedPath":"Path copied","editor.openPreview":"Open in host file preview drawer","editor.reload":"Reload file from disk","editor.saveAndClose":"Save & Close","editor.discardAndClose":"Discard & Close","editor.reloadFromDisk":"Reload from Disk","editor.svgViewModeAria":"SVG view mode","editor.svgPreviewMode":"Preview","editor.svgSourceMode":"Source","editor.loadingDocument":"Loading document\u2026","editor.mediaLoading":"Loading media preview...","editor.mediaUnavailable":"Host file preview component is unavailable.","editor.openWith":"Open With","editor.openWithAria":"Switch file viewer or set default viewer","editor.viewerMediaPreview":"Media Preview","editor.viewerMarkdownPreview":"Markdown Preview","editor.viewerMarkdownSplit":"Markdown Split Preview","editor.markdownSplitMode":"Split","editor.markdownViewModeAria":"Markdown view mode","editor.markdownLargeManualHint":"Document exceeds 512 KiB \u2014 manual preview refresh enabled for smooth typing","editor.markdownRefreshPreview":"Refresh Preview","editor.markdownScrollSync":"Sync Scroll","editor.markdownScrollSyncOn":"Bidirectional split scroll sync enabled","editor.markdownScrollSyncOff":"Bidirectional split scroll sync paused","editor.viewerCodeEditor":"Code Editor","editor.viewerDefaultBadge":"Default","editor.setDefaultForExt":"Set as default for .{ext}","editor.resetDefaultForExt":"Reset default for .{ext}","editor.mediaLoadFailed":"Failed to preview media file","editor.mediaOversized":"File is too large for inline preview ({size}, limit {limit}).","editor.mediaRetry":"Retry","editor.mediaOpenSource":"View Source","editor.mediaOpenExternal":"Open in Drawer","editor.mediaTypeMeta":"{type} \xB7 {mime}","editor.binaryUnsupportedTitle":"Binary file cannot be displayed as text","editor.binaryUnsupportedDesc":"This {type} file ({size}) is a binary format without an inline viewer. Download it or open it externally.","editor.binaryDownload":"Download File","editor.externalModifiedBanner":"This file changed on disk (e.g. via Agent or terminal). Reload or keep your local draft?","editor.externalDeletedBanner":"This file was deleted or moved on disk.","editor.keepDraft":"Keep Draft","editor.saveToRestore":"Save to Restore","editor.closeTab":"Close Tab","editor.overwriteAnyway":"Overwrite Anyway","editor.dismiss":"Dismiss","editor.unsavedPrompt":"Save changes to {name} before closing?","editor.unsavedHint":"Unsaved \xB7 Cmd/Ctrl+S","editor.synced":"Synced","quickOpen.trigger":"Quick Open\u2026","quickOpen.title":"Quick Open File","quickOpen.placeholder":"Search files by name (@symbol or :line to jump)\u2026","quickOpen.symbolsShown":"{count} symbols","quickOpen.symbolsNoFile":"Open a file first to search symbols.","quickOpen.symbolsEmpty":"No matching symbols in current file.","quickOpen.goToLinePrompt":"Type a line number to jump in {path} (e.g. :42)","quickOpen.clearQuery":"Clear query","quickOpen.listFilesFailed":"Failed to list workspace files","quickOpen.indexing":"Indexing workspace files\u2026","quickOpen.noMatches":"No matching files found.","quickOpen.jumpActive":"Press Enter to jump to line {line} in {path}","quickOpen.jumpLine":"Jump to line {line}","quickOpen.shown":"{count} shown","quickOpen.capped":" \xB7 index capped at 5000 files","quickOpen.unsaved":"Unsaved","quickOpen.open":"Open","quickOpen.hintNav":"navigate","quickOpen.hintOpen":"open","quickOpen.hintClose":"close","search.placeholder":"Search in workspace...","search.replacePlaceholder":"Replace with...","search.includePlaceholder":"files to include (e.g. src/**/*.ts)","search.excludePlaceholder":"files to exclude (e.g. **/*.test.ts)","search.searchBtn":"Search","search.searching":"Searching...","search.replaceAll":"Replace All","search.toggleReplace":"Toggle replace","search.toggleFilters":"Toggle include/exclude files","search.caseSensitive":"Match Case","search.wholeWord":"Match Whole Word","search.regex":"Use Regular Expression","search.emptyPrompt":"Enter a query to search across workspace files.","search.noResults":"No matches found.","search.filesToInclude":"Files to include","search.filesToExclude":"Files to exclude","search.engineSwitchAria":"Search engine","search.engineText":"Text","search.engineAst":"AST","search.engineAstShort":"AST","search.astLangGroupBundle":"Language Bundles","search.astLangGroupSingle":"Single Languages","search.astTemplatesMenuTitle":"AST Templates","search.astEmptyTemplatesTitle":"Start from common AST templates","search.astEmptyTemplatesSub":"Supports $VAR (single node) and $$$ARGS (variadic), ignoring whitespace and comments.","search.clearQuery":"Clear input","search.rerunSearch":"Re-run search (Enter)","search.astPlaceholder":"AST pattern, e.g. console.debug($$$ARGS)","search.astReplacePlaceholder":"AST rewrite (supports $VAR / $$$)...","search.astDeleteNode":"Delete match","search.astDeleteNodeTitle":"Replace matched AST nodes with empty text (delete node)","search.astDeletePreview":"delete node","search.astLanguageLabel":"AST target language","search.astAutoBadge":"Auto","search.astPresetsLabel":"Templates:","search.astRegexHint":"Regex syntax detected. AST mode uses $VAR / $$$ to match code nodes.","search.astSwitchToRegex":"Switch to Text Regex","search.astBroadPattern":"AST pattern is too broad. Include concrete code structure instead of a bare metavariable.","search.astBinaryUnavailable":"ast-grep binary is not available in this runtime. Text search remains fully usable.","search.astSaveAsRule":"Save as Rule","search.astSaveAsRuleTitle":"Open AST Rule Builder prefilled with this search pattern","search.astReplaceConflict":"Target file changed on disk since last search. Re-run search and try again.","search.tip":"Tip: Click any match or use \u2191/\u2193 + Enter to open that file at the matching line.","search.summary":"{matches} match(es) in {files} file(s) \xB7 scanned {scanned} file(s)","search.summaryCapped":" (capped)","search.summaryStale":" \xB7 inputs changed, re-run Search to replace","search.unsaved":"Unsaved","search.unsavedFileTitle":"Has unsaved changes in editor; save before replacing","search.saveBeforeReplaceTitle":"Save unsaved changes in editor before replacing","search.replaceAllTitle":"Replace all matches in shown files","search.replaceStaleTitle":"Search options changed \u2014 run Search again before replacing","search.replaceInFileTitle":"Replace all in {name}","search.replaceInFileAria":"Replace all in {path}","search.replaceMatchTitle":"Replace match at line {line}","search.replaceMatchAria":"Replace match at {path}:{line}","search.confirmReplaceAria":"Confirm replace all","search.confirmReplaceTitle":"Replace {matches} match(es) in {files} file(s)?","search.confirmReplaceAllDirty":"All matched files have unsaved changes","search.confirmReplaceCapped":"Search results are capped ({reason}). Replace All will only modify the {files} matched file(s) currently listed.","search.cappedReasonFiles":"max files","search.cappedReasonTimeout":"the search time limit","search.cappedReasonMatches":"max matches","search.confirmReplaceSkipping":"Skipping {count} unsaved open tab(s) \u2014 save first to include:","search.confirmReplaceMore":"... and {count} more","search.confirmReplaceBtn":"Confirm Replace","search.replacing":"Replacing...","search.skippedAllDirty":"Skipped replace: all target files have unsaved changes in the editor.","search.skippedSingleDirty":"Skipped {name}: save unsaved changes in the editor before replacing.","search.replacedDone":"Replaced {count} occurrence(s) in {files} file(s).","search.replacedWithSkips":"Replaced {count} occurrence(s) in {files} file(s); {notes}.","search.skipDirtyNote":"skipped {count} unsaved file(s)","search.skipOtherNote":"skipped {count} non-text/unreadable file(s)","explorer.menuAria":"File tree actions","explorer.menuNewFile":"New File...","explorer.menuNewFolder":"New Folder...","explorer.menuOpen":"Open","explorer.menuPinFile":"Pin File","explorer.menuUnpinFile":"Unpin File","explorer.menuRename":"Rename","explorer.menuCopyRelativePath":"Copy Relative Path","explorer.toastRenamed":"Renamed to {name}","explorer.toastDeleted":"Deleted {name}","explorer.menuCopiedRelativePath":"Copied relative path","explorer.menuDelete":"Delete","explorer.menuFindInFolder":"Find in Folder...","explorer.menuFindInWorkspace":"Find in Workspace...","explorer.menuOpenInTerminal":"Open in Integrated Terminal","explorer.menuRevealInFileManager":"Reveal in File Manager","explorer.menuOpenChanges":"Open Changes","explorer.menuAddToChat":"Add to Chat","explorer.menuCut":"Cut","explorer.menuCopy":"Copy","explorer.menuPaste":"Paste","explorer.menuDuplicate":"Duplicate","explorer.menuCopyName":"Copy Name","explorer.menuCopiedName":"Copied name","explorer.menuExpandSubfolders":"Expand All Subfolders","explorer.menuCollapseSubfolders":"Collapse Subfolders","explorer.rowExpandSubfolders":"Expand all subfolders in {name}","explorer.rowCollapseSubfolders":"Collapse all subfolders in {name}","explorer.menuRefreshFolder":"Refresh","explorer.toastCut":"Cut {name} \u2014 select a folder and paste","explorer.toastCopied":"Copied {name}","explorer.toastPasted":"Pasted {name}","explorer.toastMoved":"Moved to {path}","explorer.toastDuplicated":"Created {name}","explorer.toastAddedToChat":"Added {name} to chat","explorer.toastTerminalUnavailable":"Integrated terminal is unavailable in the current session.","explorer.toastRevealFailed":"Unable to open file manager.","explorer.selectedCount":"{count} selected","explorer.clearSelection":"Clear selection","explorer.menuAddSelectedToChat":"Add {count} Items to Chat","explorer.menuDeleteSelected":"Delete {count} Items","explorer.menuCompareSelected":"Compare Selected","explorer.menuSelectForCompare":"Select for Compare","explorer.menuCompareWithSelected":"Compare with {name}","explorer.menuRunTestInTerminal":"Run Test in Terminal","explorer.menuAskAiReviewChanges":"Ask AI to Review Changes","explorer.menuAskAiExplainFolder":"Ask AI to Explain Folder","explorer.dialogDeleteBatchTitle":"Delete {count} selected items?","explorer.dialogDeleteBatchDesc":"This will permanently remove {count} selected item(s) and any nested files from the workspace:","explorer.toastBatchDeleted":"Deleted {count} item(s)","explorer.toastBatchMoved":"Moved {count} item(s) to {dest}","explorer.toastBatchAddedToChat":"Added {count} item(s) to chat","explorer.toastUploadedFiles":"Added {count} file(s) to {dest}","explorer.toastUploadSkipped":"Skipped {count} binary or oversized file(s)","explorer.toastSelectedForCompare":"Selected {name} for compare","explorer.toastTestStarted":"Running test for {name} in terminal"};var EN_PANELS_MESSAGES={"explorer.toastAiPromptInserted":"Prompt inserted into chat composer","explorer.compareTitle":"Compare Files","explorer.compareSwap":"Swap","explorer.compareIdentical":"Files are identical.","explorer.compareLoading":"Loading files for comparison...","explorer.compareUnified":"Unified","explorer.compareSplit":"Split","explorer.compareClose":"Close","tabs.menuAria":"Editor tab actions","tabs.close":"Close","tabs.closeOthers":"Close Others","tabs.closeToRight":"Close to the Right","tabs.closeSaved":"Close Saved","tabs.pin":"Pin File","tabs.unpin":"Unpin File","tabs.revealInExplorer":"Reveal in Explorer","tabs.revealInFileManager":"Reveal in File Manager","tabs.copyRelativePath":"Copy Relative Path","tabs.copyName":"Copy Name","explorer.dialogDeleteFolderTitle":"Delete folder and its contents?","explorer.dialogDeleteFileTitle":"Delete file?","explorer.dialogRenameDirtyTitle":"Rename with unsaved drafts?","explorer.dialogDeleteFolderDesc":"This will permanently remove {path} and all nested files from the workspace.","explorer.dialogDeleteFileDesc":"This will permanently remove {path} from the workspace.","explorer.dialogDeleteDirtyWarn":"{count} open tab(s) have unsaved changes that will be discarded:","explorer.dialogRenameDirtyDesc":"Renaming {from} to {to} affects {count} unsaved tab(s). Their unsaved drafts will move to the new path.","explorer.dialogMoreItems":"... and {count} more","explorer.dialogDeleteConfirm":"Delete Permanently","explorer.dialogDeleting":"Deleting...","explorer.dialogRenameConfirm":"Rename & Keep Drafts","explorer.dialogRenaming":"Renaming...","problems.ariaLabel":"Diagnostics and References","problems.viewTabsAria":"Bottom panel view","problems.filterAria":"Filter problems by severity","problems.tabProblems":"Problems ({count})","problems.tabReferences":"References ({count})","problems.filterAll":"All ({count})","problems.filterErrors":"Errors ({count})","problems.filterWarnings":"Warnings ({count})","problems.noProblems":"No problems detected in the workspace.","problems.noProblemsInFilter":"No problems detected in this filter.","problems.searchingReferences":"Searching semantic references...","problems.noReferences":"No references found for this symbol.","problems.referencesHint":"Place the cursor on a symbol and click Refs (Shift+F12) to inspect references.","problems.closePanel":"Close panel","problems.closePanelTitle":"Close panel (Esc)","problems.scanWorkspaceBtn":"Workspace Scan (Oxlint)","problems.rescanWorkspaceBtn":"Rescan","problems.scanningWorkspace":"Scanning...","problems.clearWorkspaceScanBtn":"Clear Scan","problems.scopeOpenFilesOnly":"Open files only","problems.scanSummary":"Workspace scan \xB7 {duration} \xB7 {files} files","problems.scanFailed":"Workspace scan failed: {message}","problems.clearFailed":"Failed to clear workspace scan: {message}","problems.sourceAria":"Filter problems by source","problems.sourceAll":"All Sources","problems.sourceOxlint":"Oxlint","problems.sourceTypeScript":"TS","problems.sourceAstGrep":"AST","problems.searchPlaceholder":"Filter by rule or path...","problems.searchAria":"Filter problems by rule or file path","problems.groupByAria":"Group problems by","problems.groupByFile":"By File","problems.groupByRule":"By Rule","problems.sendToAiBtn":"Ask AI","problems.sendToAiTitle":"Send this diagnostic directly to AI to fix","problems.batchAiFixBtn":"AI Batch Fix ({count})","problems.batchAiFixTitle":"Send this group of issues to AI to batch-fix","problems.sentToAiToast":"Sent to AI to fix","problems.sendToAiFailed":"Failed to send to AI; check active session","status.openGitDiff":"Open Git Diff","status.noGitRepo":"No Git repo","status.noGitRepoTitle":"Current project directory is not a Git repository","status.offline":"IDE offline","status.changed":"{count} changed","status.lspDiagnosticsTitle":"LSP Diagnostics: {errors} errors, {warnings} warnings","status.search":"Search","status.searchTitle":"Search across workspace files","status.tools":"{count} tools","status.toolsTitle":"AI tool calls observed in this workspace session","status.noGit":"No Git","extensions.title":"EXTENSIONS","extensions.enabledCount":"{enabled}/{total}","extensions.refresh":"Refresh extensions","extensions.scopeLabel":"Configuration scope","extensions.scopeGlobal":"Global","extensions.scopeProject":"Project","extensions.searchPlaceholder":"Search extensions...","extensions.searchAria":"Search editor extensions","extensions.clearFilter":"Clear filter","extensions.filterAria":"Filter extensions by category","extensions.filterAll":"All","extensions.filterRecommended":"Recommended","extensions.filterLsp":"LSP","extensions.filterSnippets":"Snippets","extensions.filterEditor":"Editor","extensions.filterVim":"Vim","extensions.kindVim":"Vim","extensions.vimInactiveNotice":"Vim mode is currently off. Extensions take effect once enabled.","extensions.vimEnableAction":"Enable Vim","editor.vimModeToggleTitle":"Click to toggle Vim / Nvim keymap mode","editor.vimModeOn":"Vim","editor.vimModeOff":"Vim","editorExtensions.items.vimRelativeNumbers.name":"Hybrid relative line numbers","editorExtensions.items.vimRelativeNumbers.description":"Shows absolute number on the current line and relative offsets elsewhere for faster jumps.","editorExtensions.items.vimFolding.name":"Code folding (za / zc / zo / zM / zR)","editorExtensions.items.vimFolding.description":"Bridges Monaco folding commands for single block, recursive (zC/zO), and full-file folds.","editorExtensions.items.vimComment.name":"Comment operator (gcc / gc)","editorExtensions.items.vimComment.description":"Toggle line comments with gcc in Normal mode and gc in Visual mode.","editorExtensions.items.vimClipboard.name":'System clipboard registers ("+ / "*)',"editorExtensions.items.vimClipboard.description":'Syncs yank and paste operations with the OS clipboard via "+ and "* registers.',"editorExtensions.settings.vimClipboardUnnamedplus.label":"Use system clipboard by default (unnamedplus)","editorExtensions.settings.vimClipboardUnnamedplus.description":"When enabled, standard yank and paste operations read/write the OS clipboard.","editorExtensions.items.vimTabNavigation.name":"Tab navigation (gt / gT)","editorExtensions.items.vimTabNavigation.description":"Cycle through open editor tabs with gt (next) and gT (previous).","editorExtensions.items.vimEscapeClearSearch.name":"Esc clears search highlights","editorExtensions.items.vimEscapeClearSearch.description":"Pressing Esc in Normal mode clears active search highlights (:nohlsearch).","editorExtensions.items.vimInsertEscape.name":"Insert mode escape sequence","editorExtensions.items.vimInsertEscape.description":"Exit Insert mode back to Normal mode quickly with a two-key sequence.","editorExtensions.settings.vimInsertEscapeSequence.label":"Escape sequence","editorExtensions.settings.vimInsertEscapeSequence.description":"Choose jk or jj to exit Insert mode.","editorExtensions.items.vimCenterOnSearch.name":"Center viewport on search (n / N)","editorExtensions.items.vimCenterOnSearch.description":"Automatically centers the cursor line after jumping with n or N.","editorExtensions.items.vimMoveAndIndent.name":"Visual move & indent (J / K / < / >)","editorExtensions.items.vimMoveAndIndent.description":"Move selected lines up/down with K/J and indent/outdent with >/< in Visual mode.","editorExtensions.items.vimDiagnosticNav.name":"Diagnostic navigation ([d / ]d)","editorExtensions.items.vimDiagnosticNav.description":"Jump to previous or next LSP diagnostic marker with [d and ]d in Normal mode.","editorExtensions.items.vimCheatsheet.name":"Vim keymap cheatsheet (g? / <Space>?)","editorExtensions.items.vimCheatsheet.description":"Opens a categorized, searchable reference of shortcuts for all currently enabled Vim extensions.","editor.vimCheatsheetTriggerTitle":"Open Vim keymap cheatsheet (g? / <Space>?)","vimCheatsheet.title":"Vim Keymap Cheatsheet","vimCheatsheet.activeCount":"{enabled}/{total} Vim extensions active","vimCheatsheet.manageExtensions":"Manage Vim extensions","vimCheatsheet.close":"Close","vimCheatsheet.searchPlaceholder":"Search keys or actions (e.g. za, gcc, fold)...","vimCheatsheet.showDisabled":"Show disabled","vimCheatsheet.categoriesAria":"Filter Vim shortcuts by category","vimCheatsheet.categoryAll":"All","vimCheatsheet.empty":"No matching Vim shortcuts found.","vimCheatsheet.disabledTag":"Disabled","extensions.loading":"Loading extensions...","extensions.loadError":"Failed to load editor extensions.","extensions.retry":"Retry","extensions.unavailable":"Editor extensions service is not available.","extensions.emptyFilter":"No extensions match the current filter.","extensions.recommendedBadge":"Recommended","extensions.projectOverrideBadge":"Project override","extensions.kindLsp":"LSP","extensions.kindFeature":"Editor","extensions.kindSnippets":"Snippets","extensions.kindFormatter":"Formatter","extensions.kindSchema":"Schema","extensions.statusActive":"Active","extensions.statusRunning":"Running","extensions.statusStarting":"Starting","extensions.statusIdle":"Ready","extensions.statusMissingBinary":"Missing binary","extensions.statusError":"Error","extensions.statusDisabled":"Disabled","extensions.restart":"Restart","extensions.restarted":"Language server restarted","extensions.actionFailed":"Failed to update extension","extensions.overrideAria":"Project override for {name}","extensions.overrideInherit":"Inherit","extensions.overrideOn":"On","extensions.overrideOff":"Off","extensions.install":"Install","extensions.installing":"Installing\u2026","extensions.statusNotInstalled":"Not installed","extensions.installingProgress":"Downloading & verifying\u2026","extensions.installedToast":"Installed {name}","extensions.uninstall":"Uninstall","extensions.confirmUninstall":"Confirm","extensions.cancel":"Cancel","extensions.copy":"Copy","extensions.copied":"Copied","extensions.copyInstallCmd":"Copy install command","extensions.redetect":"Re-detect","extensions.redetectTitle":"Re-detect local runtime and restart language server","extensions.sourceWorkspace":"Workspace","extensions.sourceManaged":"Managed","extensions.sourceSystemPath":"System","extensions.settings":"Settings","extensions.save":"Save","editorExtensions.items.tailwindcss.name":"Tailwind CSS LSP","editorExtensions.items.tailwindcss.description":"Class completions, hover previews, and v3/v4 directives for Tailwind CSS.","editorExtensions.settings.registryMode.label":"Registry Mirror","editorExtensions.settings.registryMode.description":"Package registry source for zero-npm managed installs.","editorExtensions.settings.customRegistryUrl.label":"Custom Registry URL","editorExtensions.settings.emmetTriggerOnTab.label":"Trigger Expansion on Tab","editorExtensions.settings.emmetTriggerOnTab.description":"Expand Emmet abbreviations directly when pressing Tab outside selections and suggest popups.","editorExtensions.settings.emmetShowSuggestions.label":"Show Abbreviation Suggestions","editorExtensions.settings.emmetShowSuggestions.description":"Show Emmet abbreviation completions in the autocomplete popup.","editorExtensions.settings.formatOnSave.label":"Format on Save","editorExtensions.settings.formatOnSave.description":"Automatically run the active formatter before saving a file (2.5s timeout fallback).","editorExtensions.settings.fixOnSave.label":"Auto-Fix on Save","editorExtensions.settings.fixOnSave.description":"Automatically add missing imports and apply LSP source.fixAll fixes before formatting and saving (1.5s timeout fallback).","editorExtensions.settings.emmetDefaultLang.label":"HTML Document Language (lang)","editorExtensions.settings.emmetDefaultLang.description":"Default lang attribute injected when expanding HTML boilerplate (!), e.g. en or zh-CN.","editorExtensions.settings.customRegistryUrl.description":"Optional registry URL when Registry Mirror is set to custom.","editorExtensions.settings.tailwindConfigFile.label":"Tailwind Entry / Config File","editorExtensions.settings.tailwindConfigFile.description":"Relative path to Tailwind v4 CSS entry (e.g. frontend/src/styles.css) or v3 config. Leave blank for auto-detection.","editorExtensions.settings.tailwindClassFunctions.label":"Class Helper Functions","editorExtensions.settings.tailwindClassFunctions.description":"Comma-separated helper function names for className completion (e.g. cn, clsx, cva, twMerge).","editorExtensions.settings.oxlintRun.label":"Lint Trigger","editorExtensions.settings.oxlintRun.description":"Run Oxlint diagnostics live while typing (onType) or only when saving files (onSave).","editorExtensions.settings.oxlintConfigPath.label":"Config File Path","editorExtensions.settings.oxlintConfigPath.description":"Optional custom .oxlintrc.json path relative to the workspace root (leave empty to auto-discover).","editorExtensions.settings.oxlintTypeAware.label":"Type-Aware Linting","editorExtensions.settings.oxlintTypeAware.description":"Enable type-aware Promise and TypeScript rules in the editor (requires oxlint-tsgolint in the project).","editorExtensions.settings.oxlintUnusedDisableDirectives.label":"Unused Disable Directives","editorExtensions.settings.oxlintUnusedDisableDirectives.description":"Report redundant // oxlint-disable comments as allow (ignored), warn, or deny (error).","editorExtensions.settings.tsEngine.label":"Language Server Engine","editorExtensions.settings.tsEngine.description":"auto prefers installed TSServer (full VS Code Quick Fixes & Refactors) and falls back to built-in TS7 Native.","editorExtensions.items.astGrep.name":"AST Rules Engine (ast-grep LSP)","editorExtensions.items.astGrep.description":"Built-in structural AST rule diagnostics and deterministic Quick Fixes powered by bundled ast-grep.","editorExtensions.items.typescript.name":"TypeScript & JavaScript LSP","editorExtensions.items.typescript.description":"Diagnostics, completions, hover, navigation, and full VS Code Quick Fixes & Refactors (installable).","editorExtensions.items.python.name":"Python LSP","editorExtensions.items.python.description":"Static analysis, completions, and go-to-definition for Python projects.","editorExtensions.items.go.name":"Go LSP (gopls)","editorExtensions.items.go.description":"Type checking, completions, and references for Go modules.","editorExtensions.items.rust.name":"Rust LSP (rust-analyzer)","editorExtensions.items.rust.description":"Semantic diagnostics, completions, and navigation for Cargo crates.","editorExtensions.items.ruffLsp.name":"Ruff Python LSP (ruff server)","editorExtensions.items.ruffLsp.description":"Instant Python lint diagnostics, Quick Fixes, and import sorting via Astral Ruff.","editorExtensions.items.htmlLsp.name":"HTML LSP (vscode-html-language-server)","editorExtensions.items.htmlLsp.description":"Official VS Code HTML completions, hover, validation, and formatting.","editorExtensions.items.cssLsp.name":"CSS/SCSS/Less LSP (vscode-css-language-server)","editorExtensions.items.cssLsp.description":"Official VS Code CSS, SCSS, and Less diagnostics, completions, color swatches, and Quick Fixes.","editorExtensions.items.jsonLsp.name":"JSON LSP (vscode-json-language-server)","editorExtensions.items.jsonLsp.description":"Official VS Code JSON/JSONC schema validation, hover, and completions.","editorExtensions.items.yamlLsp.name":"YAML LSP (yaml-language-server)","editorExtensions.items.yamlLsp.description":"Red Hat YAML language server with SchemaStore validation, hover, and completions.","editorExtensions.items.clangd.name":"C/C++ LSP (clangd)","editorExtensions.items.clangd.description":"Official LLVM clangd with clang-tidy diagnostics, Quick Fixes, and header insertion.","editorExtensions.items.javaLsp.name":"Java LSP (Eclipse JDT LS)","editorExtensions.items.javaLsp.description":"Official Eclipse JDT Language Server for Maven and Gradle Java projects.","editorExtensions.items.vueLsp.name":"Vue LSP (@vue/language-server 2.2)","editorExtensions.items.vueLsp.description":"Official Vue SFC template, script, and TypeScript intelligence in single-process mode.","editorExtensions.items.svelteLsp.name":"Svelte LSP (svelte-language-server)","editorExtensions.items.svelteLsp.description":"Official Svelte component diagnostics, completions, and TypeScript navigation.","editorExtensions.items.zigLsp.name":"Zig LSP (zls)","editorExtensions.items.zigLsp.description":"Zig Language Server with semantic completions, hover docs, and build.zig support.","editorExtensions.items.tomlLsp.name":"TOML LSP (Taplo)","editorExtensions.items.tomlLsp.description":"Schema-aware validation, hover, and completions for Cargo.toml, pyproject.toml, and TOML files.","editorExtensions.items.luaLsp.name":"Lua LSP (lua-language-server)","editorExtensions.items.luaLsp.description":"LuaLS static analysis, annotations, completions, and workspace symbol navigation.","editorExtensions.items.prismaLsp.name":"Prisma LSP (@prisma/language-server)","editorExtensions.items.prismaLsp.description":"Schema validation, model completions, and formatting for Prisma schema files.","editorExtensions.items.bashLsp.name":"Bash / Shell LSP (bash-language-server)","editorExtensions.items.bashLsp.description":"Shell script completions, hover docs, and diagnostics for Bash and POSIX scripts.","editorExtensions.items.dockerfileLsp.name":"Dockerfile LSP","editorExtensions.items.dockerfileLsp.description":"Instruction completions, hover documentation, and linting for Dockerfile and Containerfile.","editorExtensions.items.markdownLsp.name":"Markdown LSP (Marksman)","editorExtensions.items.markdownLsp.description":"Wiki-link navigation, heading references, and workspace diagnostics for Markdown docs.","editorExtensions.items.kotlinLsp.name":"Kotlin LSP (kotlin-language-server)","editorExtensions.items.kotlinLsp.description":"Diagnostics, completions, and navigation for Gradle and Maven Kotlin projects (requires JDK 17+).","editorExtensions.items.emmet.name":"Emmet","editorExtensions.items.emmet.description":"Abbreviation expansion for HTML, JSX/TSX (className), and CSS.","editorExtensions.items.jsxAutoClose.name":"JSX / HTML Auto Close Tag","editorExtensions.items.jsxAutoClose.description":"Automatically inserts closing tags while skipping void tags and TS generics.","editorExtensions.items.reactSnippets.name":"React & TypeScript Snippets","editorExtensions.items.reactSnippets.description":"Common React component, hooks, and TypeScript boilerplate snippets.","editorExtensions.items.oxlint.name":"Oxlint Linter (LSP)","editorExtensions.items.oxlint.description":"Rust-powered Oxc linter via resident oxlint --lsp with real-time diagnostics, React/A11y/Import checks, and Quick Fixes.","editorExtensions.items.oxfmt.name":"Oxfmt Code Formatter (LSP)","editorExtensions.items.oxfmt.description":"Rust-powered Prettier-compatible formatter via resident oxfmt --lsp for TS/JS, JSON/JSONC, CSS/SCSS/LESS, HTML, Markdown/MDX, YAML, TOML, GraphQL, Vue, Svelte, and Astro.","editorExtensions.items.prettier.name":"Prettier Code Formatter","editorExtensions.items.prettier.description":"Format Markdown/MDX, JSON/JSONC, YAML, TS/JS, CSS/SCSS/LESS, HTML, and GraphQL via workspace or managed Prettier.","editorExtensions.items.biome.name":"Biome Formatter","editorExtensions.items.biome.description":"Fast formatting for TS/JS, JSON/JSONC, and CSS using workspace, managed, or system Biome.","editorExtensions.items.ruff.name":"Ruff Python Formatter","editorExtensions.items.ruff.description":"Ultra-fast Python formatting using system Ruff CLI (ruff format), compatible with Black.","editorExtensions.items.gofmt.name":"Go Formatter (gofmt)","editorExtensions.items.gofmt.description":"Official Go source code formatting via system gofmt.","editorExtensions.items.rustfmt.name":"Rust Formatter (rustfmt)","editorExtensions.items.rustfmt.description":"Official Rust source code formatting via system rustfmt (respects rustfmt.toml).","editorExtensions.items.taplo.name":"Taplo TOML Formatter","editorExtensions.items.taplo.description":"Format Cargo.toml, pyproject.toml, and TOML files via managed or system Taplo CLI.","editorExtensions.items.shfmt.name":"Shell Formatter (shfmt)","editorExtensions.items.shfmt.description":"Format Bash, Zsh, and POSIX shell scripts via system shfmt.","editorExtensions.items.pathIntellisense.name":"Path IntelliSense","editorExtensions.items.pathIntellisense.description":"Relative file and directory path completions inside imports and strings.","editorExtensions.items.todoHighlight.name":"TODO / FIXME Highlight","editorExtensions.items.todoHighlight.description":"Subtle semantic highlights for TODO, FIXME, BUG, HACK, and NOTE comment tags.","editorExtensions.items.jsonSchemas.name":"Built-in JSON Schemas","editorExtensions.items.jsonSchemas.description":"Offline validation and completions for package.json, tsconfig.json, and atelier-plugin.json.","editorExtensions.items.markdownEditing.name":"Markdown Editing Essentials","editorExtensions.items.markdownEditing.description":"Smart list/quote continuation, Tab list indent, inline formatting shortcuts (Insert-only in Vim), task toggle, and smart URL paste linking.","editorExtensions.settings.markdownAutoContinueLists.label":"Auto-Continue Lists & Quotes","editorExtensions.settings.markdownAutoContinueLists.description":"Continue list, task, and blockquote prefixes on Enter, exit on empty items, and indent with Tab/Shift+Tab.","editorExtensions.settings.markdownSmartPasteUrl.label":"Smart Paste URL Linking","editorExtensions.settings.markdownSmartPasteUrl.description":"Wrap selected text into a Markdown link when pasting an http/https URL.","editorExtensions.items.inlineGitBlame.name":"Inline Git Blame","editorExtensions.items.inlineGitBlame.description":"Subtle end-of-line author, relative time, and commit summary for the active cursor line.","editor.languageModeTitle":"Select Language Mode","editor.languageSearchPlaceholder":"Search language mode...","editor.languageAutoDetect":"Auto Detect (Reset)","editor.languageAssociatePattern":"Always open {pattern} as {lang}","editor.languageClearAssociation":"Clear default association for {pattern} ({lang})","editor.languageAssociationSaved":"Associated {pattern} with {lang}","editor.languageAssociationCleared":"Cleared association for {pattern}","extensions.addCustomLsp":"Add Custom LSP","extensions.snippetsBtn":"Snippets","extensions.openSnippetStudio":"Open Snippet Studio","extensions.manageSnippets":"Manage Snippets","extensions.moreActions":"Add & manage extensions","extensions.openSnippetStudioDesc":"Edit builtin, user, and project snippet packs","extensions.addCustomLspDesc":"Register a local stdio language server","extensions.lspContextHint":"Missing a language? Add a custom stdio server","extensions.snippetsContextHint":"Create, edit, or import VS Code snippet packs","extensions.openStudioShort":"Open Studio","extensions.addLspShort":"+ Add LSP","extensions.customBadge":"Custom","extensions.edit":"Edit","extensions.delete":"Delete","extensions.confirmDelete":"Confirm Delete","extensions.logs":"Logs","customLsp.addTitle":"Add Custom Local Stdio LSP","customLsp.editTitle":"Edit Custom Local Stdio LSP","customLsp.modeLabel":"Configuration mode","customLsp.modeForm":"Form","customLsp.modeJson":"JSON","customLsp.presetPlaceholder":"Quick-fill from 17 presets (Terraform, Zig, Ruby, Gleam...)","customLsp.presetNoMatch":"No matching presets or languages.","customLsp.fieldId":"Server ID (custom.*)","customLsp.fieldName":"Display Name","customLsp.fieldCommand":"Command (PATH or absolute path)","customLsp.fieldArgs":"Arguments (space separated)","customLsp.fieldLanguageId":"LSP Language ID","customLsp.fieldExtensions":"Extensions (e.g. .tf, .tfvars)","customLsp.fieldFilenames":"Exact Filenames (optional)","customLsp.fieldRootMarkers":"Root Markers (e.g. .git, Cargo.toml)","customLsp.fieldRequireRootMarker":"Require root marker before starting","customLsp.builtinCoexistHint":"A built-in LSP already covers this language. Custom LSP runs at higher priority (150) alongside it; you can disable the built-in one if you prefer exclusive results.","customLsp.testBtn":"Test Connection","customLsp.testing":"Testing...","customLsp.saving":"Saving...","customLsp.testSuccess":"Handshake succeeded","customLsp.testFailed":"Handshake failed","customLsp.errInvalidId":'ID must start with "custom." followed by lowercase letters, numbers, dots, underscores, or hyphens.',"customLsp.errRequiredFields":"Display Name, Language ID, and Command are required.","customLsp.errExtensionsRequired":"Provide at least one file extension or exact filename.","customLsp.errInvalidJson":"Invalid JSON configuration.","customLsp.logsTitle":"LSP Logs \u2014 {name}","customLsp.logsLoading":"Loading logs...","customLsp.logsEmpty":"No stderr or protocol log messages captured yet.","problems.astRulesBtn":"AST Rules","problems.astRulesTitle":"Manage AST rules and Before/After Rule Builder","problems.aiFixBtn":"AI Fix","problems.aiFixTitle":"Run inline AI fix for this diagnostic","astRules.modalTitle":"AST Rules & Rule Builder","astRules.tabsAria":"AST rules modal sections","astRules.refresh":"Refresh","astRules.tabRules":"Project Rules","astRules.tabBuilder":"Rule Builder","astRules.noProject":"Open a project workspace to manage AST rules.","astRules.loading":"Loading AST rules and local preferences...","astRules.loadFailed":"Failed to load AST rules.","astRules.saveFailed":"Failed to save local rule preference.","astRules.emptyRules":"No AST rules found in this project.","astRules.localPrefsCaption":"Local preferences are saved in your local SQLite database and never modify .atelier/ast-rules/*.yml.","astRules.badgeZeroToken":"0 Token","astRules.badgeAiFix":"AI Fix","astRules.toggleRuleAria":"Toggle local preference for {id}","astRules.localNotePlaceholder":"Optional local note...","astRules.localNoteAria":"Local note for {id}","astRules.showExamples":"Preview examples","astRules.hideExamples":"Hide examples","astRules.invalidExamplesTitle":"Invalid (triggers diagnostic)","astRules.validExamplesTitle":"Valid (allowed)","astRules.ruleYamlTitle":"Rule YAML","astRules.loadInBuilder":"Load in Builder","astRules.searchPlaceholder":"Filter by rule ID, message, or note...","astRules.filterAria":"Filter AST rules","astRules.filterAll":"All","astRules.filterDisabled":"Disabled","astRules.noMatchingRules":"No AST rules match the current filter.","astRules.metavarHint":"Supports $A, $$$ARGS wildcards","astRules.testExamplesSection":"Test examples (Valid / Invalid)","astRules.previewEmptyHint":"Enter a Before pattern on the left and click Test & Preview to run ast-grep test, inspect YAML, and measure blast radius.","astRules.previewRunningHint":"Running ast-grep test and repository blast radius scan...","astRules.testOutputTitle":"ast-grep test output","astRules.close":"Close","astRules.builderCaption":"Paste concrete Before (bad) and optional After (fixed) code snippets to generate and test an ast-grep rule.","astRules.fieldId":"Rule ID (kebab-case)","astRules.fieldLanguage":"Language","astRules.fieldSeverity":"Severity","astRules.fieldMessage":"Diagnostic Message","astRules.messagePlaceholder":"Describe why this pattern should be avoided","astRules.fieldBeforeCode":"Before (bad code)","astRules.beforePlaceholder":"eval(userInput)","astRules.fieldAfterCode":"After (optional fixed code)","astRules.afterPlaceholder":"safeParse(userInput)","astRules.fieldValidExamples":"Valid examples (optional, separate by blank line)","astRules.fieldInvalidExamples":"Invalid examples (optional, separate by blank line)","astRules.examplesPlaceholder":"const ok = safeParse(raw);","astRules.errInvalidId":"Rule ID must be kebab-case (lowercase letters, digits, hyphens).","astRules.errMessageRequired":"Diagnostic message is required.","astRules.errBeforeCodeRequired":"Before (bad code) snippet is required.","astRules.testAndPreview":"Test & Preview","astRules.previewing":"Testing...","astRules.previewFailed":"Failed to test and preview AST rule.","astRules.previewTestLabel":"ast-grep test","astRules.testPassed":"Passed","astRules.testFailed":"Failed","astRules.blastRadiusCount":"Blast Radius: {count} matches","astRules.blastRadiusWarning":"High blast radius: {count} workspace matches exceed the {threshold}-match threshold. Consider narrowing your pattern before saving.","astRules.copyYaml":"Copy YAML","astRules.sampleMatchesLabel":"Sample matches","astRules.removeMatchToggle":"Remove match (fix: '')","astRules.removeMatchHint":"Deletion mode active: matched AST nodes will be removed automatically (emits fix: '', 0-Token deterministic fix).","astRules.previewStaleHint":"Draft or examples changed since last test.","astRules.refreshPreview":"Re-run","astRules.exampleRewriteTitle":"Example Rewrite Preview (Before \u2192 After)","astRules.exampleNotMatched":"Not matched","astRules.exampleMatchedNoFix":"Matched (no fix)","astRules.exampleRewritten":"Rewritten","astRules.exampleUnchanged":"Matched (unchanged)","astRules.exampleDeleted":"(matched code removed)","astRules.exampleNoFixHint":'Add After code on the left or enable "Remove match" to preview rewritten output.',"astRules.fixStarting":"Starting inline AI fix...","astRules.fixRefining":"Refining inline AI fix...","astRules.fixFailed":"Inline AI fix failed."};var ZH_CORE_MESSAGES={"slot.explorer":"\u8D44\u6E90\u7BA1\u7406\u5668","slot.search":"\u641C\u7D22","slot.extensions":"\u6269\u5C55","slot.problems":"\u95EE\u9898","slot.problemsFull":"\u95EE\u9898\u4E0E\u5F15\u7528","slot.branchStatus":"\u4ED3\u5E93\u72B6\u6001","slot.quickOpen":"\u5FEB\u901F\u6253\u5F00","surface.codeViewer":"\u4EE3\u7801\u7F16\u8F91\u5668","surface.workspaceSearch":"\u4EE3\u7801\u641C\u7D22","editor.openProblemsPanel":"\u6253\u5F00\u95EE\u9898\u9762\u677F\uFF08\u5F53\u524D\u6587\u4EF6 {count} \u9879\uFF09","editor.refsCount":"{count} \u5904\u5F15\u7528","editor.cursorPosition":"\u884C {line}\uFF0C\u5217 {column}","editor.lineCount":"\u5171 {count} \u884C","editor.updatedAt":"\u66F4\u65B0\u4E8E {time}","editor.unsavedStatus":"\u672A\u4FDD\u5B58 \xB7 Cmd/Ctrl+S","editor.syncedStatus":"\u5DF2\u540C\u6B65","editor.lspProgressStarting":"\u6B63\u5728\u542F\u52A8 {server}\u2026","editor.lspProgressIndexing":"\u6B63\u5728\u7D22\u5F15 {server}\u2026","editor.lspProgressQuerying":"\u6B63\u5728\u5206\u6790 {server}\u2026","editor.lspProgressReady":"\u7D22\u5F15\u5C31\u7EEA","explorer.title":"\u8D44\u6E90\u7BA1\u7406\u5668","explorer.tabFiles":"\u6587\u4EF6","explorer.tabPinned":"\u7F6E\u9876","explorer.openSearch":"\u6253\u5F00\u5168\u5C40\u4EE3\u7801\u641C\u7D22","explorer.filterPlaceholder":"\u7B5B\u9009\u5DF2\u52A0\u8F7D\u6587\u4EF6...","explorer.filterAria":"\u7B5B\u9009\u5DF2\u52A0\u8F7D\u6587\u4EF6","explorer.sectionTitle":"\u6587\u4EF6\u6811","explorer.newFile":"\u65B0\u5EFA\u6587\u4EF6","explorer.newFolder":"\u65B0\u5EFA\u6587\u4EF6\u5939","explorer.revealActive":"\u5728\u6587\u4EF6\u6811\u4E2D\u5B9A\u4F4D\u5F53\u524D\u6587\u4EF6","explorer.expandAll":"\u5C55\u5F00\u5168\u90E8\u6587\u4EF6\u5939","explorer.expandAllTruncated":"\u5DF2\u5C55\u5F00\u524D {count} \u4E2A\u6587\u4EF6\u5939\uFF08\u76EE\u5F55\u8F83\u591A\u5DF2\u622A\u65AD\uFF09","explorer.collapseAll":"\u6298\u53E0\u5168\u90E8\u6587\u4EF6\u5939","explorer.refreshTree":"\u5237\u65B0\u6587\u4EF6\u6811","explorer.loadingRoot":"\u6B63\u5728\u52A0\u8F7D\u5DE5\u4F5C\u533A...","explorer.emptyFilter":"\u6CA1\u6709\u5339\u914D\u7B5B\u9009\u6761\u4EF6\u7684\u5DF2\u52A0\u8F7D\u6587\u4EF6\u3002","explorer.emptyWorkspace":"\u5DE5\u4F5C\u533A\u76EE\u5F55\u4E3A\u7A7A\u3002","explorer.noPinned":"\u6682\u65E0\u7F6E\u9876\u6587\u4EF6\u3002\u70B9\u51FB\u7F16\u8F91\u5668\u5DE5\u5177\u680F\u4E2D\u7684\u56FE\u9489\u6309\u94AE\u5373\u53EF\u5C06\u5E38\u7528\u6587\u4EF6\u56FA\u5B9A\u5230\u8FD9\u91CC\u3002","explorer.noPinnedFilter":"\u6CA1\u6709\u5339\u914D\u7B5B\u9009\u6761\u4EF6\u7684\u7F6E\u9876\u6587\u4EF6\u3002","explorer.clearFilter":"\u6E05\u7A7A\u7B5B\u9009","explorer.aiModifiedHeader":"\u672C\u8F6E AI \u4FEE\u6539","explorer.aiBadge":"AI","explorer.aiBadgeTitle":"\u8FD1\u671F\u7531 AI \u4FEE\u6539\u8FC7\u7684\u6587\u4EF6","explorer.clearAiTouched":"\u6E05\u7A7A AI \u4FEE\u6539\u6807\u8BB0","explorer.rename":"\u91CD\u547D\u540D","explorer.delete":"\u5220\u9664","explorer.confirmDelete":"\u786E\u8BA4\u5220\u9664","explorer.cancel":"\u53D6\u6D88","explorer.newFilePlaceholder":"\u8F93\u5165\u6587\u4EF6\u8DEF\u5F84\uFF0C\u5982 src/app.ts","explorer.newFolderPlaceholder":"\u8F93\u5165\u76EE\u5F55\u8DEF\u5F84\uFF0C\u5982 src/utils","outline.title":"\u5927\u7EB2","outline.filterPlaceholder":"\u7B5B\u9009\u7B26\u53F7...","outline.filterAria":"\u7B5B\u9009\u5F53\u524D\u6587\u4EF6\u7B26\u53F7","outline.noActiveFile":"\u6253\u5F00\u6587\u4EF6\u540E\u5373\u53EF\u67E5\u770B\u4EE3\u7801\u5927\u7EB2\u3002","outline.empty":"\u5F53\u524D\u6587\u4EF6\u672A\u63D0\u53D6\u5230\u7B26\u53F7\u3002","outline.count":"{count}","outline.symbolTitle":"{name}\uFF08\u7B2C {line} \u884C\uFF09","outline.resizeAria":"\u8C03\u6574\u5927\u7EB2\u9762\u677F\u9AD8\u5EA6","outline.resizeTitle":"\u62D6\u52A8\u8C03\u6574\u5927\u7EB2\u9AD8\u5EA6\uFF08\u53CC\u51FB\u91CD\u7F6E\uFF09","outline.sortByPosition":"\u6309\u4EE3\u7801\u884C\u53F7\u6392\u5E8F","outline.sortByName":"\u6309\u7B26\u53F7\u540D\u79F0\u6392\u5E8F\uFF08A-Z\uFF09","outline.structureOnly":"\u4EC5\u770B\u7ED3\u6784\uFF08\u9690\u85CF\u5C40\u90E8\u53D8\u91CF\u4E0E\u5C5E\u6027\uFF09","outline.showAllSymbols":"\u663E\u793A\u5168\u90E8\u7B26\u53F7\uFF08\u542B\u5C40\u90E8\u53D8\u91CF\u4E0E\u5C5E\u6027\uFF09","outline.collapseAll":"\u5168\u90E8\u6298\u53E0\u5927\u7EB2\u8282\u70B9","outline.expandAll":"\u5168\u90E8\u5C55\u5F00\u5927\u7EB2\u8282\u70B9","outline.toggleNode":"\u5C55\u5F00\u6216\u6298\u53E0 {name}","outline.clearFilter":"\u6E05\u7A7A\u7B26\u53F7\u7B5B\u9009","timeline.title":"\u65F6\u95F4\u7EBF","timeline.scopeWorkspace":"\u5DE5\u4F5C\u533A","timeline.switchToWorkspace":"\u5207\u6362\u5230\u5DE5\u4F5C\u533A\u63D0\u4EA4\u5386\u53F2","timeline.switchToFile":"\u5207\u6362\u5230\u5F53\u524D\u6587\u4EF6\u5386\u53F2","timeline.refresh":"\u5237\u65B0\u65F6\u95F4\u7EBF","timeline.loading":"\u6B63\u5728\u52A0\u8F7D\u63D0\u4EA4\u5386\u53F2...","timeline.empty":"\u6682\u65E0 Git \u63D0\u4EA4\u8BB0\u5F55\u3002","timeline.loadMore":"\u52A0\u8F7D\u66F4\u591A\u63D0\u4EA4","timeline.resizeAria":"\u8C03\u6574\u65F6\u95F4\u7EBF\u9762\u677F\u9AD8\u5EA6","timeline.resizeTitle":"\u62D6\u52A8\u8C03\u6574\u65F6\u95F4\u7EBF\u9AD8\u5EA6\uFF08\u53CC\u51FB\u91CD\u7F6E\uFF09","timeline.diffTitle":"\u63D0\u4EA4\u5DEE\u5F02\u5BF9\u6BD4","timeline.diffLoading":"\u6B63\u5728\u52A0\u8F7D\u63D0\u4EA4\u5DEE\u5F02...","timeline.diffEmpty":"\u8BE5\u63D0\u4EA4\u65E0\u53EF\u89C1\u5DEE\u5F02\u5185\u5BB9\u3002","timeline.diffBinary":"\u4E8C\u8FDB\u5236\u6587\u4EF6\u53D8\u66F4\u6682\u4E0D\u652F\u6301\u6587\u672C\u5DEE\u5F02\u9884\u89C8\u3002","timeline.filesCount":"{count} \u4E2A\u6587\u4EF6","timeline.compareWithWorkingTree":"\u4E0E\u5F53\u524D\u5DE5\u4F5C\u533A\u5BF9\u6BD4","timeline.showCommitDiff":"\u67E5\u770B\u672C\u6B21\u63D0\u4EA4\u53D8\u66F4","timeline.workingTreeModeBadge":"\u5BF9\u6BD4\u5F53\u524D\u5DE5\u4F5C\u533A","timeline.copyHash":"\u590D\u5236\u54C8\u5E0C","timeline.copiedOid":"\u5DF2\u590D\u5236\u63D0\u4EA4 {oid}","timeline.openFile":"\u6253\u5F00\u6587\u4EF6","editor.binaryInactiveDraft":"\u8BF7\u7528\u539F\u7F16\u8F91\u5668\u91CD\u65B0\u6253\u5F00\u6B64\u6587\u4EF6\u4EE5\u7EE7\u7EED\u7F16\u8F91\u4FDD\u7559\u7684\u8349\u7A3F\u3002","editor.binaryDisabledDraft":"\u7F16\u8F91\u5668\u5F53\u524D\u4E0D\u53EF\u7528\uFF0C\u8349\u7A3F\u5DF2\u4FDD\u7559\u5728\u6B64\u6807\u7B7E\u9875\u4E2D\u3002","editor.binarySizeLimit":"\u6B64\u7F16\u8F91\u5668\u652F\u6301\u7684\u6587\u4EF6\u5927\u5C0F\u4E0A\u9650\u4E3A 16 MiB\u3002","editor.binaryLoadFailed":"\u6587\u4EF6\u672A\u80FD\u5B8C\u6574\u52A0\u8F7D\u3002","editor.binarySaveUnavailable":"\u7F16\u8F91\u5668\u65E0\u6CD5\u4FDD\u5B58\u6B64\u7248\u672C\u7684\u6587\u4EF6\u3002","editor.navBack":"\u540E\u9000","editor.navForward":"\u524D\u8FDB","editor.navBackWithTarget":"\u540E\u9000 ({target})","editor.navForwardWithTarget":"\u524D\u8FDB ({target})","editor.navTargetDeleted":"\u5DF2\u8DF3\u8FC7\u5DF2\u5220\u9664\u6587\u4EF6\uFF1A{name}","editor.savedAllCount":"\u5DF2\u4FDD\u5B58 {count} \u4E2A\u6587\u4EF6","editor.savedAllPartial":"\u5DF2\u4FDD\u5B58 {saved} \u4E2A\u6587\u4EF6\uFF0C{failed} \u4E2A\u5931\u8D25","editor.noDirtyTabsToSave":"\u6240\u6709\u6253\u5F00\u7684\u6587\u4EF6\u5747\u5DF2\u4FDD\u5B58","editor.quoteToChatShortcut":"\u5F15\u7528\u9009\u4E2D\u4EE3\u7801\u6216\u5F53\u524D\u884C\u81F3 AI \u5BF9\u8BDD\uFF08{shortcut}\uFF09","editor.wrapShortcut":"\u5207\u6362\u81EA\u52A8\u6362\u884C\uFF08{shortcut}\uFF09","tabs.reopenClosed":"\u91CD\u65B0\u6253\u5F00\u521A\u5173\u95ED\u7684\u6807\u7B7E\u9875","tabs.saveAll":"\u4FDD\u5B58\u5168\u90E8\u5DF2\u4FEE\u6539\u6587\u4EF6","editor.empty":"\u4ECE\u5DE6\u4FA7\u8D44\u6E90\u7BA1\u7406\u5668\u4E2D\u9009\u62E9\u6587\u4EF6\u5373\u53EF\u5F00\u59CB\u6D4F\u89C8\u6216\u7F16\u8F91\u3002","editor.streaming":"\u52A0\u8F7D\u4E2D...","editor.externalReadOnly":"\u5916\u90E8\u6807\u51C6\u5E93\uFF08\u53EA\u8BFB\uFF09","editor.save":"\u4FDD\u5B58","editor.saving":"\u4FDD\u5B58\u4E2D...","editor.saveDirtyTitle":"\u4FDD\u5B58\u4FEE\u6539 (Cmd/Ctrl+S)","editor.saveCleanTitle":"\u6240\u6709\u66F4\u6539\u5DF2\u4FDD\u5B58","editor.format":"\u683C\u5F0F\u5316","editor.formatTitle":"\u683C\u5F0F\u5316\u5F53\u524D\u6587\u4EF6 (Shift+Alt+F)","editor.autoFixAll":"\u81EA\u52A8\u4FEE\u590D","editor.autoFixAllTitle":"\u81EA\u52A8\u4FEE\u590D\u5F53\u524D\u6587\u4EF6\u5168\u90E8\u95EE\u9898 (Cmd/Ctrl+Shift+.)","editor.formatMissingInstallable":"{name} \u5C1A\u672A\u5B89\u88C5\uFF0C\u8BF7\u5728\u5DE6\u4FA7\u300C\u6269\u5C55\u300D\u9762\u677F\u4E00\u952E\u5B89\u88C5\u3002","editor.formatMissingCli":"\u672C\u673A\u672A\u68C0\u6D4B\u5230 {name}\uFF0C\u53EF\u5728\u7EC8\u7AEF\u8FD0\u884C\uFF1A{cmd}","editor.refs":"\u5F15\u7528","editor.refsTitle":"\u67E5\u627E\u5149\u6807\u5904\u7B26\u53F7\u7684\u8BED\u4E49\u5F15\u7528 (Shift+F12)","editor.openReferencesPanel":"\u6253\u5F00\u5F15\u7528\u9762\u677F","editor.findTitle":"\u5728\u6587\u4EF6\u5185\u67E5\u627E (Cmd/Ctrl+F)","editor.replaceTitle":"\u5728\u6587\u4EF6\u5185\u67E5\u627E\u5E76\u66FF\u6362 (Cmd/Ctrl+H)","editor.wrap":"\u6362\u884C","editor.wrapTitle":"\u5207\u6362\u81EA\u52A8\u6362\u884C","editor.diff":"\u5BF9\u6BD4","editor.diffTitle":"\u67E5\u770B\u6B64\u6587\u4EF6\u7684 Git Diff","editor.quoteToChat":"\u5F15\u7528\u5230\u5BF9\u8BDD","editor.quoteRangeToChat":"\u5F15\u7528 L{start}-{end}","editor.quoteToChatTitle":"\u5C06\u5F53\u524D\u6587\u4EF6/\u9009\u533A\u4EE3\u7801\u5F15\u7528\u56DE\u586B\u5230\u4F1A\u8BDD\u8F93\u5165\u6846\u5E76\u8FD4\u56DE\u5BF9\u8BDD","editor.quoteInserted":"\u5DF2\u5C06\u4EE3\u7801\u5F15\u7528\u63D2\u5165\u4F1A\u8BDD\u8F93\u5165\u6846","editor.quoteFailed":"\u65E0\u6CD5\u5C06\u5F15\u7528\u63D2\u5165\u5F53\u524D\u5BF9\u8BDD","editor.pin":"\u7F6E\u9876\u6587\u4EF6","editor.unpin":"\u53D6\u6D88\u7F6E\u9876","editor.copyPath":"\u590D\u5236\u76F8\u5BF9\u8DEF\u5F84","editor.copiedPath":"\u8DEF\u5F84\u5DF2\u590D\u5236","editor.openPreview":"\u5728\u5BBF\u4E3B\u6587\u4EF6\u9884\u89C8\u62BD\u5C49\u4E2D\u6253\u5F00","editor.reload":"\u4ECE\u78C1\u76D8\u91CD\u65B0\u52A0\u8F7D","editor.saveAndClose":"\u4FDD\u5B58\u5E76\u5173\u95ED","editor.discardAndClose":"\u653E\u5F03\u66F4\u6539\u5E76\u5173\u95ED","editor.reloadFromDisk":"\u4ECE\u78C1\u76D8\u91CD\u8F7D","editor.svgViewModeAria":"SVG \u89C6\u56FE\u6A21\u5F0F","editor.svgPreviewMode":"\u9884\u89C8","editor.svgSourceMode":"\u6E90\u7801","editor.loadingDocument":"\u6B63\u5728\u52A0\u8F7D\u6587\u6863\u2026","editor.mediaLoading":"\u6B63\u5728\u52A0\u8F7D\u5A92\u4F53\u9884\u89C8...","editor.mediaUnavailable":"\u5F53\u524D\u5BBF\u4E3B\u73AF\u5883\u6682\u4E0D\u652F\u6301\u6587\u4EF6\u9884\u89C8\u7EC4\u4EF6\u3002","editor.openWith":"\u6253\u5F00\u65B9\u5F0F","editor.openWithAria":"\u5207\u6362\u6587\u4EF6\u67E5\u770B\u5668\u6216\u8BBE\u7F6E\u9ED8\u8BA4\u6253\u5F00\u65B9\u5F0F","editor.viewerMediaPreview":"\u5A92\u4F53\u9884\u89C8","editor.viewerMarkdownPreview":"Markdown \u9884\u89C8","editor.viewerMarkdownSplit":"Markdown \u5206\u5C4F\u9884\u89C8","editor.markdownSplitMode":"\u5206\u5C4F","editor.markdownViewModeAria":"Markdown \u89C6\u56FE\u6A21\u5F0F","editor.markdownLargeManualHint":"\u6587\u6863\u8D85\u8FC7 512 KiB\uFF0C\u5DF2\u5207\u6362\u4E3A\u624B\u52A8\u5237\u65B0\u9884\u89C8\u4EE5\u4FDD\u6301\u8F93\u5165\u6D41\u7545","editor.markdownRefreshPreview":"\u5237\u65B0\u9884\u89C8","editor.markdownScrollSync":"\u540C\u6B65\u6EDA\u52A8","editor.markdownScrollSyncOn":"\u5DF2\u5F00\u542F\u5206\u5C4F\u53CC\u5411\u540C\u6B65\u6EDA\u52A8","editor.markdownScrollSyncOff":"\u5DF2\u6682\u505C\u5206\u5C4F\u53CC\u5411\u540C\u6B65\u6EDA\u52A8","editor.viewerCodeEditor":"\u4EE3\u7801\u7F16\u8F91\u5668","editor.viewerDefaultBadge":"\u9ED8\u8BA4","editor.setDefaultForExt":"\u8BBE\u4E3A .{ext} \u9ED8\u8BA4\u6253\u5F00\u65B9\u5F0F","editor.resetDefaultForExt":"\u6062\u590D .{ext} \u9ED8\u8BA4\u6253\u5F00\u65B9\u5F0F","editor.mediaLoadFailed":"\u5A92\u4F53\u6587\u4EF6\u9884\u89C8\u5931\u8D25","editor.mediaOversized":"\u6587\u4EF6\u4F53\u79EF\u8FC7\u5927\uFF0C\u65E0\u6CD5\u5728\u6807\u7B7E\u9875\u5185\u8054\u9884\u89C8\uFF08{size}\uFF0C\u4E0A\u9650 {limit}\uFF09\u3002","editor.mediaRetry":"\u91CD\u8BD5","editor.mediaOpenSource":"\u67E5\u770B\u6E90\u7801","editor.mediaOpenExternal":"\u5728\u62BD\u5C49\u4E2D\u6253\u5F00","editor.mediaTypeMeta":"{type} \xB7 {mime}","editor.binaryUnsupportedTitle":"\u4E8C\u8FDB\u5236\u6587\u4EF6\u4E0D\u652F\u6301\u76F4\u63A5\u4F5C\u4E3A\u6587\u672C\u9884\u89C8","editor.binaryUnsupportedDesc":"\u5F53\u524D {type} \u6587\u4EF6\uFF08{size}\uFF09\u4E3A\u4E8C\u8FDB\u5236\u683C\u5F0F\uFF0C\u6682\u672A\u5185\u7F6E\u5185\u8054\u9884\u89C8\u5668\uFF0C\u53EF\u76F4\u63A5\u4E0B\u8F7D\u6216\u5728\u5916\u90E8\u6253\u5F00\u3002","editor.binaryDownload":"\u4E0B\u8F7D\u6587\u4EF6","editor.externalModifiedBanner":"\u78C1\u76D8\u6587\u4EF6\u5DF2\u5728\u5916\u90E8\u4FEE\u6539\uFF08\u4F8B\u5982 Agent \u6216\u7EC8\u7AEF\uFF09\uFF0C\u5F53\u524D\u6807\u7B7E\u6709\u672A\u4FDD\u5B58\u6539\u52A8\u6216\u8D85\u51FA\u81EA\u52A8\u540C\u6B65\u4F53\u79EF\u4E0A\u9650\u3002","editor.externalDeletedBanner":"\u8BE5\u6587\u4EF6\u5DF2\u5728\u78C1\u76D8\u4E0A\u88AB\u5220\u9664\u6216\u79FB\u52A8\u3002","editor.keepDraft":"\u4FDD\u7559\u5F53\u524D\u8349\u7A3F","editor.saveToRestore":"\u4FDD\u5B58\u4EE5\u6062\u590D\u6587\u4EF6","editor.closeTab":"\u5173\u95ED\u6807\u7B7E","editor.overwriteAnyway":"\u5F3A\u5236\u8986\u76D6","editor.dismiss":"\u5FFD\u7565","editor.unsavedPrompt":"\u5173\u95ED\u524D\u662F\u5426\u4FDD\u5B58\u5BF9 {name} \u7684\u66F4\u6539\uFF1F","editor.unsavedHint":"\u672A\u4FDD\u5B58 \xB7 Cmd/Ctrl+S","editor.synced":"\u5DF2\u540C\u6B65","quickOpen.trigger":"\u5FEB\u901F\u6253\u5F00\u2026","quickOpen.title":"\u5FEB\u901F\u6253\u5F00\u6587\u4EF6","quickOpen.placeholder":"\u8F93\u5165\u6587\u4EF6\u540D\u6A21\u7CCA\u641C\u7D22\uFF08\u652F\u6301 @\u7B26\u53F7\u3001:\u884C\u53F7 \u76F4\u8FBE\uFF09\u2026","quickOpen.symbolsShown":"\u5171 {count} \u4E2A\u7B26\u53F7","quickOpen.symbolsNoFile":"\u8BF7\u5148\u6253\u5F00\u4E00\u4E2A\u6587\u4EF6\u4EE5\u641C\u7D22\u7B26\u53F7\u3002","quickOpen.symbolsEmpty":"\u5F53\u524D\u6587\u4EF6\u4E2D\u672A\u627E\u5230\u5339\u914D\u7684\u7B26\u53F7\u3002","quickOpen.goToLinePrompt":"\u8F93\u5165\u884C\u53F7\u8DF3\u8F6C\u5230 {path}\uFF08\u4F8B\u5982 :42\uFF09","quickOpen.clearQuery":"\u6E05\u7A7A\u8F93\u5165","quickOpen.listFilesFailed":"\u83B7\u53D6\u5DE5\u4F5C\u533A\u6587\u4EF6\u5217\u8868\u5931\u8D25","quickOpen.indexing":"\u6B63\u5728\u7D22\u5F15\u5DE5\u4F5C\u533A\u6587\u4EF6\u2026","quickOpen.noMatches":"\u672A\u627E\u5230\u5339\u914D\u7684\u6587\u4EF6\u3002","quickOpen.jumpActive":"\u6309 Enter \u8DF3\u8F6C\u5230 {path} \u7B2C {line} \u884C","quickOpen.jumpLine":"\u8DF3\u8F6C\u5230\u7B2C {line} \u884C","quickOpen.shown":"\u5DF2\u663E\u793A {count} \u9879","quickOpen.capped":" \xB7 \u7D22\u5F15\u4E0A\u9650 5000 \u4E2A\u6587\u4EF6","quickOpen.unsaved":"\u672A\u4FDD\u5B58","quickOpen.open":"\u5DF2\u6253\u5F00","quickOpen.hintNav":"\u9009\u62E9","quickOpen.hintOpen":"\u6253\u5F00","quickOpen.hintClose":"\u5173\u95ED","search.placeholder":"\u5728\u5DE5\u4F5C\u533A\u4E2D\u641C\u7D22...","search.replacePlaceholder":"\u66FF\u6362\u4E3A...","search.includePlaceholder":"\u5305\u542B\u6587\u4EF6\uFF08\u5982 src/**/*.ts\uFF09","search.excludePlaceholder":"\u6392\u9664\u6587\u4EF6\uFF08\u5982 **/*.test.ts\uFF09","search.searchBtn":"\u641C\u7D22","search.searching":"\u641C\u7D22\u4E2D...","search.replaceAll":"\u5168\u90E8\u66FF\u6362","search.toggleReplace":"\u5C55\u5F00/\u6536\u8D77\u66FF\u6362\u6846","search.toggleFilters":"\u5C55\u5F00/\u6536\u8D77\u8DEF\u5F84\u8FC7\u6EE4","search.caseSensitive":"\u533A\u5206\u5927\u5C0F\u5199","search.wholeWord":"\u5168\u5B57\u5339\u914D","search.regex":"\u4F7F\u7528\u6B63\u5219\u8868\u8FBE\u5F0F","search.emptyPrompt":"\u8F93\u5165\u5173\u952E\u8BCD\u5728\u5DE5\u4F5C\u533A\u6E90\u7801\u4E2D\u641C\u7D22\u3002","search.noResults":"\u672A\u627E\u5230\u5339\u914D\u7ED3\u679C\u3002","search.filesToInclude":"\u5305\u542B\u7684\u6587\u4EF6","search.filesToExclude":"\u6392\u9664\u7684\u6587\u4EF6","search.engineSwitchAria":"\u641C\u7D22\u5F15\u64CE\u5207\u6362","search.engineText":"\u6587\u672C","search.engineAst":"AST \u7ED3\u6784","search.engineAstShort":"AST","search.astLangGroupBundle":"\u7EC4\u5408\u8BED\u8A00","search.astLangGroupSingle":"\u5355\u8BED\u8A00","search.astTemplatesMenuTitle":"\u5FEB\u6377 AST \u6A21\u677F","search.astEmptyTemplatesTitle":"\u4ECE\u5E38\u7528 AST \u7ED3\u6784\u6A21\u677F\u5F00\u59CB","search.astEmptyTemplatesSub":"\u652F\u6301 $VAR\uFF08\u5355\u8282\u70B9\uFF09\u4E0E $$$ARGS\uFF08\u591A\u53C2\u6570\uFF09\uFF0C\u81EA\u52A8\u5FFD\u7565\u7A7A\u683C\u4E0E\u6CE8\u91CA\u5DEE\u5F02\u3002","search.clearQuery":"\u6E05\u7A7A\u8F93\u5165","search.rerunSearch":"\u91CD\u65B0\u641C\u7D22 (Enter)","search.astPlaceholder":"\u8F93\u5165 AST \u6A21\u5F0F\uFF0C\u4F8B\u5982 console.debug($$$ARGS)","search.astReplacePlaceholder":"AST \u66FF\u6362\u6A21\u677F\uFF08\u652F\u6301 $VAR / $$$\uFF09...","search.astDeleteNode":"\u5220\u9664\u8282\u70B9","search.astDeleteNodeTitle":"\u5C06\u547D\u4E2D\u7684 AST \u8282\u70B9\u66FF\u6362\u4E3A\u7A7A\uFF08\u5220\u9664\u8282\u70B9\uFF09","search.astDeletePreview":"\u5220\u9664\u8282\u70B9","search.astLanguageLabel":"AST \u76EE\u6807\u8BED\u8A00","search.astAutoBadge":"\u81EA\u52A8","search.astPresetsLabel":"\u5FEB\u6377\u6A21\u677F:","search.astRegexHint":"\u68C0\u6D4B\u5230\u6B63\u5219\u7B26\u53F7\u3002AST \u6A21\u5F0F\u8BF7\u7528 $VAR / $$$ \u5339\u914D\u4EE3\u7801\u8282\u70B9\u3002","search.astSwitchToRegex":"\u5207\u56DE\u6587\u672C\u6B63\u5219","search.astBroadPattern":"AST \u641C\u7D22\u6A21\u5F0F\u8FC7\u4E8E\u5BBD\u6CDB\uFF0C\u8BF7\u5305\u542B\u5177\u4F53\u4EE3\u7801\u7ED3\u6784\uFF0C\u907F\u514D\u4EC5\u8F93\u5165\u5355\u4E2A\u901A\u914D\u7B26\u3002","search.astBinaryUnavailable":"\u5F53\u524D\u8FD0\u884C\u73AF\u5883\u672A\u68C0\u6D4B\u5230 ast-grep \u4E8C\u8FDB\u5236\uFF0C\u6587\u672C\u641C\u7D22\u4E0D\u53D7\u5F71\u54CD\u3002","search.astSaveAsRule":"\u5B58\u4E3A\u89C4\u5219","search.astSaveAsRuleTitle":"\u4F7F\u7528\u5F53\u524D AST \u6A21\u5F0F\u9884\u586B\u5E76\u6253\u5F00 AST \u89C4\u5219\u751F\u6210\u5668","search.astReplaceConflict":"\u76EE\u6807\u6587\u4EF6\u5728\u78C1\u76D8\u4E0A\u5DF2\u53D1\u751F\u53D8\u5316\uFF0C\u8BF7\u91CD\u65B0\u641C\u7D22\u540E\u518D\u6267\u884C\u66FF\u6362\u3002","search.tip":"\u63D0\u793A\uFF1A\u70B9\u51FB\u4EFB\u610F\u7ED3\u679C\uFF0C\u6216\u6309 \u2191/\u2193 + Enter \u76F4\u63A5\u8DF3\u8F6C\u5230\u5339\u914D\u884C\u3002","search.summary":"{files} \u4E2A\u6587\u4EF6\u4E2D\u5171 {matches} \u5904\u5339\u914D \xB7 \u5DF2\u626B\u63CF {scanned} \u4E2A\u6587\u4EF6","search.summaryCapped":"\uFF08\u5DF2\u8FBE\u4E0A\u9650\uFF09","search.summaryStale":" \xB7 \u6761\u4EF6\u5DF2\u53D8\u66F4\uFF0C\u8BF7\u91CD\u65B0\u641C\u7D22\u540E\u518D\u66FF\u6362","search.unsaved":"\u672A\u4FDD\u5B58","search.unsavedFileTitle":"\u7F16\u8F91\u5668\u4E2D\u5B58\u5728\u672A\u4FDD\u5B58\u66F4\u6539\uFF0C\u8BF7\u5148\u4FDD\u5B58\u540E\u518D\u66FF\u6362","search.saveBeforeReplaceTitle":"\u8BF7\u5148\u4FDD\u5B58\u7F16\u8F91\u5668\u4E2D\u7684\u672A\u4FDD\u5B58\u66F4\u6539\u518D\u66FF\u6362","search.replaceAllTitle":"\u66FF\u6362\u5F53\u524D\u7ED3\u679C\u4E2D\u7684\u6240\u6709\u5339\u914D\u9879","search.replaceStaleTitle":"\u641C\u7D22\u6761\u4EF6\u5DF2\u53D8\u66F4\uFF0C\u8BF7\u91CD\u65B0\u641C\u7D22\u540E\u518D\u66FF\u6362","search.replaceInFileTitle":"\u66FF\u6362 {name} \u4E2D\u7684\u5168\u90E8\u5339\u914D","search.replaceInFileAria":"\u66FF\u6362 {path} \u4E2D\u7684\u5168\u90E8\u5339\u914D","search.replaceMatchTitle":"\u66FF\u6362\u7B2C {line} \u884C\u5339\u914D\u9879","search.replaceMatchAria":"\u66FF\u6362 {path}:{line} \u7684\u5339\u914D\u9879","search.confirmReplaceAria":"\u786E\u8BA4\u5168\u90E8\u66FF\u6362","search.confirmReplaceTitle":"\u786E\u8BA4\u66FF\u6362 {files} \u4E2A\u6587\u4EF6\u4E2D\u7684 {matches} \u5904\u5339\u914D\uFF1F","search.confirmReplaceAllDirty":"\u6240\u6709\u5339\u914D\u6587\u4EF6\u5747\u6709\u672A\u4FDD\u5B58\u66F4\u6539","search.confirmReplaceCapped":"\u641C\u7D22\u7ED3\u679C\u5DF2\u8FBE\u4E0A\u9650\uFF08{reason}\uFF09\uFF0C\u5168\u90E8\u66FF\u6362\u4EC5\u4FEE\u6539\u5F53\u524D\u5217\u51FA\u7684 {files} \u4E2A\u5339\u914D\u6587\u4EF6\u3002","search.cappedReasonFiles":"\u6587\u4EF6\u6570\u4E0A\u9650","search.cappedReasonTimeout":"\u641C\u7D22\u8D85\u65F6\u4E0A\u9650","search.cappedReasonMatches":"\u5339\u914D\u6570\u4E0A\u9650","search.confirmReplaceSkipping":"\u5C06\u8DF3\u8FC7 {count} \u4E2A\u672A\u4FDD\u5B58\u6807\u7B7E\u9875\uFF08\u4FDD\u5B58\u540E\u65B9\u53EF\u5305\u542B\uFF09\uFF1A","search.confirmReplaceMore":"\u2026\u2026\u4EE5\u53CA\u53E6\u5916 {count} \u9879","search.confirmReplaceBtn":"\u786E\u8BA4\u66FF\u6362","search.replacing":"\u66FF\u6362\u4E2D...","search.skippedAllDirty":"\u5DF2\u8DF3\u8FC7\u66FF\u6362\uFF1A\u6240\u6709\u76EE\u6807\u6587\u4EF6\u5728\u7F16\u8F91\u5668\u4E2D\u5747\u6709\u672A\u4FDD\u5B58\u66F4\u6539\u3002","search.skippedSingleDirty":"\u5DF2\u8DF3\u8FC7 {name}\uFF1A\u8BF7\u5148\u4FDD\u5B58\u7F16\u8F91\u5668\u4E2D\u7684\u672A\u4FDD\u5B58\u66F4\u6539\u540E\u518D\u66FF\u6362\u3002","search.replacedDone":"\u5DF2\u5728 {files} \u4E2A\u6587\u4EF6\u4E2D\u66FF\u6362 {count} \u5904\u5339\u914D\u3002","search.replacedWithSkips":"\u5DF2\u5728 {files} \u4E2A\u6587\u4EF6\u4E2D\u66FF\u6362 {count} \u5904\u5339\u914D\uFF1B{notes}\u3002","search.skipDirtyNote":"\u8DF3\u8FC7 {count} \u4E2A\u672A\u4FDD\u5B58\u6587\u4EF6","search.skipOtherNote":"\u8DF3\u8FC7 {count} \u4E2A\u975E\u6587\u672C/\u4E0D\u53EF\u8BFB\u6587\u4EF6","explorer.menuAria":"\u6587\u4EF6\u6811\u64CD\u4F5C","explorer.menuNewFile":"\u65B0\u5EFA\u6587\u4EF6...","explorer.menuNewFolder":"\u65B0\u5EFA\u6587\u4EF6\u5939...","explorer.menuOpen":"\u6253\u5F00","explorer.menuPinFile":"\u7F6E\u9876\u6587\u4EF6","explorer.menuUnpinFile":"\u53D6\u6D88\u7F6E\u9876","explorer.menuRename":"\u91CD\u547D\u540D","explorer.menuCopyRelativePath":"\u590D\u5236\u76F8\u5BF9\u8DEF\u5F84","explorer.toastRenamed":"\u5DF2\u91CD\u547D\u540D\u4E3A {name}","explorer.toastDeleted":"\u5DF2\u5220\u9664 {name}","explorer.menuCopiedRelativePath":"\u5DF2\u590D\u5236\u76F8\u5BF9\u8DEF\u5F84","explorer.menuDelete":"\u5220\u9664","explorer.menuFindInFolder":"\u5728\u6587\u4EF6\u5939\u4E2D\u67E5\u627E...","explorer.menuFindInWorkspace":"\u5728\u5DE5\u4F5C\u533A\u4E2D\u67E5\u627E...","explorer.menuOpenInTerminal":"\u5728\u96C6\u6210\u7EC8\u7AEF\u4E2D\u6253\u5F00","explorer.menuRevealInFileManager":"\u5728\u6587\u4EF6\u7BA1\u7406\u5668\u4E2D\u663E\u793A","explorer.menuOpenChanges":"\u67E5\u770B\u66F4\u6539","explorer.menuAddToChat":"\u6DFB\u52A0\u5230\u5BF9\u8BDD","explorer.menuCut":"\u526A\u5207","explorer.menuCopy":"\u590D\u5236","explorer.menuPaste":"\u7C98\u8D34","explorer.menuDuplicate":"\u521B\u5EFA\u526F\u672C","explorer.menuCopyName":"\u590D\u5236\u540D\u79F0","explorer.menuCopiedName":"\u5DF2\u590D\u5236\u540D\u79F0","explorer.menuExpandSubfolders":"\u5C55\u5F00\u6240\u6709\u5B50\u6587\u4EF6\u5939","explorer.menuCollapseSubfolders":"\u6298\u53E0\u5B50\u6587\u4EF6\u5939","explorer.rowExpandSubfolders":"\u5C55\u5F00 {name} \u4E0B\u6240\u6709\u5B50\u6587\u4EF6\u5939","explorer.rowCollapseSubfolders":"\u6298\u53E0 {name} \u4E0B\u6240\u6709\u5B50\u6587\u4EF6\u5939","explorer.menuRefreshFolder":"\u5237\u65B0","explorer.toastCut":"\u5DF2\u526A\u5207 {name}\uFF0C\u9009\u62E9\u76EE\u6807\u4F4D\u7F6E\u540E\u7C98\u8D34","explorer.toastCopied":"\u5DF2\u590D\u5236 {name}","explorer.toastPasted":"\u5DF2\u7C98\u8D34 {name}","explorer.toastMoved":"\u5DF2\u79FB\u52A8\u5230 {path}","explorer.toastDuplicated":"\u5DF2\u521B\u5EFA\u526F\u672C {name}","explorer.toastAddedToChat":"\u5DF2\u5C06 {name} \u6DFB\u52A0\u5230\u5BF9\u8BDD","explorer.toastTerminalUnavailable":"\u5F53\u524D\u4F1A\u8BDD\u6682\u4E0D\u53EF\u7528\u96C6\u6210\u7EC8\u7AEF\u3002","explorer.toastRevealFailed":"\u65E0\u6CD5\u6253\u5F00\u6587\u4EF6\u7BA1\u7406\u5668\u3002","explorer.selectedCount":"\u5DF2\u9009 {count} \u9879","explorer.clearSelection":"\u53D6\u6D88\u9009\u62E9","explorer.menuAddSelectedToChat":"\u5C06\u5DF2\u9009 {count} \u9879\u6DFB\u52A0\u5230\u5BF9\u8BDD","explorer.menuDeleteSelected":"\u5220\u9664\u5DF2\u9009 {count} \u9879","explorer.menuCompareSelected":"\u5BF9\u6BD4\u9009\u4E2D\u7684\u4E24\u4E2A\u6587\u4EF6","explorer.menuSelectForCompare":"\u9009\u62E9\u4EE5\u8FDB\u884C\u6BD4\u8F83","explorer.menuCompareWithSelected":"\u4E0E {name} \u5BF9\u6BD4","explorer.menuRunTestInTerminal":"\u5728\u7EC8\u7AEF\u8FD0\u884C\u6B64\u6D4B\u8BD5","explorer.menuAskAiReviewChanges":"\u8BA9 AI Review \u66F4\u6539","explorer.menuAskAiExplainFolder":"\u8BA9 AI \u6982\u89C8\u6B64\u76EE\u5F55","explorer.dialogDeleteBatchTitle":"\u786E\u8BA4\u5220\u9664\u5DF2\u9009\u7684 {count} \u4E2A\u9879\u76EE\uFF1F","explorer.dialogDeleteBatchDesc":"\u5C06\u4ECE\u5DE5\u4F5C\u533A\u6C38\u4E45\u5220\u9664\u4EE5\u4E0B {count} \u4E2A\u9879\u76EE\u53CA\u5176\u5168\u90E8\u5B50\u6587\u4EF6\uFF1A","explorer.toastBatchDeleted":"\u5DF2\u5220\u9664 {count} \u4E2A\u9879\u76EE","explorer.toastBatchMoved":"\u5DF2\u79FB\u52A8 {count} \u4E2A\u9879\u76EE\u5230 {dest}","explorer.toastBatchAddedToChat":"\u5DF2\u5C06 {count} \u4E2A\u9879\u76EE\u6DFB\u52A0\u5230\u5BF9\u8BDD","explorer.toastUploadedFiles":"\u5DF2\u62D6\u5165 {count} \u4E2A\u6587\u4EF6\u5230 {dest}","explorer.toastUploadSkipped":"\u5DF2\u8DF3\u8FC7 {count} \u4E2A\u4E8C\u8FDB\u5236\u6216\u8D85\u5927\u6587\u4EF6","explorer.toastSelectedForCompare":"\u5DF2\u9009\u62E9 {name} \u7528\u4E8E\u5BF9\u6BD4","explorer.toastTestStarted":"\u5DF2\u5728\u7EC8\u7AEF\u8FD0\u884C {name} \u6D4B\u8BD5","explorer.toastAiPromptInserted":"\u5DF2\u63D2\u5165\u5230\u53F3\u4FA7\u5BF9\u8BDD\u8F93\u5165\u6846","explorer.compareTitle":"\u6587\u4EF6\u5BF9\u6BD4","explorer.compareSwap":"\u4EA4\u6362\u5DE6\u53F3","explorer.compareIdentical":"\u4E24\u4E2A\u6587\u4EF6\u5185\u5BB9\u5B8C\u5168\u4E00\u81F4\u3002","explorer.compareLoading":"\u6B63\u5728\u52A0\u8F7D\u5BF9\u6BD4\u6587\u4EF6...","explorer.compareUnified":"\u5355\u680F"};var ZH_PANELS_MESSAGES={"explorer.compareSplit":"\u5206\u680F","explorer.compareClose":"\u5173\u95ED","tabs.menuAria":"\u6807\u7B7E\u9875\u64CD\u4F5C","tabs.close":"\u5173\u95ED","tabs.closeOthers":"\u5173\u95ED\u5176\u4ED6","tabs.closeToRight":"\u5173\u95ED\u53F3\u4FA7","tabs.closeSaved":"\u5173\u95ED\u5DF2\u4FDD\u5B58","tabs.pin":"\u7F6E\u9876\u6587\u4EF6","tabs.unpin":"\u53D6\u6D88\u7F6E\u9876","tabs.revealInExplorer":"\u5728\u6587\u4EF6\u6811\u4E2D\u5B9A\u4F4D","tabs.revealInFileManager":"\u5728\u6587\u4EF6\u7BA1\u7406\u5668\u4E2D\u663E\u793A","tabs.copyRelativePath":"\u590D\u5236\u76F8\u5BF9\u8DEF\u5F84","tabs.copyName":"\u590D\u5236\u540D\u79F0","tabs.splitActions":"\u5206\u5C4F\u64CD\u4F5C","tabs.splitRight":"\u5411\u53F3\u5206\u5C4F","tabs.splitDown":"\u5411\u4E0B\u5206\u5C4F","tabs.closeGroup":"\u5173\u95ED\u5206\u5C4F\u7EC4","tabs.dropToMoveTab":"\u62D6\u653E\u5230\u6B64\u5206\u5C4F","editor.splitEmptyPane":"\u5728\u6B64\u5206\u5C4F\u4E2D\u6253\u5F00\u6587\u4EF6\u4EE5\u7F16\u8F91\u3002","explorer.dialogDeleteFolderTitle":"\u786E\u8BA4\u5220\u9664\u6587\u4EF6\u5939\u53CA\u5176\u5168\u90E8\u5185\u5BB9\uFF1F","explorer.dialogDeleteFileTitle":"\u786E\u8BA4\u5220\u9664\u6587\u4EF6\uFF1F","explorer.dialogRenameDirtyTitle":"\u5B58\u5728\u672A\u4FDD\u5B58\u8349\u7A3F\uFF0C\u662F\u5426\u7EE7\u7EED\u91CD\u547D\u540D\uFF1F","explorer.dialogDeleteFolderDesc":"\u5C06\u4ECE\u5DE5\u4F5C\u533A\u6C38\u4E45\u5220\u9664 {path} \u53CA\u5176\u5305\u542B\u7684\u6240\u6709\u5B50\u6587\u4EF6\u3002","explorer.dialogDeleteFileDesc":"\u5C06\u4ECE\u5DE5\u4F5C\u533A\u6C38\u4E45\u5220\u9664 {path}\u3002","explorer.dialogDeleteDirtyWarn":"\u4EE5\u4E0B {count} \u4E2A\u5DF2\u6253\u5F00\u6807\u7B7E\u9875\u6709\u672A\u4FDD\u5B58\u66F4\u6539\uFF0C\u5C06\u88AB\u4E22\u5F03\uFF1A","explorer.dialogRenameDirtyDesc":"\u5C06 {from} \u91CD\u547D\u540D\u4E3A {to} \u4F1A\u5F71\u54CD {count} \u4E2A\u672A\u4FDD\u5B58\u6807\u7B7E\u9875\uFF0C\u8349\u7A3F\u5C06\u81EA\u52A8\u8FC1\u79FB\u81F3\u65B0\u8DEF\u5F84\u3002","explorer.dialogMoreItems":"\u2026\u2026\u4EE5\u53CA\u53E6\u5916 {count} \u9879","explorer.dialogDeleteConfirm":"\u6C38\u4E45\u5220\u9664","explorer.dialogDeleting":"\u5220\u9664\u4E2D...","explorer.dialogRenameConfirm":"\u91CD\u547D\u540D\u5E76\u4FDD\u7559\u8349\u7A3F","explorer.dialogRenaming":"\u91CD\u547D\u540D\u4E2D...","problems.ariaLabel":"\u8BCA\u65AD\u4E0E\u5F15\u7528\u9762\u677F","problems.viewTabsAria":"\u5E95\u90E8\u9762\u677F\u89C6\u56FE","problems.filterAria":"\u6309\u4E25\u91CD\u7A0B\u5EA6\u7B5B\u9009\u95EE\u9898","problems.tabProblems":"\u95EE\u9898 ({count})","problems.tabReferences":"\u5F15\u7528 ({count})","problems.filterAll":"\u5168\u90E8 ({count})","problems.filterErrors":"\u9519\u8BEF ({count})","problems.filterWarnings":"\u8B66\u544A ({count})","problems.noProblems":"\u5F53\u524D\u5DE5\u4F5C\u533A\u672A\u68C0\u6D4B\u5230\u95EE\u9898\u3002","problems.noProblemsInFilter":"\u5F53\u524D\u7B5B\u9009\u6761\u4EF6\u4E0B\u672A\u68C0\u6D4B\u5230\u95EE\u9898\u3002","problems.searchingReferences":"\u6B63\u5728\u641C\u7D22\u8BED\u4E49\u5F15\u7528...","problems.noReferences":"\u672A\u627E\u5230\u8BE5\u7B26\u53F7\u7684\u5F15\u7528\u3002","problems.referencesHint":"\u5C06\u5149\u6807\u653E\u5728\u7B26\u53F7\u4E0A\u5E76\u70B9\u51FB\u300C\u5F15\u7528\u300D(Shift+F12) \u67E5\u770B\u6240\u6709\u5F15\u7528\u4F4D\u7F6E\u3002","problems.closePanel":"\u5173\u95ED\u9762\u677F","problems.closePanelTitle":"\u5173\u95ED\u9762\u677F (Esc)","problems.scanWorkspaceBtn":"\u5168\u4ED3\u626B\u63CF (Oxlint)","problems.rescanWorkspaceBtn":"\u91CD\u65B0\u626B\u63CF","problems.scanningWorkspace":"\u626B\u63CF\u4E2D...","problems.clearWorkspaceScanBtn":"\u6E05\u7A7A\u5168\u4ED3\u7ED3\u679C","problems.scopeOpenFilesOnly":"\u4EC5\u5DF2\u6253\u5F00\u6587\u4EF6","problems.scanSummary":"\u5168\u4ED3\u626B\u63CF \xB7 {duration} \xB7 {files} \u6587\u4EF6","problems.scanFailed":"\u5168\u4ED3\u626B\u63CF\u5931\u8D25\uFF1A{message}","problems.clearFailed":"\u6E05\u7A7A\u5168\u4ED3\u7ED3\u679C\u5931\u8D25\uFF1A{message}","problems.sourceAria":"\u6309\u8BCA\u65AD\u6765\u6E90\u7B5B\u9009\u95EE\u9898","problems.sourceAll":"\u5168\u90E8\u6765\u6E90","problems.sourceOxlint":"Oxlint","problems.sourceTypeScript":"TS","problems.sourceAstGrep":"AST","problems.searchPlaceholder":"\u6309\u89C4\u5219\u540D\u6216\u6587\u4EF6\u8DEF\u5F84\u7B5B\u9009...","problems.searchAria":"\u6309\u89C4\u5219\u540D\u6216\u6587\u4EF6\u8DEF\u5F84\u7B5B\u9009\u95EE\u9898","problems.groupByAria":"\u5207\u6362\u95EE\u9898\u5206\u7EC4\u65B9\u5F0F","problems.groupByFile":"\u6309\u6587\u4EF6","problems.groupByRule":"\u6309\u89C4\u5219","problems.sendToAiBtn":"\u53D1\u7ED9 AI","problems.sendToAiTitle":"\u76F4\u63A5\u53D1\u9001\u6B64\u9519\u8BEF\u7ED9 AI \u4FEE\u590D","problems.batchAiFixBtn":"AI \u6279\u91CF\u4FEE\u590D ({count})","problems.batchAiFixTitle":"\u5C06\u8BE5\u7EC4\u540C\u7C7B\u95EE\u9898\u6253\u5305\u53D1\u7ED9 AI \u6279\u91CF\u4FEE\u590D","problems.sentToAiToast":"\u5DF2\u76F4\u63A5\u53D1\u9001\u7ED9 AI \u4FEE\u590D","problems.sendToAiFailed":"\u53D1\u9001\u7ED9 AI \u5931\u8D25\uFF0C\u8BF7\u786E\u8BA4\u5DF2\u6253\u5F00\u4F1A\u8BDD","status.openGitDiff":"\u6253\u5F00 Git Diff","status.noGitRepo":"\u975E Git \u4ED3\u5E93","status.noGitRepoTitle":"\u5F53\u524D\u9879\u76EE\u76EE\u5F55\u672A\u521D\u59CB\u5316 Git \u4ED3\u5E93","status.offline":"IDE \u79BB\u7EBF","status.changed":"{count} \u4E2A\u53D8\u66F4","status.lspDiagnosticsTitle":"LSP \u8BCA\u65AD\uFF1A{errors} \u4E2A\u9519\u8BEF\uFF0C{warnings} \u4E2A\u8B66\u544A","status.search":"\u641C\u7D22","status.searchTitle":"\u5728\u5DE5\u4F5C\u533A\u6587\u4EF6\u4E2D\u5168\u5C40\u641C\u7D22","status.tools":"{count} \u6B21\u5DE5\u5177\u8C03\u7528","status.toolsTitle":"\u5F53\u524D\u5DE5\u4F5C\u533A\u4F1A\u8BDD\u4E2D\u89C2\u6D4B\u5230\u7684 AI \u5DE5\u5177\u8C03\u7528\u6B21\u6570","status.noGit":"\u975E Git \u4ED3\u5E93","extensions.title":"\u6269\u5C55","extensions.enabledCount":"{enabled}/{total}","extensions.refresh":"\u5237\u65B0\u6269\u5C55\u5217\u8868","extensions.scopeLabel":"\u914D\u7F6E\u4F5C\u7528\u57DF","extensions.scopeGlobal":"\u5168\u5C40","extensions.scopeProject":"\u5F53\u524D\u9879\u76EE","extensions.searchPlaceholder":"\u641C\u7D22\u7F16\u8F91\u5668\u6269\u5C55...","extensions.searchAria":"\u641C\u7D22\u7F16\u8F91\u5668\u6269\u5C55","extensions.clearFilter":"\u6E05\u7A7A\u7B5B\u9009","extensions.filterAria":"\u6309\u5206\u7C7B\u7B5B\u9009\u6269\u5C55","extensions.filterAll":"\u5168\u90E8","extensions.filterRecommended":"\u63A8\u8350","extensions.filterLsp":"\u8BED\u8A00\u670D\u52A1","extensions.filterSnippets":"\u4EE3\u7801\u7247\u6BB5","extensions.filterEditor":"\u7F16\u8F91\u589E\u5F3A","extensions.filterVim":"Vim","extensions.kindVim":"Vim","extensions.vimInactiveNotice":"\u5F53\u524D\u5904\u4E8E\u6807\u51C6\u6A21\u5F0F\uFF0C\u6269\u5C55\u5C06\u5728\u5F00\u542F Vim \u6A21\u5F0F\u540E\u751F\u6548\u3002","extensions.vimEnableAction":"\u5F00\u542F Vim","editor.vimModeToggleTitle":"\u70B9\u51FB\u5207\u6362 Vim / Nvim \u952E\u4F4D\u6A21\u5F0F","editor.vimModeOn":"Vim","editor.vimModeOff":"Vim","editorExtensions.items.vimRelativeNumbers.name":"\u6DF7\u5408\u76F8\u5BF9\u884C\u53F7","editorExtensions.items.vimRelativeNumbers.description":"\u5F53\u524D\u884C\u663E\u793A\u7EDD\u5BF9\u884C\u53F7\uFF0C\u4E0A\u4E0B\u884C\u663E\u793A\u76F8\u5BF9\u8DDD\u79BB\uFF0C\u65B9\u4FBF 5j / 8k \u5FEB\u901F\u8DF3\u8F6C\u3002","editorExtensions.items.vimFolding.name":"\u4EE3\u7801\u6298\u53E0\uFF08za / zc / zo / zM / zR\uFF09","editorExtensions.items.vimFolding.description":"\u6865\u63A5 Monaco \u6298\u53E0\u547D\u4EE4\uFF0C\u652F\u6301\u5355\u5757\u3001\u9012\u5F52\uFF08zC / zO\uFF09\u4E0E\u5168\u6587\u4EF6\u6298\u53E0\u3002","editorExtensions.items.vimComment.name":"\u4EE3\u7801\u6CE8\u91CA\u64CD\u4F5C\u7B26\uFF08gcc / gc\uFF09","editorExtensions.items.vimComment.description":"Normal \u6A21\u5F0F\u6309 gcc \u6CE8\u91CA\u5F53\u524D\u884C\uFF0CVisual \u6A21\u5F0F\u6309 gc \u6CE8\u91CA\u9009\u533A\u3002","editorExtensions.items.vimClipboard.name":'\u7CFB\u7EDF\u526A\u8D34\u677F\u5BC4\u5B58\u5668\uFF08"+ / "*\uFF09',"editorExtensions.items.vimClipboard.description":'\u901A\u8FC7 "+ \u548C "* \u5BC4\u5B58\u5668\u4E0E\u7CFB\u7EDF\u526A\u8D34\u677F\u540C\u6B65\u590D\u5236\u4E0E\u7C98\u8D34\u5185\u5BB9\u3002',"editorExtensions.settings.vimClipboardUnnamedplus.label":"\u9ED8\u8BA4\u76F4\u901A\u7CFB\u7EDF\u526A\u8D34\u677F\uFF08unnamedplus\uFF09","editorExtensions.settings.vimClipboardUnnamedplus.description":"\u5F00\u542F\u540E\uFF0C\u5E38\u89C4\u590D\u5236\u548C\u7C98\u8D34\u4E5F\u76F4\u63A5\u4F7F\u7528\u7CFB\u7EDF\u526A\u8D34\u677F\u3002","editorExtensions.items.vimTabNavigation.name":"\u6807\u7B7E\u9875\u5207\u6362\uFF08gt / gT\uFF09","editorExtensions.items.vimTabNavigation.description":"\u5728\u4EE3\u7801\u5DE5\u4F5C\u53F0\u591A\u4E2A\u6253\u5F00\u7684\u6807\u7B7E\u9875\u4E4B\u95F4\u5411\u524D/\u5411\u540E\u5FAA\u73AF\u5207\u6362\u3002","editorExtensions.items.vimEscapeClearSearch.name":"Esc \u6E05\u9664\u641C\u7D22\u9AD8\u4EAE","editorExtensions.items.vimEscapeClearSearch.description":"Normal \u6A21\u5F0F\u4E0B\u6309 Esc \u81EA\u52A8\u6E05\u9664\u5F53\u524D\u641C\u7D22\u9AD8\u4EAE\uFF08:nohlsearch\uFF09\u3002","editorExtensions.items.vimInsertEscape.name":"\u63D2\u5165\u6A21\u5F0F\u53CC\u952E\u9000\u51FA","editorExtensions.items.vimInsertEscape.description":"\u5728 Insert \u6A21\u5F0F\u4E0B\u5FEB\u901F\u8FDE\u6309\u53CC\u952E\u9000\u51FA\u56DE Normal \u6A21\u5F0F\u3002","editorExtensions.settings.vimInsertEscapeSequence.label":"\u53CC\u952E\u7EC4\u5408","editorExtensions.settings.vimInsertEscapeSequence.description":"\u9009\u62E9 jk \u6216 jj \u4F5C\u4E3A\u9000\u51FA\u63D2\u5165\u6A21\u5F0F\u7684\u5FEB\u6377\u952E\u3002","editorExtensions.items.vimCenterOnSearch.name":"\u641C\u7D22\u8DF3\u8F6C\u81EA\u52A8\u5C45\u4E2D\uFF08n / N\uFF09","editorExtensions.items.vimCenterOnSearch.description":"\u4F7F\u7528 n / N \u8DF3\u8F6C\u5339\u914D\u9879\u540E\u81EA\u52A8\u5C06\u5149\u6807\u6240\u5728\u884C\u5C45\u4E2D\u663E\u793A\u3002","editorExtensions.items.vimMoveAndIndent.name":"Visual \u79FB\u52A8\u884C\u4E0E\u7F29\u8FDB\uFF08J / K / < / >\uFF09","editorExtensions.items.vimMoveAndIndent.description":"Visual \u6A21\u5F0F\u4E0B\u7528 J / K \u4E0A\u4E0B\u79FB\u52A8\u9009\u4E2D\u884C\uFF0C\u7528 > / < \u8C03\u6574\u7F29\u8FDB\u3002","editorExtensions.items.vimDiagnosticNav.name":"\u8BCA\u65AD\u8DF3\u8F6C\uFF08[d / ]d\uFF09","editorExtensions.items.vimDiagnosticNav.description":"Normal \u6A21\u5F0F\u4E0B\u7528 [d / ]d \u8DF3\u8F6C\u5230\u4E0A\u4E00\u6761\u6216\u4E0B\u4E00\u6761\u8BCA\u65AD\u95EE\u9898\u3002","editorExtensions.items.vimCheatsheet.name":"Vim \u5FEB\u6377\u952E\u5E2E\u52A9\u9762\u677F\uFF08g? / <Space>?\uFF09","editorExtensions.items.vimCheatsheet.description":"\u6309\u5206\u7C7B\u5B9E\u65F6\u5C55\u793A\u5F53\u524D\u5DF2\u542F\u7528 Vim \u6269\u5C55\u7684\u6240\u6709\u5FEB\u6377\u952E\u8BF4\u660E\uFF0C\u652F\u6301\u641C\u7D22\u67E5\u8BE2\u3002","editor.vimCheatsheetTriggerTitle":"\u67E5\u770B\u5DF2\u542F\u7528 Vim \u5FEB\u6377\u952E\u5E2E\u52A9\uFF08g? / <Space>?\uFF09","vimCheatsheet.title":"Vim \u5FEB\u6377\u952E\u5E2E\u52A9","vimCheatsheet.activeCount":"\u5DF2\u542F\u7528 {enabled}/{total} \u9879 Vim \u6269\u5C55","vimCheatsheet.manageExtensions":"\u7BA1\u7406 Vim \u6269\u5C55","vimCheatsheet.close":"\u5173\u95ED","vimCheatsheet.searchPlaceholder":"\u641C\u7D22\u6309\u952E\u6216\u529F\u80FD\uFF08\u5982 za\u3001gcc\u3001\u6298\u53E0\u3001\u5F15\u7528\uFF09...","vimCheatsheet.showDisabled":"\u663E\u793A\u672A\u542F\u7528\u9879","vimCheatsheet.categoriesAria":"\u6309\u5206\u7C7B\u7B5B\u9009 Vim \u5FEB\u6377\u952E","vimCheatsheet.categoryAll":"\u5168\u90E8","vimCheatsheet.empty":"\u6CA1\u6709\u5339\u914D\u7684 Vim \u5FEB\u6377\u952E\u3002","vimCheatsheet.disabledTag":"\u672A\u542F\u7528","extensions.loading":"\u6B63\u5728\u52A0\u8F7D\u6269\u5C55...","extensions.loadError":"\u52A0\u8F7D\u7F16\u8F91\u5668\u6269\u5C55\u5931\u8D25\u3002","extensions.retry":"\u91CD\u8BD5","extensions.unavailable":"\u5F53\u524D\u5BBF\u4E3B\u672A\u542F\u7528\u7F16\u8F91\u5668\u6269\u5C55\u670D\u52A1\u3002","extensions.emptyFilter":"\u6CA1\u6709\u7B26\u5408\u5F53\u524D\u7B5B\u9009\u6761\u4EF6\u7684\u6269\u5C55\u3002","extensions.recommendedBadge":"\u63A8\u8350","extensions.projectOverrideBadge":"\u9879\u76EE\u8986\u76D6","extensions.kindLsp":"LSP","extensions.kindFeature":"\u589E\u5F3A","extensions.kindSnippets":"\u7247\u6BB5","extensions.kindFormatter":"\u683C\u5F0F\u5316","extensions.kindSchema":"\u89C4\u8303","extensions.statusActive":"\u5DF2\u542F\u7528","extensions.statusRunning":"\u8FD0\u884C\u4E2D","extensions.statusStarting":"\u542F\u52A8\u4E2D","extensions.statusIdle":"\u5C31\u7EEA","extensions.statusMissingBinary":"\u7F3A\u5C11\u53EF\u6267\u884C\u6587\u4EF6","extensions.statusError":"\u5F02\u5E38","extensions.statusDisabled":"\u5DF2\u505C\u7528","extensions.restart":"\u91CD\u542F","extensions.restarted":"\u5DF2\u91CD\u542F\u8BED\u8A00\u670D\u52A1\u5668","extensions.actionFailed":"\u66F4\u65B0\u6269\u5C55\u72B6\u6001\u5931\u8D25","extensions.overrideAria":"{name} \u7684\u9879\u76EE\u7EA7\u8986\u76D6\u8BBE\u7F6E","extensions.overrideInherit":"\u7EE7\u627F\u5168\u5C40","extensions.overrideOn":"\u542F\u7528","extensions.overrideOff":"\u7981\u7528","extensions.install":"\u5B89\u88C5","extensions.installing":"\u5B89\u88C5\u4E2D\u2026","extensions.statusNotInstalled":"\u672A\u5B89\u88C5","extensions.installingProgress":"\u6B63\u5728\u4E0B\u8F7D\u5E76\u6821\u9A8C\u2026","extensions.installedToast":"\u5DF2\u5B89\u88C5 {name}","extensions.uninstall":"\u5378\u8F7D","extensions.confirmUninstall":"\u786E\u8BA4\u5378\u8F7D","extensions.cancel":"\u53D6\u6D88","extensions.copy":"\u590D\u5236","extensions.copied":"\u5DF2\u590D\u5236","extensions.copyInstallCmd":"\u590D\u5236\u5B89\u88C5\u547D\u4EE4","extensions.redetect":"\u91CD\u65B0\u68C0\u6D4B","extensions.redetectTitle":"\u91CD\u65B0\u68C0\u6D4B\u672C\u673A\u8FD0\u884C\u65F6\u5E76\u70ED\u542F\u8BED\u8A00\u670D\u52A1","extensions.sourceWorkspace":"\u5DE5\u4F5C\u533A","extensions.sourceManaged":"\u6258\u7BA1","extensions.sourceSystemPath":"\u7CFB\u7EDF","extensions.settings":"\u8BBE\u7F6E","extensions.save":"\u4FDD\u5B58","editorExtensions.items.tailwindcss.name":"Tailwind CSS \u8BED\u8A00\u670D\u52A1","editorExtensions.items.tailwindcss.description":"\u63D0\u4F9B Tailwind CSS \u7C7B\u540D\u8865\u5168\u3001\u60AC\u505C\u9884\u89C8\u53CA v3/v4 \u6307\u4EE4\u652F\u6301\u3002","editorExtensions.settings.registryMode.label":"\u955C\u50CF\u6E90\u6A21\u5F0F","editorExtensions.settings.registryMode.description":"\u96F6 npm \u6258\u7BA1\u5B89\u88C5\u4F7F\u7528\u7684\u5305\u4ED3\u5E93\u6E90\u7B56\u7565\u3002","editorExtensions.settings.customRegistryUrl.label":"\u81EA\u5B9A\u4E49\u955C\u50CF\u5730\u5740","editorExtensions.settings.customRegistryUrl.description":"\u5F53\u955C\u50CF\u6E90\u6A21\u5F0F\u8BBE\u4E3A custom \u65F6\u4F7F\u7528\u7684\u5305\u4ED3\u5E93\u5730\u5740\u3002","editorExtensions.settings.tailwindConfigFile.label":"Tailwind \u5165\u53E3 / \u914D\u7F6E\u6587\u4EF6\u8DEF\u5F84","editorExtensions.settings.tailwindConfigFile.description":"Tailwind v4 \u4E3B CSS \u5165\u53E3\uFF08\u5982 frontend/src/styles.css\uFF09\u6216 v3 \u914D\u7F6E\u6587\u4EF6\u76F8\u5BF9\u8DEF\u5F84\uFF0C\u7559\u7A7A\u81EA\u52A8\u63A2\u6D4B\u3002","editorExtensions.settings.tailwindClassFunctions.label":"\u7C7B\u540D\u8F85\u52A9\u51FD\u6570\u5217\u8868","editorExtensions.settings.tailwindClassFunctions.description":"\u9017\u53F7\u5206\u9694\u7684\u7C7B\u540D\u62FC\u63A5\u51FD\u6570\u540D\uFF08\u5982 cn, clsx, cva, twMerge\uFF09\uFF0C\u7528\u4E8E\u89E6\u53D1\u8865\u5168\u4E0E\u9884\u89C8\u3002","editorExtensions.settings.emmetTriggerOnTab.label":"Tab \u952E\u76F4\u63A5\u5C55\u5F00\u7F29\u5199","editorExtensions.settings.emmetTriggerOnTab.description":"\u5728\u65E0\u9009\u533A\u4E14\u8865\u5168\u5F39\u7A97\u672A\u6253\u5F00\u65F6\uFF0C\u6309 Tab \u952E\u76F4\u63A5\u5C55\u5F00 Emmet \u7F29\u5199\u3002","editorExtensions.settings.emmetShowSuggestions.label":"\u5728\u8865\u5168\u5F39\u7A97\u4E2D\u663E\u793A\u7F29\u5199\u5EFA\u8BAE","editorExtensions.settings.emmetShowSuggestions.description":"\u5728\u81EA\u52A8\u8865\u5168\u5217\u8868\u4E2D\u5C55\u793A Emmet \u7F29\u5199\u5019\u9009\u9879\u4E0E\u5C55\u5F00\u9884\u89C8\u3002","editorExtensions.settings.formatOnSave.label":"\u4FDD\u5B58\u65F6\u81EA\u52A8\u683C\u5F0F\u5316\uFF08Format on Save\uFF09","editorExtensions.settings.formatOnSave.description":"\u6309 Cmd/Ctrl+S \u4FDD\u5B58\u524D\u81EA\u52A8\u6267\u884C\u683C\u5F0F\u5316\uFF082.5s \u8D85\u65F6\u4FDD\u62A4\uFF0C\u4E0D\u963B\u585E\u4FDD\u5B58\uFF09\u3002","editorExtensions.settings.fixOnSave.label":"\u4FDD\u5B58\u65F6\u81EA\u52A8\u4FEE\u590D\uFF08Auto-Fix on Save\uFF09","editorExtensions.settings.fixOnSave.description":"\u6309 Cmd/Ctrl+S \u4FDD\u5B58\u524D\u81EA\u52A8\u8865\u5168\u7F3A\u5931\u5BFC\u5165\u5E76\u5E94\u7528 LSP source.fixAll \u4FEE\u590D\uFF0C\u518D\u6267\u884C\u683C\u5F0F\u5316\uFF081.5s \u8D85\u65F6\u4FDD\u62A4\uFF0C\u4E0D\u963B\u585E\u4FDD\u5B58\uFF09\u3002","editorExtensions.settings.emmetDefaultLang.label":"HTML \u9ED8\u8BA4\u8BED\u8A00\u5C5E\u6027\uFF08lang\uFF09","editorExtensions.settings.emmetDefaultLang.description":"\u5C55\u5F00 HTML \u6A21\u677F\uFF08!\uFF09\u65F6\u9ED8\u8BA4\u5199\u5165\u7684 lang \u5C5E\u6027\u503C\uFF0C\u4F8B\u5982 en \u6216 zh-CN\u3002","editorExtensions.settings.oxlintRun.label":"\u68C0\u67E5\u89E6\u53D1\u65F6\u673A","editorExtensions.settings.oxlintRun.description":"\u9009\u62E9\u5728\u8F93\u5165\u65F6\u5B9E\u65F6\u8BCA\u65AD\uFF08onType\uFF09\u6216\u4EC5\u5728\u4FDD\u5B58\u6587\u4EF6\u65F6\u89E6\u53D1\uFF08onSave\uFF09\u3002","editorExtensions.settings.oxlintConfigPath.label":"\u914D\u7F6E\u6587\u4EF6\u8DEF\u5F84","editorExtensions.settings.oxlintConfigPath.description":"\u53EF\u9009\uFF0C\u76F8\u5BF9\u4E8E\u5DE5\u4F5C\u533A\u6839\u76EE\u5F55\u7684\u81EA\u5B9A\u4E49 .oxlintrc.json \u8DEF\u5F84\uFF08\u7559\u7A7A\u5219\u81EA\u52A8\u5C31\u8FD1\u53D1\u73B0\uFF09\u3002","editorExtensions.settings.oxlintTypeAware.label":"\u542F\u7528\u7C7B\u578B\u611F\u77E5\u68C0\u67E5\uFF08Type-Aware\uFF09","editorExtensions.settings.oxlintTypeAware.description":"\u5728\u7F16\u8F91\u5668\u5185\u5F00\u542F Promise \u4E0E\u7C7B\u578B\u611F\u77E5\u89C4\u5219\uFF08\u9700\u9879\u76EE\u5DF2\u5B89\u88C5 oxlint-tsgolint\uFF09\u3002","editorExtensions.settings.oxlintUnusedDisableDirectives.label":"\u68C0\u67E5\u5197\u4F59\u7981\u7528\u6CE8\u91CA","editorExtensions.settings.oxlintUnusedDisableDirectives.description":"\u5BF9\u591A\u4F59\u7684 // oxlint-disable \u6CE8\u91CA\u7684\u5904\u7406\u7B56\u7565\uFF1Aallow\uFF08\u5FFD\u7565\uFF09\u3001warn\uFF08\u8B66\u544A\uFF09\u6216 deny\uFF08\u62A5\u9519\uFF09\u3002","editorExtensions.settings.tsEngine.label":"\u8BED\u8A00\u670D\u52A1\u5F15\u64CE","editorExtensions.settings.tsEngine.description":"auto \u4F18\u5148\u4F7F\u7528\u6258\u7BA1/\u5DE5\u4F5C\u533A TSServer\uFF08\u5B8C\u6574 VS Code Quick Fix \u4E0E\u91CD\u6784\uFF09\uFF0C\u672A\u5B89\u88C5\u65F6\u81EA\u52A8\u56DE\u9000\u81F3\u5185\u7F6E TS7 Native\u3002","editorExtensions.items.astGrep.name":"AST \u7ED3\u6784\u89C4\u5219\u5F15\u64CE (ast-grep LSP)","editorExtensions.items.astGrep.description":"\u57FA\u4E8E\u968F\u5305\u5185\u7F6E ast-grep \u63D0\u4F9B\u9879\u76EE\u7EA7 AST \u7ED3\u6784\u89C4\u5219\u8BCA\u65AD\u4E0E\u96F6 Token \u786E\u5B9A\u6027 Quick Fix\u3002","editorExtensions.items.typescript.name":"TypeScript / JavaScript \u8BED\u8A00\u670D\u52A1","editorExtensions.items.typescript.description":"\u4E3A TS/JS \u63D0\u4F9B\u5B9E\u65F6\u8BCA\u65AD\u3001\u8865\u5168\u3001\u60AC\u505C\u5BFC\u822A\u53CA\u4E00\u952E\u5B89\u88C5\u7684\u5B8C\u6574 VS Code Quick Fix \u4E0E\u91CD\u6784\u80FD\u529B\u3002","editorExtensions.items.python.name":"Python \u8BED\u8A00\u670D\u52A1","editorExtensions.items.python.description":"\u4E3A Python \u9879\u76EE\u63D0\u4F9B\u9759\u6001\u68C0\u67E5\u3001\u8865\u5168\u4E0E\u8DF3\u8F6C\u5B9A\u4E49\u3002","editorExtensions.items.go.name":"Go \u8BED\u8A00\u670D\u52A1 (gopls)","editorExtensions.items.go.description":"\u4E3A Go \u6A21\u5757\u63D0\u4F9B\u7C7B\u578B\u68C0\u67E5\u3001\u8865\u5168\u4E0E\u5F15\u7528\u67E5\u627E\u3002","editorExtensions.items.rust.name":"Rust \u8BED\u8A00\u670D\u52A1 (rust-analyzer)","editorExtensions.items.rust.description":"\u4E3A Cargo \u5DE5\u7A0B\u63D0\u4F9B\u8BED\u4E49\u8BCA\u65AD\u3001\u8865\u5168\u4E0E\u5B9A\u4E49\u5BFC\u822A\u3002","editorExtensions.items.ruffLsp.name":"Ruff Python \u8BED\u8A00\u670D\u52A1 (ruff server)","editorExtensions.items.ruffLsp.description":"\u57FA\u4E8E Astral \u5B98\u65B9 Ruff \u63D0\u4F9B\u6781\u901F Python Lint \u8BCA\u65AD\u3001Quick Fix \u4E0E\u81EA\u52A8\u6574\u7406\u5BFC\u5165\u3002","editorExtensions.items.htmlLsp.name":"HTML \u8BED\u8A00\u670D\u52A1 (vscode-html-language-server)","editorExtensions.items.htmlLsp.description":"\u57FA\u4E8E VS Code \u5B98\u65B9 HTML \u8BED\u8A00\u670D\u52A1\u63D0\u4F9B\u8865\u5168\u3001\u60AC\u505C\u6587\u6863\u4E0E\u7ED3\u6784\u6821\u9A8C\u3002","editorExtensions.items.cssLsp.name":"CSS/SCSS/Less \u8BED\u8A00\u670D\u52A1 (vscode-css-language-server)","editorExtensions.items.cssLsp.description":"\u57FA\u4E8E VS Code \u5B98\u65B9 CSS/SCSS/Less \u8BED\u8A00\u670D\u52A1\u63D0\u4F9B\u8BCA\u65AD\u3001\u8865\u5168\u3001\u8272\u5757\u4E0E\u5FEB\u901F\u4FEE\u590D\u3002","editorExtensions.items.jsonLsp.name":"JSON \u8BED\u8A00\u670D\u52A1 (vscode-json-language-server)","editorExtensions.items.jsonLsp.description":"\u57FA\u4E8E VS Code \u5B98\u65B9 JSON/JSONC \u8BED\u8A00\u670D\u52A1\u63D0\u4F9B Schema \u6821\u9A8C\u3001\u60AC\u505C\u63D0\u793A\u4E0E\u8865\u5168\u3002","editorExtensions.items.yamlLsp.name":"YAML \u8BED\u8A00\u670D\u52A1 (yaml-language-server)","editorExtensions.items.yamlLsp.description":"\u57FA\u4E8E Red Hat \u5B98\u65B9 YAML \u8BED\u8A00\u670D\u52A1\u63D0\u4F9B SchemaStore \u6821\u9A8C\u3001\u8865\u5168\u4E0E\u5FEB\u901F\u4FEE\u590D\u3002","editorExtensions.items.clangd.name":"C/C++ \u8BED\u8A00\u670D\u52A1 (clangd)","editorExtensions.items.clangd.description":"\u57FA\u4E8E LLVM \u5B98\u65B9 clangd \u63D0\u4F9B clang-tidy \u8BCA\u65AD\u3001Quick Fix \u4E0E\u5934\u6587\u4EF6\u81EA\u52A8\u63D2\u5165\u3002","editorExtensions.items.javaLsp.name":"Java \u8BED\u8A00\u670D\u52A1 (Eclipse JDT LS)","editorExtensions.items.javaLsp.description":"\u57FA\u4E8E Eclipse \u5B98\u65B9 JDT \u8BED\u8A00\u670D\u52A1\u4E3A Maven / Gradle \u5DE5\u7A0B\u63D0\u4F9B\u5B8C\u6574\u8BED\u4E49\u5206\u6790\u4E0E\u91CD\u6784\u3002","editorExtensions.items.vueLsp.name":"Vue \u8BED\u8A00\u670D\u52A1 (@vue/language-server 2.2)","editorExtensions.items.vueLsp.description":"Vue \u5B98\u65B9\u5355\u8FDB\u7A0B\u6A21\u5F0F\u8BED\u8A00\u670D\u52A1\uFF0C\u63D0\u4F9B SFC \u6A21\u677F\u3001\u811A\u672C\u4E0E TypeScript \u8865\u5168\u4E0E\u8BCA\u65AD\u3002","editorExtensions.items.svelteLsp.name":"Svelte \u8BED\u8A00\u670D\u52A1 (svelte-language-server)","editorExtensions.items.svelteLsp.description":"Svelte \u5B98\u65B9\u7EC4\u4EF6\u8BCA\u65AD\u3001\u8865\u5168\u4E0E TypeScript \u8DF3\u8F6C\u652F\u6301\u3002","editorExtensions.items.zigLsp.name":"Zig \u8BED\u8A00\u670D\u52A1 (zls)","editorExtensions.items.zigLsp.description":"Zig \u8BED\u8A00\u670D\u52A1\u5668\uFF0C\u652F\u6301\u8BED\u4E49\u8865\u5168\u3001\u60AC\u505C\u6587\u6863\u4E0E build.zig \u5DE5\u7A0B\u89E3\u6790\u3002","editorExtensions.items.tomlLsp.name":"TOML \u8BED\u8A00\u670D\u52A1 (Taplo)","editorExtensions.items.tomlLsp.description":"\u4E3A Cargo.toml\u3001pyproject.toml \u7B49 TOML \u914D\u7F6E\u63D0\u4F9B Schema \u6821\u9A8C\u4E0E\u667A\u80FD\u8865\u5168\u3002","editorExtensions.items.luaLsp.name":"Lua \u8BED\u8A00\u670D\u52A1 (lua-language-server)","editorExtensions.items.luaLsp.description":"LuaLS \u9759\u6001\u5206\u6790\u3001\u7C7B\u578B\u6CE8\u89E3\u8865\u5168\u4E0E\u5DE5\u4F5C\u533A\u7B26\u53F7\u5BFC\u822A\u3002","editorExtensions.items.prismaLsp.name":"Prisma \u8BED\u8A00\u670D\u52A1 (@prisma/language-server)","editorExtensions.items.prismaLsp.description":"\u4E3A Prisma \u6570\u636E\u6A21\u578B\u6587\u4EF6\u63D0\u4F9B Schema \u6821\u9A8C\u3001\u6A21\u578B\u8865\u5168\u4E0E\u683C\u5F0F\u5316\u652F\u6301\u3002","editorExtensions.items.bashLsp.name":"Bash / Shell \u8BED\u8A00\u670D\u52A1 (bash-language-server)","editorExtensions.items.bashLsp.description":"\u4E3A Bash \u4E0E POSIX Shell \u811A\u672C\u63D0\u4F9B\u8865\u5168\u3001\u60AC\u505C\u6587\u6863\u4E0E\u8BED\u6CD5\u8BCA\u65AD\u3002","editorExtensions.items.dockerfileLsp.name":"Dockerfile \u8BED\u8A00\u670D\u52A1","editorExtensions.items.dockerfileLsp.description":"\u4E3A Dockerfile / Containerfile \u63D0\u4F9B\u6307\u4EE4\u8865\u5168\u3001\u60AC\u505C\u6587\u6863\u4E0E\u6700\u4F73\u5B9E\u8DF5\u68C0\u67E5\u3002","editorExtensions.items.markdownLsp.name":"Markdown \u8BED\u8A00\u670D\u52A1 (Marksman)","editorExtensions.items.markdownLsp.description":"\u4E3A Markdown \u6587\u6863\u63D0\u4F9B\u6807\u9898\u5F15\u7528\u3001\u94FE\u63A5\u8DF3\u8F6C\u4E0E\u8DE8\u6587\u6863\u7B26\u53F7\u8BCA\u65AD\u3002","editorExtensions.items.kotlinLsp.name":"Kotlin \u8BED\u8A00\u670D\u52A1 (kotlin-language-server)","editorExtensions.items.kotlinLsp.description":"\u4E3A Gradle \u4E0E Maven Kotlin \u5DE5\u7A0B\u63D0\u4F9B\u8BCA\u65AD\u3001\u8865\u5168\u4E0E\u8DF3\u8F6C\uFF08\u9700\u672C\u673A JDK 17+\uFF09\u3002","editorExtensions.items.emmet.name":"Emmet \u7F29\u5199\u5C55\u5F00","editorExtensions.items.emmet.description":"\u652F\u6301 HTML\u3001JSX/TSX\uFF08\u81EA\u52A8 className\uFF09\u4E0E CSS \u7F29\u5199\u5FEB\u901F\u5C55\u5F00\u3002","editorExtensions.items.jsxAutoClose.name":"JSX / HTML \u6807\u7B7E\u81EA\u52A8\u95ED\u5408","editorExtensions.items.jsxAutoClose.description":"\u8F93\u5165 > \u65F6\u81EA\u52A8\u8865\u5168\u95ED\u5408\u6807\u7B7E\uFF0C\u81EA\u52A8\u8DF3\u8FC7\u7A7A\u6807\u7B7E\u4E0E TS \u6CDB\u578B\u3002","editorExtensions.items.reactSnippets.name":"React & TypeScript \u4EE3\u7801\u7247\u6BB5","editorExtensions.items.reactSnippets.description":"\u5185\u7F6E\u5E38\u7528 React \u7EC4\u4EF6\u3001Hooks \u4E0E TypeScript \u6A21\u677F\u7247\u6BB5\u3002","editorExtensions.items.oxlint.name":"Oxlint \u4EE3\u7801\u68C0\u67E5 (LSP)","editorExtensions.items.oxlint.description":"\u57FA\u4E8E Rust \u5F15\u64CE\u4E0E\u5E38\u9A7B oxlint --lsp \u7684\u9AD8\u901F Linter\uFF0C\u63D0\u4F9B\u5B9E\u65F6\u8BCA\u65AD\u3001React/A11y/\u5FAA\u73AF\u4F9D\u8D56\u68C0\u67E5\u4E0E Quick Fix\u3002","editorExtensions.items.oxfmt.name":"Oxfmt \u4EE3\u7801\u683C\u5F0F\u5316 (LSP)","editorExtensions.items.oxfmt.description":"\u57FA\u4E8E Rust \u5F15\u64CE\u4E0E\u5E38\u9A7B oxfmt --lsp \u7684\u9AD8\u901F Prettier \u517C\u5BB9\u683C\u5F0F\u5316\u5668\uFF0C\u652F\u6301 TS/JS\u3001JSON/JSONC\u3001CSS/SCSS/LESS\u3001HTML\u3001Markdown/MDX\u3001YAML\u3001TOML\u3001GraphQL\u3001Vue\u3001Svelte \u4E0E Astro\u3002","editorExtensions.items.prettier.name":"Prettier \u4EE3\u7801\u683C\u5F0F\u5316","editorExtensions.items.prettier.description":"\u4F7F\u7528\u5DE5\u4F5C\u533A\u6216\u6258\u7BA1 Prettier \u683C\u5F0F\u5316 Markdown/MDX\u3001JSON/JSONC\u3001YAML\u3001TS/JS\u3001CSS/SCSS/LESS\u3001HTML \u4E0E GraphQL\u3002","editorExtensions.items.biome.name":"Biome \u4EE3\u7801\u683C\u5F0F\u5316","editorExtensions.items.biome.description":"\u4F7F\u7528\u5DE5\u4F5C\u533A\u3001\u6258\u7BA1\u6216\u672C\u673A Biome \u9AD8\u901F\u683C\u5F0F\u5316 TS/JS\u3001JSON/JSONC \u4E0E CSS\u3002","editorExtensions.items.ruff.name":"Ruff Python \u683C\u5F0F\u5316","editorExtensions.items.ruff.description":"\u4F7F\u7528\u672C\u673A Ruff\uFF08ruff format\uFF09\u9AD8\u901F\u683C\u5F0F\u5316 Python \u4EE3\u7801\uFF0C\u517C\u5BB9 Black \u89C4\u8303\u3002","editorExtensions.items.gofmt.name":"Go \u683C\u5F0F\u5316 (gofmt)","editorExtensions.items.gofmt.description":"\u4F7F\u7528 Go \u5B98\u65B9\u5DE5\u5177\u94FE gofmt \u683C\u5F0F\u5316 Go \u6E90\u7801\u3002","editorExtensions.items.rustfmt.name":"Rust \u683C\u5F0F\u5316 (rustfmt)","editorExtensions.items.rustfmt.description":"\u4F7F\u7528 Rust \u5B98\u65B9 rustfmt \u683C\u5F0F\u5316 Rust \u6E90\u7801\uFF08\u81EA\u52A8\u9075\u5FAA rustfmt.toml\uFF09\u3002","editorExtensions.items.taplo.name":"Taplo TOML \u683C\u5F0F\u5316","editorExtensions.items.taplo.description":"\u4F7F\u7528\u6258\u7BA1\u6216\u672C\u673A Taplo \u683C\u5F0F\u5316 Cargo.toml\u3001pyproject.toml \u7B49 TOML \u914D\u7F6E\u6587\u4EF6\u3002","editorExtensions.items.shfmt.name":"Shell \u811A\u672C\u683C\u5F0F\u5316 (shfmt)","editorExtensions.items.shfmt.description":"\u4F7F\u7528\u672C\u673A shfmt \u683C\u5F0F\u5316 Bash / Zsh / POSIX Shell \u811A\u672C\u3002","editorExtensions.items.pathIntellisense.name":"\u76F8\u5BF9\u8DEF\u5F84\u667A\u80FD\u8865\u5168","editorExtensions.items.pathIntellisense.description":"\u5728 import/\u8DEF\u5F84\u5B57\u7B26\u4E32\u5185\u8F93\u5165 ./ \u6216 ../ \u65F6\u81EA\u52A8\u8865\u5168\u5DE5\u4F5C\u533A\u6587\u4EF6\u4E0E\u76EE\u5F55\u3002","editorExtensions.items.todoHighlight.name":"TODO / FIXME \u6CE8\u91CA\u9AD8\u4EAE","editorExtensions.items.todoHighlight.description":"\u4EE5\u8BED\u4E49\u4E3B\u9898\u8272\u5F31\u9AD8\u4EAE TODO\u3001FIXME\u3001BUG\u3001HACK \u4E0E NOTE \u6CE8\u91CA\u6807\u8BB0\u3002","editorExtensions.items.jsonSchemas.name":"\u5185\u7F6E\u79BB\u7EBF JSON Schema","editorExtensions.items.jsonSchemas.description":"\u4E3A package.json\u3001tsconfig.json \u4E0E atelier-plugin.json \u63D0\u4F9B\u79BB\u7EBF\u5B57\u6BB5\u8865\u5168\u4E0E\u6821\u9A8C\u3002","editorExtensions.items.markdownEditing.name":"Markdown \u7F16\u8F91\u4F53\u9A8C\u589E\u5F3A","editorExtensions.items.markdownEditing.description":"\u4E3A Markdown \u63D0\u4F9B\u5217\u8868/\u5F15\u7528\u56DE\u8F66\u7EED\u5199\u3001Tab \u7F29\u8FDB\u3001\u884C\u5185\u683C\u5F0F\u5FEB\u6377\u952E\uFF08Vim \u4E0B\u4EC5 Insert \u6A21\u5F0F\u653E\u884C\uFF09\u3001\u4EFB\u52A1\u5207\u6362\u4E0E\u9009\u4E2D\u6587\u672C\u7C98\u8D34 URL \u81EA\u52A8\u6210\u94FE\u3002","editorExtensions.settings.markdownAutoContinueLists.label":"\u81EA\u52A8\u7EED\u5199\u5217\u8868\u4E0E\u5F15\u7528","editorExtensions.settings.markdownAutoContinueLists.description":"\u5728\u5217\u8868\u3001\u4EFB\u52A1\u6E05\u5355\u4E0E\u5F15\u7528\u5757\u5185\u6309 Enter \u81EA\u52A8\u7EED\u5199\u524D\u7F00\uFF0C\u7A7A\u9879\u56DE\u8F66\u9000\u51FA\uFF0CTab/Shift+Tab \u7F29\u8FDB\u3002","editorExtensions.settings.markdownSmartPasteUrl.label":"\u7C98\u8D34\u94FE\u63A5\u81EA\u52A8\u5305\u88F9\u9009\u533A","editorExtensions.settings.markdownSmartPasteUrl.description":"\u9009\u4E2D\u6587\u672C\u540E\u7C98\u8D34 http/https URL \u65F6\u81EA\u52A8\u8F6C\u6362\u4E3A [\u6587\u672C](url) \u94FE\u63A5\u3002","editorExtensions.items.inlineGitBlame.name":"\u884C\u5C3E Git Blame \u5F31\u63D0\u793A","editorExtensions.items.inlineGitBlame.description":"\u5728\u5F53\u524D\u5149\u6807\u884C\u5C3E\u4EE5\u514B\u5236\u5F31\u8272\u8C03\u5C55\u793A\u6700\u8FD1\u63D0\u4EA4\u8005\u3001\u76F8\u5BF9\u65F6\u95F4\u4E0E\u63D0\u4EA4\u6458\u8981\u3002","editor.languageModeTitle":"\u5207\u6362\u5F53\u524D\u6587\u4EF6\u8BED\u8A00\u6A21\u5F0F","editor.languageSearchPlaceholder":"\u641C\u7D22\u8BED\u8A00\u6A21\u5F0F...","editor.languageAutoDetect":"\u81EA\u52A8\u8BC6\u522B\uFF08\u91CD\u7F6E\uFF09","editor.languageAssociatePattern":"\u5C06 {pattern} \u9ED8\u8BA4\u5173\u8054\u4E3A {lang}","editor.languageClearAssociation":"\u6E05\u9664 {pattern} \u7684\u9ED8\u8BA4\u5173\u8054\uFF08{lang}\uFF09","editor.languageAssociationSaved":"\u5DF2\u5C06 {pattern} \u9ED8\u8BA4\u5173\u8054\u4E3A {lang}","editor.languageAssociationCleared":"\u5DF2\u6E05\u9664 {pattern} \u7684\u9ED8\u8BA4\u5173\u8054","extensions.addCustomLsp":"\u6DFB\u52A0\u81EA\u5B9A\u4E49 LSP","extensions.snippetsBtn":"\u4EE3\u7801\u7247\u6BB5","extensions.openSnippetStudio":"\u6253\u5F00\u4EE3\u7801\u7247\u6BB5\u5DE5\u4F5C\u53F0","extensions.manageSnippets":"\u7BA1\u7406\u7247\u6BB5","extensions.moreActions":"\u6DFB\u52A0\u4E0E\u7BA1\u7406\u6269\u5C55","extensions.openSnippetStudioDesc":"\u7BA1\u7406\u5185\u7F6E\u3001\u7528\u6237\u4E0E\u9879\u76EE\u7EA7\u4EE3\u7801\u7247\u6BB5\u5305","extensions.addCustomLspDesc":"\u63A5\u5165\u81EA\u5B9A\u4E49\u672C\u5730 stdio \u8BED\u8A00\u670D\u52A1\u5668","extensions.lspContextHint":"\u672A\u627E\u5230\u76EE\u6807\u8BED\u8A00\uFF1F\u53EF\u63A5\u5165\u81EA\u5B9A\u4E49 stdio \u670D\u52A1","extensions.snippetsContextHint":"\u53EF\u89C6\u5316\u7F16\u8F91\u6216\u5BFC\u5165 VS Code \u4EE3\u7801\u7247\u6BB5","extensions.openStudioShort":"\u6253\u5F00\u5DE5\u4F5C\u53F0","extensions.addLspShort":"+ \u6DFB\u52A0 LSP","extensions.customBadge":"\u81EA\u5B9A\u4E49","extensions.edit":"\u7F16\u8F91","extensions.delete":"\u5220\u9664","extensions.confirmDelete":"\u786E\u8BA4\u5220\u9664","extensions.logs":"\u65E5\u5FD7","customLsp.addTitle":"\u6DFB\u52A0\u81EA\u5B9A\u4E49\u672C\u5730 stdio LSP","customLsp.editTitle":"\u7F16\u8F91\u81EA\u5B9A\u4E49\u672C\u5730 stdio LSP","customLsp.modeLabel":"\u914D\u7F6E\u6A21\u5F0F","customLsp.modeForm":"\u8868\u5355","customLsp.modeJson":"JSON","customLsp.presetPlaceholder":"\u4ECE 17 \u4E2A\u9884\u8BBE\u5FEB\u901F\u586B\u5145\uFF08Terraform\u3001Zig\u3001Ruby\u3001Gleam...\uFF09","customLsp.presetNoMatch":"\u672A\u627E\u5230\u5339\u914D\u7684\u9884\u8BBE\u6216\u8BED\u8A00\u3002","customLsp.fieldId":"\u670D\u52A1 ID\uFF08\u9700\u4EE5 custom. \u5F00\u5934\uFF09","customLsp.fieldName":"\u663E\u793A\u540D\u79F0","customLsp.fieldCommand":"\u53EF\u6267\u884C\u547D\u4EE4\uFF08PATH \u547D\u4EE4\u540D\u6216\u7EDD\u5BF9\u8DEF\u5F84\uFF09","customLsp.fieldArgs":"\u542F\u52A8\u53C2\u6570\uFF08\u7A7A\u683C\u5206\u9694\uFF09","customLsp.fieldLanguageId":"LSP \u8BED\u8A00\u6807\u8BC6\uFF08languageId\uFF09","customLsp.fieldExtensions":"\u6587\u4EF6\u540E\u7F00\uFF08\u5982 .tf, .tfvars\uFF09","customLsp.fieldFilenames":"\u7CBE\u786E\u6587\u4EF6\u540D\uFF08\u53EF\u9009\uFF0C\u5982 Justfile\uFF09","customLsp.fieldRootMarkers":"\u9879\u76EE\u6839\u6807\u8BB0\uFF08\u5982 .git, Cargo.toml\uFF09","customLsp.fieldRequireRootMarker":"\u4EC5\u5728\u547D\u4E2D\u6839\u6807\u8BB0\u76EE\u5F55\u65F6\u542F\u52A8","customLsp.builtinCoexistHint":"\u5F53\u524D\u8BED\u8A00\u5DF2\u6709\u5185\u7F6E LSP\uFF0C\u81EA\u5B9A\u4E49 LSP \u5C06\u4EE5\u66F4\u9AD8\u4F18\u5148\u7EA7\uFF08150\uFF09\u5171\u5B58\u8FD0\u884C\uFF1B\u5982\u9700\u72EC\u5360\u7ED3\u679C\u53EF\u5173\u95ED\u5185\u7F6E\u9879\u3002","customLsp.testBtn":"\u6D4B\u8BD5\u8FDE\u63A5","customLsp.testing":"\u6D4B\u8BD5\u4E2D...","customLsp.saving":"\u4FDD\u5B58\u4E2D...","customLsp.testSuccess":"LSP \u63E1\u624B\u6210\u529F","customLsp.testFailed":"LSP \u63E1\u624B\u5931\u8D25","customLsp.errInvalidId":"ID \u5FC5\u987B\u4EE5 custom. \u5F00\u5934\uFF0C\u540E\u63A5\u5C0F\u5199\u5B57\u6BCD\u3001\u6570\u5B57\u3001\u70B9\u3001\u4E0B\u5212\u7EBF\u6216\u8FDE\u5B57\u7B26\u3002","customLsp.errRequiredFields":"\u663E\u793A\u540D\u79F0\u3001\u8BED\u8A00\u6807\u8BC6\u4E0E\u53EF\u6267\u884C\u547D\u4EE4\u4E3A\u5FC5\u586B\u9879\u3002","customLsp.errExtensionsRequired":"\u8BF7\u81F3\u5C11\u586B\u5199\u4E00\u4E2A\u6587\u4EF6\u540E\u7F00\u6216\u7CBE\u786E\u6587\u4EF6\u540D\u3002","customLsp.errInvalidJson":"JSON \u914D\u7F6E\u683C\u5F0F\u65E0\u6548\u3002","customLsp.logsTitle":"LSP \u65E5\u5FD7 \u2014 {name}","customLsp.logsLoading":"\u6B63\u5728\u52A0\u8F7D\u65E5\u5FD7...","customLsp.logsEmpty":"\u6682\u672A\u6355\u83B7\u5230 stderr \u6216\u534F\u8BAE\u65E5\u5FD7\u3002","problems.astRulesBtn":"AST \u89C4\u5219","problems.astRulesTitle":"\u7BA1\u7406 AST \u89C4\u5219\u4E0E Before/After \u9020\u89C4\u5219\u9884\u89C8","problems.aiFixBtn":"AI \u4FEE\u590D","problems.aiFixTitle":"\u5BF9\u8BE5\u8BCA\u65AD\u89E6\u53D1\u884C\u5185 AI \u4FEE\u590D","astRules.modalTitle":"AST \u89C4\u5219\u4E0E\u9020\u89C4\u5219\u5668","astRules.tabsAria":"AST \u89C4\u5219\u5F39\u7A97\u6807\u7B7E\u9875","astRules.refresh":"\u5237\u65B0","astRules.tabRules":"\u9879\u76EE\u89C4\u5219","astRules.tabBuilder":"Before / After \u9020\u89C4\u5219","astRules.noProject":"\u8BF7\u5148\u6253\u5F00\u9879\u76EE\u5DE5\u4F5C\u533A\u4EE5\u7BA1\u7406 AST \u89C4\u5219\u3002","astRules.loading":"\u6B63\u5728\u52A0\u8F7D AST \u89C4\u5219\u4E0E\u672C\u5730\u504F\u597D...","astRules.loadFailed":"\u52A0\u8F7D AST \u89C4\u5219\u5931\u8D25\u3002","astRules.saveFailed":"\u4FDD\u5B58\u672C\u5730\u89C4\u5219\u504F\u597D\u5931\u8D25\u3002","astRules.emptyRules":"\u5F53\u524D\u9879\u76EE\u672A\u627E\u5230 AST \u89C4\u5219\u3002","astRules.localPrefsCaption":"\u672C\u5730\u4E2A\u4EBA\u504F\u597D\u4EC5\u4FDD\u5B58\u5728\u672C\u673A SQLite \u6570\u636E\u5E93\u4E2D\uFF0C\u7EDD\u4E0D\u4F1A\u4FEE\u6539 .atelier/ast-rules/*.yml\u3002","astRules.badgeZeroToken":"0 Token","astRules.badgeAiFix":"AI Fix","astRules.toggleRuleAria":"\u5207\u6362 {id} \u7684\u672C\u5730\u542F\u7528\u72B6\u6001","astRules.localNotePlaceholder":"\u53EF\u9009\u7684\u672C\u5730\u5907\u6CE8...","astRules.localNoteAria":"{id} \u7684\u672C\u5730\u5907\u6CE8","astRules.showExamples":"\u9884\u89C8\u793A\u4F8B","astRules.hideExamples":"\u6536\u8D77\u793A\u4F8B","astRules.invalidExamplesTitle":"\u9519\u8BEF\u793A\u4F8B\uFF08\u89E6\u53D1\u544A\u8B66\uFF09","astRules.validExamplesTitle":"\u6B63\u786E\u793A\u4F8B\uFF08\u653E\u884C\uFF09","astRules.ruleYamlTitle":"\u67E5\u770B\u89C4\u5219 YAML","astRules.loadInBuilder":"\u8F7D\u5165\u5230\u9020\u89C4\u5219\u5668","astRules.searchPlaceholder":"\u6309\u89C4\u5219 ID\u3001\u8BF4\u660E\u6216\u5907\u6CE8\u641C\u7D22...","astRules.filterAria":"\u7B5B\u9009 AST \u89C4\u5219","astRules.filterAll":"\u5168\u90E8","astRules.filterDisabled":"\u5DF2\u7981\u7528","astRules.noMatchingRules":"\u6CA1\u6709\u7B26\u5408\u5F53\u524D\u7B5B\u9009\u6761\u4EF6\u7684 AST \u89C4\u5219\u3002","astRules.metavarHint":"\u652F\u6301 $A\u3001$$$ARGS \u901A\u914D\u7B26","astRules.testExamplesSection":"\u6D4B\u8BD5\u7528\u4F8B\uFF08\u5408\u6CD5 / \u975E\u6CD5\u793A\u4F8B\uFF09","astRules.previewEmptyHint":"\u5728\u5DE6\u4FA7\u586B\u5199 Before \u5339\u914D\u6A21\u5F0F\u540E\u70B9\u51FB\u300C\u6D4B\u8BD5\u5E76\u9884\u89C8\u300D\uFF0C\u5373\u53EF\u67E5\u770B ast-grep \u5355\u6D4B\u7ED3\u679C\u3001YAML \u5B9A\u4E49\u4E0E\u5168\u4ED3\u5F71\u54CD\u9762\u3002","astRules.previewRunningHint":"\u6B63\u5728\u8FD0\u884C ast-grep test \u4E0E\u5168\u4ED3\u5F71\u54CD\u9762\u9884\u626B\u63CF...","astRules.testOutputTitle":"ast-grep test \u8F93\u51FA\u8BE6\u60C5","astRules.close":"\u5173\u95ED","astRules.builderCaption":"\u7C98\u8D34 Before\uFF08\u9519\u8BEF\u4EE3\u7801\u793A\u4F8B\uFF09\u4E0E\u53EF\u9009\u7684 After\uFF08\u4FEE\u590D\u4EE3\u7801\u793A\u4F8B\uFF09\uFF0C\u5373\u53EF\u751F\u6210\u5E76\u6D4B\u8BD5 ast-grep \u89C4\u5219\u3002","astRules.fieldId":"\u89C4\u5219 ID\uFF08kebab-case\uFF09","astRules.fieldLanguage":"\u8BED\u8A00","astRules.fieldSeverity":"\u4E25\u91CD\u7A0B\u5EA6","astRules.fieldMessage":"\u8BCA\u65AD\u63D0\u793A","astRules.messagePlaceholder":"\u8BF4\u660E\u4E3A\u4F55\u9700\u8981\u907F\u514D\u8BE5\u4EE3\u7801\u6A21\u5F0F","astRules.fieldBeforeCode":"Before\uFF08\u9519\u8BEF\u4EE3\u7801\uFF09","astRules.beforePlaceholder":"eval(userInput)","astRules.fieldAfterCode":"After\uFF08\u53EF\u9009\u4FEE\u590D\u4EE3\u7801\uFF09","astRules.afterPlaceholder":"safeParse(userInput)","astRules.fieldValidExamples":"\u5408\u6CD5\u793A\u4F8B\uFF08\u53EF\u9009\uFF0C\u7A7A\u884C\u5206\u9694\uFF09","astRules.fieldInvalidExamples":"\u975E\u6CD5\u793A\u4F8B\uFF08\u53EF\u9009\uFF0C\u7A7A\u884C\u5206\u9694\uFF09","astRules.examplesPlaceholder":"const ok = safeParse(raw);","astRules.errInvalidId":"\u89C4\u5219 ID \u5FC5\u987B\u4E3A kebab-case\uFF08\u5C0F\u5199\u5B57\u6BCD\u3001\u6570\u5B57\u4E0E\u8FDE\u5B57\u7B26\uFF09\u3002","astRules.errMessageRequired":"\u8BF7\u586B\u5199\u8BCA\u65AD\u63D0\u793A\u4FE1\u606F\u3002","astRules.errBeforeCodeRequired":"\u8BF7\u586B\u5199 Before\uFF08\u9519\u8BEF\u4EE3\u7801\uFF09\u793A\u4F8B\u3002","astRules.testAndPreview":"\u6D4B\u8BD5\u5E76\u9884\u89C8","astRules.previewing":"\u6D4B\u8BD5\u4E2D...","astRules.previewFailed":"\u6D4B\u8BD5\u4E0E\u9884\u89C8 AST \u89C4\u5219\u5931\u8D25\u3002","astRules.previewTestLabel":"ast-grep test","astRules.testPassed":"\u901A\u8FC7","astRules.testFailed":"\u5931\u8D25","astRules.blastRadiusCount":"\u7206\u70B8\u534A\u5F84\uFF1A{count} \u5904\u547D\u4E2D","astRules.blastRadiusWarning":"\u7206\u70B8\u534A\u5F84\u9884\u8B66\uFF1A\u5DE5\u4F5C\u533A\u547D\u4E2D {count} \u5904\uFF0C\u8D85\u8FC7\u9608\u503C {threshold} \u5904\u3002\u5EFA\u8BAE\u6536\u7A84\u5339\u914D\u6A21\u5F0F\u540E\u518D\u4FDD\u5B58\u3002","astRules.copyYaml":"\u590D\u5236 YAML","astRules.sampleMatchesLabel":"\u547D\u4E2D\u6837\u672C","astRules.removeMatchToggle":"\u5220\u9664\u547D\u4E2D\u4EE3\u7801 (fix: '')","astRules.removeMatchHint":"\u5DF2\u542F\u7528\u5220\u9664\u6A21\u5F0F\uFF1A\u547D\u4E2D\u7684\u8BED\u6CD5\u8282\u70B9\u5C06\u88AB\u81EA\u52A8\u5220\u9664\uFF08\u751F\u6210 fix: ''\uFF0C0 Token \u786E\u5B9A\u6027\u4FEE\u590D\uFF09\u3002","astRules.previewStaleHint":"\u89C4\u5219\u6216\u793A\u4F8B\u5DF2\u4FEE\u6539\uFF0C\u5F53\u524D\u7ED3\u679C\u975E\u6700\u65B0\u3002","astRules.refreshPreview":"\u91CD\u65B0\u6D4B\u8BD5","astRules.exampleRewriteTitle":"\u793A\u4F8B\u6539\u5199\u9884\u89C8\uFF08Before \u2192 After\uFF09","astRules.exampleNotMatched":"\u672A\u547D\u4E2D","astRules.exampleMatchedNoFix":"\u5DF2\u547D\u4E2D\uFF08\u672A\u914D\u7F6E\u4FEE\u590D\uFF09","astRules.exampleRewritten":"\u5DF2\u6539\u5199","astRules.exampleUnchanged":"\u5DF2\u547D\u4E2D\uFF08\u65E0\u53D8\u66F4\uFF09","astRules.exampleDeleted":"\uFF08\u547D\u4E2D\u4EE3\u7801\u5DF2\u5220\u9664\uFF09","astRules.exampleNoFixHint":"\u586B\u5199\u5DE6\u4FA7 After \u4FEE\u590D\u4EE3\u7801\uFF0C\u6216\u5F00\u542F\u300C\u5220\u9664\u547D\u4E2D\u4EE3\u7801\u300D\u5373\u53EF\u9884\u89C8\u6539\u5199\u540E\u7684\u7ED3\u679C\u3002","astRules.fixStarting":"\u6B63\u5728\u542F\u52A8\u884C\u5185 AI \u4FEE\u590D...","astRules.fixRefining":"\u6B63\u5728\u5FAE\u8C03\u884C\u5185 AI \u4FEE\u590D...","astRules.fixFailed":"\u884C\u5185 AI \u4FEE\u590D\u5931\u8D25\u3002"};var EN_MESSAGES={...EN_CORE_MESSAGES,...EN_PANELS_MESSAGES},ZH_MESSAGES={...ZH_CORE_MESSAGES,...ZH_PANELS_MESSAGES},PLUGIN_I18N_DICTIONARIES={en:EN_MESSAGES,zh:ZH_MESSAGES};function formatPluginMessage(locale,key,params){let template=PLUGIN_I18N_DICTIONARIES[locale][key]??EN_MESSAGES[key];return params?template.replace(/\{([a-zA-Z0-9_]+)\}/gu,(_match,name)=>params[name]!==void 0?String(params[name]):`{${name}}`):template}import{useCallback,useSyncExternalStore}from"react";function resolvePluginLocale(rawLang){return(rawLang??(typeof document<"u"?document.documentElement.lang:"")??"").trim().toLowerCase().startsWith("zh")?"zh":"en"}var localeListeners=new Set,currentLocale=resolvePluginLocale(),langObserver=null;function ensureLangObserver(){langObserver||typeof document>"u"||typeof MutationObserver>"u"||(currentLocale=resolvePluginLocale(),langObserver=new MutationObserver(()=>{let next=resolvePluginLocale();if(next!==currentLocale){currentLocale=next;for(let listener of localeListeners)try{listener()}catch{}}}),langObserver.observe(document.documentElement,{attributes:!0,attributeFilter:["lang"]}))}function subscribeLocale(listener){return ensureLangObserver(),localeListeners.add(listener),()=>{localeListeners.delete(listener),localeListeners.size===0&&langObserver&&(langObserver.disconnect(),langObserver=null)}}function getLocaleSnapshot(){return currentLocale}function usePluginI18n(){let locale=useSyncExternalStore(subscribeLocale,getLocaleSnapshot,()=>"en"),t=useCallback((key,params)=>formatPluginMessage(locale,key,params),[locale]);return{locale,t}}import{forwardRef as forwardRef2,createElement as createElement3}from"react";var toKebabCase=string=>string?.replace(/([a-z0-9])([A-Z])/g,"$1-$2").toLowerCase();function toLucideIconData(iconName,iconNode,aliases=[]){if(iconNode==null)throw new Error("[lucide]: iconNode is required when icon name is used");return{name:toKebabCase(iconName),size:24,node:iconNode,...aliases.length>0?{aliases}:{}}}var toCamelCase=string=>{let out="",upperNext=!1;for(let ch of string){if(ch==="-"||ch==="_"||ch<=" "){upperNext=out.length>0;continue}out.length===0?out+=ch.toLowerCase():out+=upperNext?ch.toUpperCase():ch,upperNext=!1}return out};var toPascalCase=string=>{let camelCase=toCamelCase(string);return camelCase.charAt(0).toUpperCase()+camelCase.slice(1)};import{forwardRef,createElement as createElement2}from"react";var mergeClasses=(...classes)=>{let tokens=new Set;for(let cls of classes)if(typeof cls=="string")for(let token of cls.split(/\s+/))token&&tokens.add(token);return[...tokens].join(" ")};var defaultAttributes={xmlns:"http://www.w3.org/2000/svg",width:24,height:24,viewBox:"0 0 24 24",fill:"none",stroke:"currentColor","stroke-width":2,"stroke-linecap":"round","stroke-linejoin":"round"};function isDefined(value){return value!=null}function buildLucideIconNode(icon,params={}){let attributeNames=params.attributeNames??{},getAttributeName=attributeName=>attributeNames[attributeName]??attributeName,viewBoxWidth=icon.size??icon.width??defaultAttributes.width,viewBoxHeight=icon.size??icon.height??defaultAttributes.height,aliasClassNames=icon.aliases?.filter(alias=>typeof alias=="string"&&alias.trim()!=="").map(alias=>`lucide-${alias}`)??[],iconClassNames=[...icon.name?[`lucide-${icon.name}`]:[],...aliasClassNames],classNamesFromClassName=params.className?.split(" ").filter(Boolean)??[],className=params.includeDefaultClasses===!1?mergeClasses(...classNamesFromClassName):mergeClasses("lucide",...iconClassNames,...classNamesFromClassName),calculatedStrokeWidth=params.absoluteStrokeWidth?Number(params.strokeWidth??defaultAttributes["stroke-width"])*Number(icon.size??icon.width??defaultAttributes.width)/Number(params.size??params.width??defaultAttributes.width):params.strokeWidth??defaultAttributes["stroke-width"];return["svg",{...Object.entries(defaultAttributes).reduce((attrs,[attrName,value])=>(attrs[getAttributeName(attrName)]=value,attrs),{}),..."color"in params&&params.color&&{[getAttributeName("stroke")]:params.color},..."size"in params&&isDefined(params.size)&&{[getAttributeName("width")]:params.size,[getAttributeName("height")]:params.size},..."width"in params&&isDefined(params.width)&&{[getAttributeName("width")]:params.width},..."height"in params&&isDefined(params.height)&&{[getAttributeName("height")]:params.height},[getAttributeName("stroke-width")]:calculatedStrokeWidth,...className&&{[getAttributeName("class")]:className},[getAttributeName("viewBox")]:`0 0 ${viewBoxWidth} ${viewBoxHeight}`,...params.hasA11yProp===!1?{[getAttributeName("aria-hidden")]:"true"}:{},..."attributes"in params&&params.attributes},icon.node.map(child=>{let[name,attrs,children]=child,nextAttrs=params.nonScalingStroke?{[getAttributeName("vector-effect")]:"non-scaling-stroke",...attrs}:attrs;return children?[name,nextAttrs,children]:[name,nextAttrs]})]}function buildLucideIconForReact(icon,params={}){return buildLucideIconNode(icon,{...params,attributeNames:{...params.attributeNames,class:"className","stroke-width":"strokeWidth","stroke-linecap":"strokeLinecap","stroke-linejoin":"strokeLinejoin","vector-effect":"vectorEffect"}})}var hasA11yProp=props=>{if(props==null||typeof props!="object")return!1;for(let prop in props)if(Object.prototype.hasOwnProperty.call(props,prop)&&(prop.startsWith("aria-")||prop==="role"||prop==="title")&&props[prop]!=null)return!0;return!1};import{createContext,useContext,useMemo,createElement}from"react";var LucideContext=createContext({});var useLucideContext=()=>useContext(LucideContext);var Icon=forwardRef(({color,size,width,height,strokeWidth,absoluteStrokeWidth,nonScalingStroke,className="",children,iconNode=[],icon={node:iconNode,aliases:[],size:24},...rest},ref)=>{let{size:contextSize=24,strokeWidth:contextStrokeWidth=2,absoluteStrokeWidth:contextAbsoluteStrokeWidth=!1,nonScalingStroke:contextNonScalingStroke=!1,color:contextColor="currentColor",className:contextClass=""}=useLucideContext()??{},hasAccessibleProp=!!children||hasA11yProp(rest),[name,svgAttributes,builtIconNode=[]]=buildLucideIconForReact(icon,{color:color??contextColor,width:width??size??contextSize,height:height??size??contextSize,strokeWidth:strokeWidth??contextStrokeWidth,absoluteStrokeWidth:absoluteStrokeWidth??contextAbsoluteStrokeWidth,nonScalingStroke:nonScalingStroke??contextNonScalingStroke,className:mergeClasses(contextClass,className),hasA11yProp:hasAccessibleProp,attributes:rest});return createElement2(name,{ref,...svgAttributes},[...builtIconNode.map(([tag,attrs])=>createElement2(tag,attrs)),...Array.isArray(children)?children:[children]])});function createLucideIcon(iconDataOrName,iconNode=[],aliases=[]){let iconData=typeof iconDataOrName=="string"?toLucideIconData(iconDataOrName,iconNode,aliases):iconDataOrName,Component=forwardRef2(({className,...props},ref)=>createElement3(Icon,{ref,icon:iconData,className,...props}));return iconData.name&&(Component.displayName=toPascalCase(iconData.name)),Component}var __iconData={name:"arrow-down-0-1",size:24,node:[["path",{d:"m3 16 4 4 4-4",key:"1co6wj"}],["path",{d:"M7 20V4",key:"1yoxec"}],["rect",{x:"15",y:"4",width:"4",height:"6",ry:"2",key:"1bwicg"}],["path",{d:"M17 20v-6h-2",key:"1qp1so"}],["path",{d:"M15 20h4",key:"1j968p"}]],aliases:["arrow-down-01"]};__iconData.node;var ArrowDown01=createLucideIcon(__iconData);var __iconData2={name:"arrow-down-a-z",size:24,node:[["path",{d:"m3 16 4 4 4-4",key:"1co6wj"}],["path",{d:"M7 20V4",key:"1yoxec"}],["path",{d:"M20 8h-5",key:"1vsyxs"}],["path",{d:"M15 10V6.5a2.5 2.5 0 0 1 5 0V10",key:"ag13bf"}],["path",{d:"M15 14h5l-5 6h5",key:"ur5jdg"}]],aliases:["arrow-down-az"]};__iconData2.node;var ArrowDownAZ=createLucideIcon(__iconData2);var __iconData3={name:"arrow-down",size:24,node:[["path",{d:"M12 5v14",key:"s699le"}],["path",{d:"m19 12-7 7-7-7",key:"1idqje"}]]};__iconData3.node;var ArrowDown=createLucideIcon(__iconData3);var __iconData4={name:"arrow-left-right",size:24,node:[["path",{d:"M8 3 4 7l4 4",key:"9rb6wj"}],["path",{d:"M4 7h16",key:"6tx8e3"}],["path",{d:"m16 21 4-4-4-4",key:"siv7j2"}],["path",{d:"M20 17H4",key:"h6l3hr"}]]};__iconData4.node;var ArrowLeftRight=createLucideIcon(__iconData4);var __iconData5={name:"arrow-left",size:24,node:[["path",{d:"m12 19-7-7 7-7",key:"1l729n"}],["path",{d:"M19 12H5",key:"x3x0zl"}]]};__iconData5.node;var ArrowLeft=createLucideIcon(__iconData5);var __iconData6={name:"arrow-right",size:24,node:[["path",{d:"M5 12h14",key:"1ays0h"}],["path",{d:"m12 5 7 7-7 7",key:"xquz4c"}]]};__iconData6.node;var ArrowRight=createLucideIcon(__iconData6);var __iconData7={name:"arrow-up-down",size:24,node:[["path",{d:"m21 16-4 4-4-4",key:"f6ql7i"}],["path",{d:"M17 20V4",key:"1ejh1v"}],["path",{d:"m3 8 4-4 4 4",key:"11wl7u"}],["path",{d:"M7 4v16",key:"1glfcx"}]]};__iconData7.node;var ArrowUpDown=createLucideIcon(__iconData7);var __iconData8={name:"check",size:24,node:[["path",{d:"M20 6 9 17l-5-5",key:"1gmf2c"}]]};__iconData8.node;var Check=createLucideIcon(__iconData8);var __iconData9={name:"chevron-down",size:24,node:[["path",{d:"m6 9 6 6 6-6",key:"qrunsl"}]]};__iconData9.node;var ChevronDown=createLucideIcon(__iconData9);var __iconData10={name:"chevron-right",size:24,node:[["path",{d:"m9 18 6-6-6-6",key:"mthhwq"}]]};__iconData10.node;var ChevronRight=createLucideIcon(__iconData10);var __iconData11={name:"chevron-up",size:24,node:[["path",{d:"m18 15-6-6-6 6",key:"153udz"}]]};__iconData11.node;var ChevronUp=createLucideIcon(__iconData11);var __iconData12={name:"chevrons-down-up",size:24,node:[["path",{d:"m7 20 5-5 5 5",key:"13a0gw"}],["path",{d:"m7 4 5 5 5-5",key:"1kwcof"}]]};__iconData12.node;var ChevronsDownUp=createLucideIcon(__iconData12);var __iconData13={name:"chevrons-up-down",size:24,node:[["path",{d:"m7 15 5 5 5-5",key:"1hf1tw"}],["path",{d:"m7 9 5-5 5 5",key:"sgt6xg"}]]};__iconData13.node;var ChevronsUpDown=createLucideIcon(__iconData13);var __iconData14={name:"circle-check",size:24,node:[["circle",{cx:"12",cy:"12",r:"10",key:"1mglay"}],["path",{d:"m16 9-5.5 5.5L8 12",key:"xofnsj"}]],aliases:["check-circle-2"]};__iconData14.node;var CircleCheck=createLucideIcon(__iconData14);var __iconData15={name:"circle-exclamation-point",size:24,node:[["circle",{cx:"12",cy:"12",r:"10",key:"1mglay"}],["line",{x1:"12",x2:"12",y1:"8",y2:"12",key:"1pkeuh"}],["line",{x1:"12",x2:"12.01",y1:"16",y2:"16",key:"4dfq90"}]],aliases:["alert-circle","circle-alert"]};__iconData15.node;var CircleExclamationPoint=createLucideIcon(__iconData15);var __iconData16={name:"circle-x",size:24,node:[["circle",{cx:"12",cy:"12",r:"10",key:"1mglay"}],["path",{d:"m15 9-6 6",key:"1uzhvr"}],["path",{d:"m9 9 6 6",key:"z0biqf"}]],aliases:["x-circle"]};__iconData16.node;var CircleX=createLucideIcon(__iconData16);var __iconData17={name:"clipboard-paste",size:24,node:[["path",{d:"M11 14h10",key:"1w8e9d"}],["path",{d:"M16 4h2a2 2 0 0 1 2 2v1.344",key:"1e62lh"}],["path",{d:"m17 18 4-4-4-4",key:"z2g111"}],["path",{d:"M8 4H6a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h12a2 2 0 0 0 1.793-1.113",key:"bjbb7m"}],["rect",{x:"8",y:"2",width:"8",height:"4",rx:"1",key:"ublpy"}]]};__iconData17.node;var ClipboardPaste=createLucideIcon(__iconData17);var __iconData18={name:"code-xml",size:24,node:[["path",{d:"m18 16 4-4-4-4",key:"1inbqp"}],["path",{d:"m6 8-4 4 4 4",key:"15zrgr"}],["path",{d:"m14.5 4-5 16",key:"e7oirm"}]],aliases:["code-2"]};__iconData18.node;var CodeXml=createLucideIcon(__iconData18);var __iconData19={name:"columns-2",size:24,node:[["rect",{width:"18",height:"18",x:"3",y:"3",rx:"2",key:"afitv7"}],["path",{d:"M12 3v18",key:"108xh3"}]],aliases:["columns"]};__iconData19.node;var Columns2=createLucideIcon(__iconData19);var __iconData20={name:"copy-plus",size:24,node:[["line",{x1:"15",x2:"15",y1:"12",y2:"18",key:"1p7wdc"}],["line",{x1:"12",x2:"18",y1:"15",y2:"15",key:"1nscbv"}],["rect",{width:"14",height:"14",x:"8",y:"8",rx:"2",ry:"2",key:"17jyea"}],["path",{d:"M4 16c-1.1 0-2-.9-2-2V4c0-1.1.9-2 2-2h10c1.1 0 2 .9 2 2",key:"zix9uf"}]]};__iconData20.node;var CopyPlus=createLucideIcon(__iconData20);var __iconData21={name:"copy",size:24,node:[["rect",{width:"14",height:"14",x:"8",y:"8",rx:"2",ry:"2",key:"17jyea"}],["path",{d:"M4 16c-1.1 0-2-.9-2-2V4c0-1.1.9-2 2-2h10c1.1 0 2 .9 2 2",key:"zix9uf"}]]};__iconData21.node;var Copy=createLucideIcon(__iconData21);var __iconData22={name:"corner-down-right",size:24,node:[["path",{d:"m15 10 5 5-5 5",key:"qqa56n"}],["path",{d:"M4 4v7a4 4 0 0 0 4 4h12",key:"z08zvw"}]]};__iconData22.node;var CornerDownRight=createLucideIcon(__iconData22);var __iconData23={name:"crosshair",size:24,node:[["circle",{cx:"12",cy:"12",r:"10",key:"1mglay"}],["line",{x1:"22",x2:"18",y1:"12",y2:"12",key:"l9bcsi"}],["line",{x1:"6",x2:"2",y1:"12",y2:"12",key:"13hhkx"}],["line",{x1:"12",x2:"12",y1:"6",y2:"2",key:"10w3f3"}],["line",{x1:"12",x2:"12",y1:"22",y2:"18",key:"15g9kq"}]]};__iconData23.node;var Crosshair=createLucideIcon(__iconData23);var __iconData24={name:"ellipsis",size:24,node:[["circle",{cx:"12",cy:"12",r:"1",key:"41hilf"}],["circle",{cx:"19",cy:"12",r:"1",key:"1wjl8i"}],["circle",{cx:"5",cy:"12",r:"1",key:"1pcz8c"}]],aliases:["more-horizontal"]};__iconData24.node;var Ellipsis=createLucideIcon(__iconData24);var __iconData25={name:"eraser",size:24,node:[["path",{d:"M21 21H8a2 2 0 0 1-1.42-.587l-3.994-3.999a2 2 0 0 1 0-2.828l10-10a2 2 0 0 1 2.829 0l5.999 6a2 2 0 0 1 0 2.828L12.834 21",key:"g5wo59"}],["path",{d:"m5.082 11.09 8.828 8.828",key:"1wx5vj"}]]};__iconData25.node;var Eraser=createLucideIcon(__iconData25);var __iconData26={name:"external-link",size:24,node:[["path",{d:"M15 3h6v6",key:"1q9fwt"}],["path",{d:"M10 14 21 3",key:"gplh6r"}],["path",{d:"M18 13v6a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h6",key:"a6xqqp"}]]};__iconData26.node;var ExternalLink=createLucideIcon(__iconData26);var __iconData27={name:"eye",size:24,node:[["path",{d:"M2.062 12.348a1 1 0 0 1 0-.696 10.75 10.75 0 0 1 19.876 0 1 1 0 0 1 0 .696 10.75 10.75 0 0 1-19.876 0",key:"1nclc0"}],["circle",{cx:"12",cy:"12",r:"3",key:"1v7zrd"}]]};__iconData27.node;var Eye=createLucideIcon(__iconData27);var __iconData28={name:"file-code-corner",size:24,node:[["path",{d:"M4 12.15V4a2 2 0 0 1 2-2h8a2.4 2.4 0 0 1 1.706.706l3.588 3.588A2.4 2.4 0 0 1 20 8v12a2 2 0 0 1-2 2h-3.35",key:"1wthlu"}],["path",{d:"M14 2v5a1 1 0 0 0 1 1h5",key:"wfsgrz"}],["path",{d:"m5 16-3 3 3 3",key:"331omg"}],["path",{d:"m9 22 3-3-3-3",key:"lsp7cz"}]],aliases:["file-code-2"]};__iconData28.node;var FileCodeCorner=createLucideIcon(__iconData28);var __iconData29={name:"file-code",size:24,node:[["path",{d:"M6 22a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h8a2.4 2.4 0 0 1 1.704.706l3.588 3.588A2.4 2.4 0 0 1 20 8v12a2 2 0 0 1-2 2z",key:"1oefj6"}],["path",{d:"M14 2v5a1 1 0 0 0 1 1h5",key:"wfsgrz"}],["path",{d:"M10 12.5 8 15l2 2.5",key:"1tg20x"}],["path",{d:"m14 12.5 2 2.5-2 2.5",key:"yinavb"}]]};__iconData29.node;var FileCode=createLucideIcon(__iconData29);var __iconData30={name:"file-diff",size:24,node:[["path",{d:"M6 22a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h8a2.4 2.4 0 0 1 1.704.706l3.588 3.588A2.4 2.4 0 0 1 20 8v12a2 2 0 0 1-2 2z",key:"1oefj6"}],["path",{d:"M9 10h6",key:"9gxzsh"}],["path",{d:"M12 13V7",key:"h0r20n"}],["path",{d:"M9 17h6",key:"r8uit2"}]]};__iconData30.node;var FileDiff=createLucideIcon(__iconData30);var __iconData31={name:"file-plus-corner",size:24,node:[["path",{d:"M11.35 22H6a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h8a2.4 2.4 0 0 1 1.706.706l3.588 3.588A2.4 2.4 0 0 1 20 8v5.35",key:"17jvcc"}],["path",{d:"M14 2v5a1 1 0 0 0 1 1h5",key:"wfsgrz"}],["path",{d:"M14 19h6",key:"bvotb8"}],["path",{d:"M17 16v6",key:"18yu1i"}]],aliases:["file-plus-2"]};__iconData31.node;var FilePlusCorner=createLucideIcon(__iconData31);var __iconData32={name:"file-type",size:24,node:[["path",{d:"M6 22a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h8a2.4 2.4 0 0 1 1.704.706l3.588 3.588A2.4 2.4 0 0 1 20 8v12a2 2 0 0 1-2 2z",key:"1oefj6"}],["path",{d:"M14 2v5a1 1 0 0 0 1 1h5",key:"wfsgrz"}],["path",{d:"M11 18h2",key:"12mj7e"}],["path",{d:"M12 12v6",key:"3ahymv"}],["path",{d:"M9 13v-.5a.5.5 0 0 1 .5-.5h5a.5.5 0 0 1 .5.5v.5",key:"qbrxap"}]]};__iconData32.node;var FileType=createLucideIcon(__iconData32);var __iconData33={name:"folder-git-2",size:24,node:[["path",{d:"M18 19a5 5 0 0 1-5-5v8",key:"sz5oeg"}],["path",{d:"M9 20H4a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h3.9a2 2 0 0 1 1.69.9l.81 1.2a2 2 0 0 0 1.67.9H20a2 2 0 0 1 2 2v5",key:"1w6njk"}],["circle",{cx:"13",cy:"12",r:"2",key:"1j92g6"}],["circle",{cx:"20",cy:"19",r:"2",key:"1obnsp"}]]};__iconData33.node;var FolderGit2=createLucideIcon(__iconData33);var __iconData34={name:"folder-open",size:24,node:[["path",{d:"m6 14 1.5-2.9A2 2 0 0 1 9.24 10H20a2 2 0 0 1 1.94 2.5l-1.54 6a2 2 0 0 1-1.95 1.5H4a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h3.9a2 2 0 0 1 1.69.9l.81 1.2a2 2 0 0 0 1.67.9H18a2 2 0 0 1 2 2v2",key:"usdka0"}]]};__iconData34.node;var FolderOpen=createLucideIcon(__iconData34);var __iconData35={name:"folder-plus",size:24,node:[["path",{d:"M12 10v6",key:"1bos4e"}],["path",{d:"M9 13h6",key:"1uhe8q"}],["path",{d:"M20 20a2 2 0 0 0 2-2V8a2 2 0 0 0-2-2h-7.9a2 2 0 0 1-1.69-.9L9.6 3.9A2 2 0 0 0 7.93 3H4a2 2 0 0 0-2 2v13a2 2 0 0 0 2 2Z",key:"1kt360"}]]};__iconData35.node;var FolderPlus=createLucideIcon(__iconData35);var __iconData36={name:"folder-search",size:24,node:[["path",{d:"M10.7 20H4a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h3.9a2 2 0 0 1 1.69.9l.81 1.2a2 2 0 0 0 1.67.9H20a2 2 0 0 1 2 2v4.1",key:"1bw5m7"}],["path",{d:"m21 21-1.9-1.9",key:"1g2n9r"}],["circle",{cx:"17",cy:"17",r:"3",key:"18b49y"}]]};__iconData36.node;var FolderSearch=createLucideIcon(__iconData36);var __iconData37={name:"folder",size:24,node:[["path",{d:"M20 20a2 2 0 0 0 2-2V8a2 2 0 0 0-2-2h-7.9a2 2 0 0 1-1.69-.9L9.6 3.9A2 2 0 0 0 7.93 3H4a2 2 0 0 0-2 2v13a2 2 0 0 0 2 2Z",key:"1kt360"}]]};__iconData37.node;var Folder=createLucideIcon(__iconData37);var __iconData38={name:"funnel",size:24,node:[["path",{d:"M10 20a1 1 0 0 0 .553.895l2 1A1 1 0 0 0 14 21v-7a2 2 0 0 1 .517-1.341L21.74 4.67A1 1 0 0 0 21 3H3a1 1 0 0 0-.742 1.67l7.225 7.989A2 2 0 0 1 10 14z",key:"sc7q7i"}]],aliases:["filter"]};__iconData38.node;var Funnel=createLucideIcon(__iconData38);var __iconData39={name:"git-branch",size:24,node:[["path",{d:"M15 6a9 9 0 0 0-9 9V3",key:"1cii5b"}],["circle",{cx:"18",cy:"6",r:"3",key:"1h7g24"}],["circle",{cx:"6",cy:"18",r:"3",key:"fqmcym"}]]};__iconData39.node;var GitBranch=createLucideIcon(__iconData39);var __iconData40={name:"git-commit-horizontal",size:24,node:[["circle",{cx:"12",cy:"12",r:"3",key:"1v7zrd"}],["line",{x1:"3",x2:"9",y1:"12",y2:"12",key:"1dyftd"}],["line",{x1:"15",x2:"21",y1:"12",y2:"12",key:"oup4p8"}]],aliases:["git-commit"]};__iconData40.node;var GitCommitHorizontal=createLucideIcon(__iconData40);var __iconData41={name:"info",size:24,node:[["circle",{cx:"12",cy:"12",r:"10",key:"1mglay"}],["path",{d:"M12 16v-4",key:"1dtifu"}],["path",{d:"M12 8h.01",key:"e9boi3"}]]};__iconData41.node;var Info=createLucideIcon(__iconData41);var __iconData42={name:"keyboard",size:24,node:[["path",{d:"M10 8h.01",key:"1r9ogq"}],["path",{d:"M12 12h.01",key:"1mp3jc"}],["path",{d:"M14 8h.01",key:"1primd"}],["path",{d:"M16 12h.01",key:"1l6xoz"}],["path",{d:"M18 8h.01",key:"emo2bl"}],["path",{d:"M6 8h.01",key:"x9i8wu"}],["path",{d:"M7 16h10",key:"wp8him"}],["path",{d:"M8 12h.01",key:"czm47f"}],["rect",{width:"20",height:"16",x:"2",y:"4",rx:"2",key:"18n3k1"}]]};__iconData42.node;var Keyboard=createLucideIcon(__iconData42);var __iconData43={name:"layers",size:24,node:[["path",{d:"M12.83 2.18a2 2 0 0 0-1.66 0L2.6 6.08a1 1 0 0 0 0 1.83l8.58 3.91a2 2 0 0 0 1.66 0l8.58-3.9a1 1 0 0 0 0-1.83z",key:"zw3jo"}],["path",{d:"M2 12a1 1 0 0 0 .58.91l8.6 3.91a2 2 0 0 0 1.65 0l8.58-3.9A1 1 0 0 0 22 12",key:"1wduqc"}],["path",{d:"M2 17a1 1 0 0 0 .58.91l8.6 3.91a2 2 0 0 0 1.65 0l8.58-3.9A1 1 0 0 0 22 17",key:"kqbvx6"}]],aliases:["layers-3"]};__iconData43.node;var Layers=createLucideIcon(__iconData43);var __iconData44={name:"layout-template",size:24,node:[["rect",{width:"18",height:"7",x:"3",y:"3",rx:"1",key:"f1a2em"}],["rect",{width:"9",height:"7",x:"3",y:"14",rx:"1",key:"jqznyg"}],["rect",{width:"5",height:"7",x:"16",y:"14",rx:"1",key:"q5h2i8"}]]};__iconData44.node;var LayoutTemplate=createLucideIcon(__iconData44);var __iconData45={name:"link-2-off",size:24,node:[["path",{d:"M9 17H7A5 5 0 0 1 7 7",key:"10o201"}],["path",{d:"M15 7h2a5 5 0 0 1 4 8",key:"1d3206"}],["line",{x1:"8",x2:"12",y1:"12",y2:"12",key:"rvw6j4"}],["line",{x1:"2",x2:"22",y1:"2",y2:"22",key:"a6p6uj"}]]};__iconData45.node;var Link2Off=createLucideIcon(__iconData45);var __iconData46={name:"link-2",size:24,node:[["path",{d:"M9 17H7A5 5 0 0 1 7 7h2",key:"8i5ue5"}],["path",{d:"M15 7h2a5 5 0 1 1 0 10h-2",key:"1b9ql8"}],["line",{x1:"8",x2:"16",y1:"12",y2:"12",key:"1jonct"}]]};__iconData46.node;var Link2=createLucideIcon(__iconData46);var __iconData47={name:"list-tree",size:24,node:[["path",{d:"M8 5h13",key:"1pao27"}],["path",{d:"M13 12h8",key:"h98zly"}],["path",{d:"M13 19h8",key:"c3s6r1"}],["path",{d:"M3 10a2 2 0 0 0 2 2h3",key:"1npucw"}],["path",{d:"M3 5v12a2 2 0 0 0 2 2h3",key:"x1gjn2"}]]};__iconData47.node;var ListTree=createLucideIcon(__iconData47);var __iconData48={name:"loader-circle",size:24,node:[["path",{d:"M21 12a9 9 0 1 1-6.219-8.56",key:"13zald"}]],aliases:["loader-2"]};__iconData48.node;var LoaderCircle=createLucideIcon(__iconData48);var __iconData49={name:"lock",size:24,node:[["rect",{width:"18",height:"11",x:"3",y:"11",rx:"2",ry:"2",key:"1w4ew1"}],["path",{d:"M7 11V7a5 5 0 0 1 10 0v4",key:"fwvmzm"}]]};__iconData49.node;var Lock=createLucideIcon(__iconData49);var __iconData50={name:"message-square-plus",size:24,node:[["path",{d:"M22 17a2 2 0 0 1-2 2H6.828a2 2 0 0 0-1.414.586l-2.202 2.202A.71.71 0 0 1 2 21.286V5a2 2 0 0 1 2-2h16a2 2 0 0 1 2 2z",key:"18887p"}],["path",{d:"M12 8v6",key:"1ib9pf"}],["path",{d:"M9 11h6",key:"1fldmi"}]]};__iconData50.node;var MessageSquarePlus=createLucideIcon(__iconData50);var __iconData51={name:"network",size:24,node:[["rect",{x:"16",y:"16",width:"6",height:"6",rx:"1",key:"4q2zg0"}],["rect",{x:"2",y:"16",width:"6",height:"6",rx:"1",key:"8cvhb9"}],["rect",{x:"9",y:"2",width:"6",height:"6",rx:"1",key:"1egb70"}],["path",{d:"M5 16v-3a1 1 0 0 1 1-1h12a1 1 0 0 1 1 1v3",key:"1jsf9p"}],["path",{d:"M12 12V8",key:"2874zd"}]]};__iconData51.node;var Network=createLucideIcon(__iconData51);var __iconData52={name:"pencil",size:24,node:[["path",{d:"M21.174 6.812a1 1 0 0 0-3.986-3.987L3.842 16.174a2 2 0 0 0-.5.83l-1.321 4.352a.5.5 0 0 0 .623.622l4.353-1.32a2 2 0 0 0 .83-.497z",key:"1a8usu"}],["path",{d:"m15 5 4 4",key:"1mk7zo"}]]};__iconData52.node;var Pencil=createLucideIcon(__iconData52);var __iconData53={name:"pin",size:24,node:[["path",{d:"M12 17v5",key:"bb1du9"}],["path",{d:"M9 10.76a2 2 0 0 1-1.11 1.79l-1.78.9A2 2 0 0 0 5 15.24V16a1 1 0 0 0 1 1h12a1 1 0 0 0 1-1v-.76a2 2 0 0 0-1.11-1.79l-1.78-.9A2 2 0 0 1 15 10.76V7a1 1 0 0 1 1-1 2 2 0 0 0 0-4H8a2 2 0 0 0 0 4 1 1 0 0 1 1 1z",key:"1nkz8b"}]]};__iconData53.node;var Pin=createLucideIcon(__iconData53);var __iconData54={name:"play",size:24,node:[["path",{d:"M5 5a2 2 0 0 1 3.008-1.728l11.997 6.998a2 2 0 0 1 .003 3.458l-12 7A2 2 0 0 1 5 19z",key:"10ikf1"}]]};__iconData54.node;var Play=createLucideIcon(__iconData54);var __iconData55={name:"refresh-cw",size:24,node:[["path",{d:"M3 12a9 9 0 0 1 9-9 9.75 9.75 0 0 1 6.74 2.74L21 8",key:"v9h5vc"}],["path",{d:"M21 3v5h-5",key:"1q7to0"}],["path",{d:"M21 12a9 9 0 0 1-9 9 9.75 9.75 0 0 1-6.74-2.74L3 16",key:"3uifl3"}],["path",{d:"M8 16H3v5",key:"1cv678"}]]};__iconData55.node;var RefreshCw=createLucideIcon(__iconData55);var __iconData56={name:"replace",size:24,node:[["path",{d:"M14 4a1 1 0 0 1 1-1",key:"dhj8ez"}],["path",{d:"M15 10a1 1 0 0 1-1-1",key:"1mnyi5"}],["path",{d:"M21 4a1 1 0 0 0-1-1",key:"sfs9ap"}],["path",{d:"M21 9a1 1 0 0 1-1 1",key:"mp6qeo"}],["path",{d:"m3 7 3 3 3-3",key:"x25e72"}],["path",{d:"M6 10V5a2 2 0 0 1 2-2h2",key:"15xut4"}],["rect",{x:"3",y:"14",width:"7",height:"7",rx:"1",key:"1bkyp8"}]]};__iconData56.node;var Replace=createLucideIcon(__iconData56);var __iconData57={name:"rotate-ccw-clock",size:24,node:[["path",{d:"M3 12a9 9 0 1 0 9-9 9.75 9.75 0 0 0-6.74 2.74L3 8",key:"1357e3"}],["path",{d:"M3 3v5h5",key:"1xhq8a"}],["path",{d:"M12 7v5l4 2",key:"1fdv2h"}]],aliases:["history"]};__iconData57.node;var RotateCcwClock=createLucideIcon(__iconData57);var __iconData58={name:"rows-2",size:24,node:[["rect",{width:"18",height:"18",x:"3",y:"3",rx:"2",key:"afitv7"}],["path",{d:"M3 12h18",key:"1i2n21"}]],aliases:["rows"]};__iconData58.node;var Rows2=createLucideIcon(__iconData58);var __iconData59={name:"save",size:24,node:[["path",{d:"M15.2 3a2 2 0 0 1 1.4.6l3.8 3.8a2 2 0 0 1 .6 1.4V19a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2z",key:"1c8476"}],["path",{d:"M17 21v-7a1 1 0 0 0-1-1H8a1 1 0 0 0-1 1v7",key:"1ydtos"}],["path",{d:"M7 3v4a1 1 0 0 0 1 1h7",key:"t51u73"}]]};__iconData59.node;var Save=createLucideIcon(__iconData59);var __iconData60={name:"scan-search",size:24,node:[["path",{d:"M3 7V5a2 2 0 0 1 2-2h2",key:"aa7l1z"}],["path",{d:"M17 3h2a2 2 0 0 1 2 2v2",key:"4qcy5o"}],["path",{d:"M21 17v2a2 2 0 0 1-2 2h-2",key:"6vwrx8"}],["path",{d:"M7 21H5a2 2 0 0 1-2-2v-2",key:"ioqczr"}],["circle",{cx:"12",cy:"12",r:"3",key:"1v7zrd"}],["path",{d:"m16 16-1.9-1.9",key:"1dq9hf"}]]};__iconData60.node;var ScanSearch=createLucideIcon(__iconData60);var __iconData61={name:"scissors",size:24,node:[["circle",{cx:"6",cy:"6",r:"3",key:"1lh9wr"}],["path",{d:"M8.12 8.12 12 12",key:"1alkpv"}],["path",{d:"M20 4 8.12 15.88",key:"xgtan2"}],["circle",{cx:"6",cy:"18",r:"3",key:"fqmcym"}],["path",{d:"M14.8 14.8 20 20",key:"ptml3r"}]]};__iconData61.node;var Scissors=createLucideIcon(__iconData61);var __iconData62={name:"search",size:24,node:[["path",{d:"m21 21-4.34-4.34",key:"14j7rj"}],["circle",{cx:"11",cy:"11",r:"8",key:"4ej97u"}]]};__iconData62.node;var Search=createLucideIcon(__iconData62);var __iconData63={name:"shield-plus",size:24,node:[["path",{d:"M20 13c0 5-3.5 7.5-7.66 8.95a1 1 0 0 1-.67-.01C7.5 20.5 4 18 4 13V6a1 1 0 0 1 1-1c2 0 4.5-1.2 6.24-2.72a1.17 1.17 0 0 1 1.52 0C14.51 3.81 17 5 19 5a1 1 0 0 1 1 1z",key:"oel41y"}],["path",{d:"M9 12h6",key:"1c52cq"}],["path",{d:"M12 9v6",key:"199k2o"}]]};__iconData63.node;var ShieldPlus=createLucideIcon(__iconData63);var __iconData64={name:"sliders-horizontal",size:24,node:[["path",{d:"M10 5H3",key:"1qgfaw"}],["path",{d:"M12 19H3",key:"yhmn1j"}],["path",{d:"M14 3v4",key:"1sua03"}],["path",{d:"M16 17v4",key:"1q0r14"}],["path",{d:"M21 12h-9",key:"1o4lsq"}],["path",{d:"M21 19h-5",key:"1rlt1p"}],["path",{d:"M21 5h-7",key:"1oszz2"}],["path",{d:"M8 10v4",key:"tgpxqk"}],["path",{d:"M8 12H3",key:"a7s4jb"}]]};__iconData64.node;var SlidersHorizontal=createLucideIcon(__iconData64);var __iconData65={name:"sparkles",size:24,node:[["path",{d:"M11.017 2.814a1 1 0 0 1 1.966 0l1.051 5.558a2 2 0 0 0 1.594 1.594l5.558 1.051a1 1 0 0 1 0 1.966l-5.558 1.051a2 2 0 0 0-1.594 1.594l-1.051 5.558a1 1 0 0 1-1.966 0l-1.051-5.558a2 2 0 0 0-1.594-1.594l-5.558-1.051a1 1 0 0 1 0-1.966l5.558-1.051a2 2 0 0 0 1.594-1.594z",key:"1s2grr"}],["path",{d:"M20 2v4",key:"1rf3ol"}],["path",{d:"M22 4h-4",key:"gwowj6"}],["circle",{cx:"4",cy:"20",r:"2",key:"6kqj1y"}]],aliases:["stars"]};__iconData65.node;var Sparkles=createLucideIcon(__iconData65);var __iconData66={name:"sticky-note",size:24,node:[["path",{d:"M21 9a2.4 2.4 0 0 0-.706-1.706l-3.588-3.588A2.4 2.4 0 0 0 15 3H5a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2z",key:"1dfntj"}],["path",{d:"M15 3v5a1 1 0 0 0 1 1h5",key:"6s6qgf"}]]};__iconData66.node;var StickyNote=createLucideIcon(__iconData66);var __iconData67={name:"terminal",size:24,node:[["path",{d:"M12 19h8",key:"baeox8"}],["path",{d:"m4 17 6-6-6-6",key:"1yngyt"}]]};__iconData67.node;var Terminal=createLucideIcon(__iconData67);var __iconData68={name:"text-search",size:24,node:[["path",{d:"M21 5H3",key:"1fi0y6"}],["path",{d:"M10 12H3",key:"1ulcyk"}],["path",{d:"M10 19H3",key:"108z41"}],["circle",{cx:"17",cy:"15",r:"3",key:"1upz2a"}],["path",{d:"m21 19-1.9-1.9",key:"dwi7p8"}]]};__iconData68.node;var TextSearch=createLucideIcon(__iconData68);var __iconData69={name:"text-wrap",size:24,node:[["path",{d:"m16 16-3 3 3 3",key:"117b85"}],["path",{d:"M3 12h14.5a1 1 0 0 1 0 7H13",key:"18xa6z"}],["path",{d:"M3 19h6",key:"1ygdsz"}],["path",{d:"M3 5h18",key:"1u36vt"}]],aliases:["wrap-text"]};__iconData69.node;var TextWrap=createLucideIcon(__iconData69);var __iconData70={name:"trash",size:24,node:[["path",{d:"M10 11v6",key:"nco0om"}],["path",{d:"M14 11v6",key:"outv1u"}],["path",{d:"M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6",key:"miytrc"}],["path",{d:"M3 6h18",key:"d0wm0j"}],["path",{d:"M8 6V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2",key:"e791ji"}]],aliases:["trash-2"]};__iconData70.node;var Trash=createLucideIcon(__iconData70);var __iconData71={name:"triangle-exclamation-point",size:24,node:[["path",{d:"m21.73 18-8-14a2 2 0 0 0-3.48 0l-8 14A2 2 0 0 0 4 21h16a2 2 0 0 0 1.73-3",key:"wmoenq"}],["path",{d:"M12 9v4",key:"juzpu7"}],["path",{d:"M12 17h.01",key:"p32p05"}]],aliases:["alert-triangle","triangle-alert"]};__iconData71.node;var TriangleExclamationPoint=createLucideIcon(__iconData71);var __iconData72={name:"wand-sparkles",size:24,node:[["path",{d:"m21.64 3.64-1.28-1.28a1.21 1.21 0 0 0-1.72 0L2.36 18.64a1.21 1.21 0 0 0 0 1.72l1.28 1.28a1.2 1.2 0 0 0 1.72 0L21.64 5.36a1.2 1.2 0 0 0 0-1.72",key:"ul74o6"}],["path",{d:"m14 7 3 3",key:"1r5n42"}],["path",{d:"M5 6v4",key:"ilb8ba"}],["path",{d:"M19 14v4",key:"blhpug"}],["path",{d:"M10 2v2",key:"7u0qdc"}],["path",{d:"M7 8H3",key:"zfb6yr"}],["path",{d:"M21 16h-4",key:"1cnmox"}],["path",{d:"M11 3H9",key:"1obp7u"}]],aliases:["wand-2"]};__iconData72.node;var WandSparkles=createLucideIcon(__iconData72);var __iconData73={name:"x",size:24,node:[["path",{d:"M18 6 6 18",key:"1bl5f8"}],["path",{d:"m6 6 12 12",key:"d8bk6v"}]]};__iconData73.node;var X=createLucideIcon(__iconData73);var CUSTOM_LSP_PRESETS=[{presetId:"terraform-ls",label:"Terraform (terraform-ls)",installHint:"brew install hashicorp/tap/terraform-ls",config:{id:"custom.terraform-ls",name:"Terraform LS",description:"HashiCorp Terraform language server",enabled:!0,languageId:"terraform",languageIdByExtension:{".tfvars":"terraform-vars"},extensions:[".tf",".tfvars"],filenames:[],command:"terraform-ls",args:["serve"],rootMarkers:[".terraform.lock.hcl","main.tf",".git"],requireRootMarker:!1}},{presetId:"tofu-ls",label:"OpenTofu (tofu-ls)",installHint:"brew install opentofu/tap/tofu-ls",config:{id:"custom.tofu-ls",name:"OpenTofu LS",description:"OpenTofu language server",enabled:!0,languageId:"opentofu",languageIdByExtension:{".tfvars":"opentofu-vars"},extensions:[".tf",".tfvars",".tofu"],filenames:[],command:"tofu-ls",args:["serve"],rootMarkers:[".terraform.lock.hcl","main.tf",".git"],requireRootMarker:!1}},{presetId:"ruby-lsp",label:"Ruby (ruby-lsp)",installHint:"gem install ruby-lsp",config:{id:"custom.ruby-lsp",name:"Ruby LSP",description:"Shopify Ruby Language Server",enabled:!0,languageId:"ruby",extensions:[".rb",".gemspec"],filenames:["Gemfile","Rakefile"],command:"ruby-lsp",args:[],rootMarkers:["Gemfile",".ruby-version",".git"],requireRootMarker:!1}},{presetId:"solargraph",label:"Ruby (solargraph)",installHint:"gem install solargraph",config:{id:"custom.solargraph",name:"Solargraph",description:"Ruby Solargraph language server",enabled:!0,languageId:"ruby",extensions:[".rb",".gemspec"],filenames:["Gemfile","Rakefile"],command:"solargraph",args:["stdio"],rootMarkers:["Gemfile",".solargraph.yml",".git"],requireRootMarker:!1}},{presetId:"phpactor",label:"PHP (phpactor)",installHint:"composer global require phpactor/phpactor",config:{id:"custom.phpactor",name:"Phpactor",description:"PHP refactoring and language server",enabled:!0,languageId:"php",extensions:[".php",".phtml"],filenames:[],command:"phpactor",args:["language-server"],rootMarkers:["composer.json",".git"],requireRootMarker:!1}},{presetId:"intelephense",label:"PHP (intelephense)",installHint:"npm i -g intelephense",config:{id:"custom.intelephense",name:"Intelephense",description:"PHP Intelephense language server",enabled:!0,languageId:"php",extensions:[".php",".phtml"],filenames:[],command:"intelephense",args:["--stdio"],rootMarkers:["composer.json",".git"],requireRootMarker:!1}},{presetId:"elixir-ls",label:"Elixir (elixir-ls)",installHint:"brew install elixir-ls",config:{id:"custom.elixir-ls",name:"ElixirLS",description:"Elixir language server",enabled:!0,languageId:"elixir",extensions:[".ex",".exs"],filenames:[],command:"elixir-ls",args:[],rootMarkers:["mix.exs",".git"],requireRootMarker:!1}},{presetId:"dart",label:"Dart / Flutter (dart language-server)",installHint:"Included with Dart / Flutter SDK",config:{id:"custom.dart",name:"Dart Language Server",description:"Official Dart / Flutter LSP",enabled:!0,languageId:"dart",extensions:[".dart"],filenames:[],command:"dart",args:["language-server","--protocol=lsp"],rootMarkers:["pubspec.yaml",".git"],requireRootMarker:!1}},{presetId:"sourcekit-lsp",label:"Swift (sourcekit-lsp)",installHint:"Included with Xcode / Swift toolchain",config:{id:"custom.sourcekit-lsp",name:"SourceKit-LSP",description:"Official Swift language server",enabled:!0,languageId:"swift",extensions:[".swift"],filenames:[],command:"sourcekit-lsp",args:[],rootMarkers:["Package.swift",".git"],requireRootMarker:!1}},{presetId:"metals",label:"Scala (metals)",installHint:"cs install metals",config:{id:"custom.metals",name:"Metals (Scala)",description:"Scala language server",enabled:!0,languageId:"scala",extensions:[".scala",".sc",".sbt"],filenames:[],command:"metals",args:[],rootMarkers:["build.sbt","build.sc",".git"],requireRootMarker:!1}},{presetId:"gleam",label:"Gleam (gleam lsp)",installHint:"brew install gleam",config:{id:"custom.gleam",name:"Gleam LSP",description:"Built-in Gleam language server",enabled:!0,languageId:"gleam",extensions:[".gleam"],filenames:[],command:"gleam",args:["lsp"],rootMarkers:["gleam.toml",".git"],requireRootMarker:!1}},{presetId:"nixd",label:"Nix (nixd)",installHint:"nix profile install nixpkgs#nixd",config:{id:"custom.nixd",name:"nixd",description:"Nix language server",enabled:!0,languageId:"nix",extensions:[".nix"],filenames:[],command:"nixd",args:[],rootMarkers:["flake.nix","default.nix",".git"],requireRootMarker:!1}},{presetId:"buf",label:"Protobuf (buf lsp)",installHint:"brew install bufbuild/buf/buf",config:{id:"custom.buf-lsp",name:"Buf Protobuf LSP",description:"Buf Protobuf language server",enabled:!0,languageId:"proto",extensions:[".proto"],filenames:[],command:"buf",args:["beta","lsp"],rootMarkers:["buf.yaml","buf.work.yaml",".git"],requireRootMarker:!1}},{presetId:"ocamllsp",label:"OCaml (ocamllsp)",installHint:"opam install ocaml-lsp-server",config:{id:"custom.ocamllsp",name:"OCaml LSP",description:"OCaml language server",enabled:!0,languageId:"ocaml",extensions:[".ml",".mli"],filenames:[],command:"ocamllsp",args:[],rootMarkers:["dune-project",".git"],requireRootMarker:!1}},{presetId:"tinymist",label:"Typst (tinymist)",installHint:"cargo install --locked tinymist-cli",config:{id:"custom.tinymist",name:"Tinymist (Typst)",description:"Typst language server",enabled:!0,languageId:"typst",extensions:[".typ"],filenames:[],command:"tinymist",args:["lsp"],rootMarkers:["typst.toml",".git"],requireRootMarker:!1}},{presetId:"deno",label:"Deno (deno lsp)",installHint:"brew install deno",config:{id:"custom.deno",name:"Deno LSP",description:"Deno TypeScript/JavaScript language server (only in Deno projects)",enabled:!0,languageId:"typescript",extensions:[".ts",".tsx",".js",".jsx"],filenames:[],command:"deno",args:["lsp"],rootMarkers:["deno.json","deno.jsonc"],requireRootMarker:!0}},{presetId:"ty",label:"Python (ty server)",installHint:"uv tool install ty",config:{id:"custom.ty",name:"ty (Astral Python)",description:"Astral ty fast Python type checker & LSP",enabled:!0,languageId:"python",extensions:[".py",".pyi"],filenames:[],command:"ty",args:["server"],rootMarkers:["pyproject.toml","ty.toml",".git"],requireRootMarker:!1}}];var BUILTIN_VIM_EXTENSIONS=[{id:"builtin.vim-relative-numbers",kind:"vim-extension",nameKey:"editorExtensions.items.vimRelativeNumbers.name",descriptionKey:"editorExtensions.items.vimRelativeNumbers.description",languages:["*"],defaultEnabled:!0,installable:!1},{id:"builtin.vim-folding",kind:"vim-extension",nameKey:"editorExtensions.items.vimFolding.name",descriptionKey:"editorExtensions.items.vimFolding.description",languages:["*"],defaultEnabled:!0,installable:!1},{id:"builtin.vim-comment",kind:"vim-extension",nameKey:"editorExtensions.items.vimComment.name",descriptionKey:"editorExtensions.items.vimComment.description",languages:["*"],defaultEnabled:!0,installable:!1},{id:"builtin.vim-clipboard",kind:"vim-extension",nameKey:"editorExtensions.items.vimClipboard.name",descriptionKey:"editorExtensions.items.vimClipboard.description",languages:["*"],defaultEnabled:!0,installable:!1,settingsSchema:[{key:"unnamedplus",type:"boolean",labelKey:"editorExtensions.settings.vimClipboardUnnamedplus.label",descriptionKey:"editorExtensions.settings.vimClipboardUnnamedplus.description",defaultValue:!1}]},{id:"builtin.vim-tab-navigation",kind:"vim-extension",nameKey:"editorExtensions.items.vimTabNavigation.name",descriptionKey:"editorExtensions.items.vimTabNavigation.description",languages:["*"],defaultEnabled:!0,installable:!1},{id:"builtin.vim-escape-clear-search",kind:"vim-extension",nameKey:"editorExtensions.items.vimEscapeClearSearch.name",descriptionKey:"editorExtensions.items.vimEscapeClearSearch.description",languages:["*"],defaultEnabled:!0,installable:!1},{id:"builtin.vim-insert-escape",kind:"vim-extension",nameKey:"editorExtensions.items.vimInsertEscape.name",descriptionKey:"editorExtensions.items.vimInsertEscape.description",languages:["*"],defaultEnabled:!1,installable:!1,settingsSchema:[{key:"sequence",type:"enum",labelKey:"editorExtensions.settings.vimInsertEscapeSequence.label",descriptionKey:"editorExtensions.settings.vimInsertEscapeSequence.description",defaultValue:"jk",enumValues:["jk","jj"]}]},{id:"builtin.vim-center-on-search",kind:"vim-extension",nameKey:"editorExtensions.items.vimCenterOnSearch.name",descriptionKey:"editorExtensions.items.vimCenterOnSearch.description",languages:["*"],defaultEnabled:!1,installable:!1},{id:"builtin.vim-move-and-indent",kind:"vim-extension",nameKey:"editorExtensions.items.vimMoveAndIndent.name",descriptionKey:"editorExtensions.items.vimMoveAndIndent.description",languages:["*"],defaultEnabled:!0,installable:!1},{id:"builtin.vim-diagnostic-nav",kind:"vim-extension",nameKey:"editorExtensions.items.vimDiagnosticNav.name",descriptionKey:"editorExtensions.items.vimDiagnosticNav.description",languages:["*"],defaultEnabled:!0,installable:!1},{id:"builtin.vim-cheatsheet",kind:"vim-extension",nameKey:"editorExtensions.items.vimCheatsheet.name",descriptionKey:"editorExtensions.items.vimCheatsheet.description",languages:["*"],defaultEnabled:!0,installable:!1}];var VIM_CHEATSHEET_CATEGORIES=[{id:"workbench",label:{zh:"\u6587\u4EF6\u4E0E\u5DE5\u4F5C\u53F0",en:"Files & Workbench"}},{id:"navigation",label:{zh:"\u4EE3\u7801\u5BFC\u822A\u4E0E LSP",en:"Navigation & LSP"}},{id:"viewport-folding",label:{zh:"\u89C6\u53E3\u4E0E\u4EE3\u7801\u6298\u53E0",en:"Viewport & Folding"}},{id:"editing",label:{zh:"\u7F16\u8F91\u4E0E\u526A\u8D34\u677F",en:"Editing & Clipboard"}}],CORE_NAME={zh:"Vim \u6838\u5FC3\u5185\u7F6E",en:"Vim Core"},STATIC_SEEDS=[{id:"core.ex.save",category:"workbench",keys:[":w",":wa"],mode:"Ex",title:{zh:"\u4FDD\u5B58\u5F53\u524D\u6587\u4EF6 / \u4FDD\u5B58\u5168\u90E8",en:"Save file / Save all"},description:{zh:"\u89E6\u53D1\u5F53\u524D\u7F16\u8F91\u5668\u4FDD\u5B58\u6216\u4FDD\u5B58\u6240\u6709\u5DF2\u4FEE\u6539\u6807\u7B7E\u9875",en:"Save active buffer or all dirty tabs"},extensionId:null,extensionName:CORE_NAME},{id:"core.ex.quit",category:"workbench",keys:[":q",":wq"],mode:"Ex",title:{zh:"\u5173\u95ED\u6807\u7B7E / \u4FDD\u5B58\u5E76\u5173\u95ED",en:"Close tab / Save & close"},description:{zh:"\u5173\u95ED\u5F53\u524D\u7F16\u8F91\u5668\u6807\u7B7E\u9875\uFF0C:wq \u4F1A\u5148\u7B49\u5F85\u4FDD\u5B58\u5B8C\u6210",en:"Close active tab; :wq waits for save first"},extensionId:null,extensionName:CORE_NAME},{id:"core.leader.files",category:"workbench",keys:["<Space>ff","<Space>fg","<Space>e"],mode:"Normal",title:{zh:"\u5FEB\u901F\u6253\u5F00 / \u5168\u5C40\u641C\u7D22 / \u6587\u4EF6\u6811",en:"Quick Open / Workspace Search / Explorer"},description:{zh:"Neovim Leader \u952E\u5FEB\u901F\u5524\u8D77\u5DE5\u4F5C\u53F0\u6587\u4EF6\u8DF3\u8F6C\u3001\u5168\u6587\u68C0\u7D22\u4E0E\u4FA7\u680F\u6587\u4EF6\u6811",en:"Leader shortcuts for Quick Open, global search, and file tree focus"},extensionId:null,extensionName:CORE_NAME},{id:"ext.tabNavigation",category:"workbench",keys:["gt","gT"],mode:"Normal",title:{zh:"\u5207\u6362\u4E0B\u4E00\u4E2A / \u4E0A\u4E00\u4E2A\u6807\u7B7E\u9875",en:"Next / Previous tab"},description:{zh:"\u5728\u5F53\u524D\u5DE5\u4F5C\u53F0\u5DF2\u6253\u5F00\u7684\u6587\u4EF6\u6807\u7B7E\u95F4\u5FAA\u73AF\u5207\u6362",en:"Cycle forward or backward across open editor tabs"},extensionId:"builtin.vim-tab-navigation",extensionName:{zh:"\u6807\u7B7E\u9875\u5207\u6362",en:"Tab Navigation"}},{id:"ext.cheatsheet",category:"workbench",keys:["g?","<Space>?"],mode:"Normal",title:{zh:"\u6253\u5F00 Vim \u5FEB\u6377\u952E\u5E2E\u52A9\u9762\u677F",en:"Open Vim keymap cheatsheet"},description:{zh:"\u67E5\u770B\u5F53\u524D\u5DF2\u542F\u7528 Vim \u6269\u5C55\u7684\u5206\u7C7B\u5FEB\u6377\u952E\u8BF4\u660E\u4E0E\u5B9E\u65F6\u641C\u7D22",en:"Inspect and search active Vim extension shortcuts by category"},extensionId:"builtin.vim-cheatsheet",extensionName:{zh:"Vim \u5FEB\u6377\u952E\u5E2E\u52A9\u9762\u677F",en:"Vim Cheatsheet"}},{id:"core.lsp.goto",category:"navigation",keys:["gd","gI","gy","gr"],mode:"Normal",title:{zh:"\u5B9A\u4E49 / \u5B9E\u73B0 / \u7C7B\u578B\u5B9A\u4E49 / \u5F15\u7528",en:"Definition / Implementation / Type / References"},description:{zh:"\u4F7F\u7528 LSP \u8DF3\u8F6C\u5230\u7B26\u53F7\u5B9A\u4E49\u3001\u63A5\u53E3\u5B9E\u73B0\u3001\u7C7B\u578B\u5B9A\u4E49\u6216\u67E5\u627E\u5168\u90E8\u5F15\u7528",en:"Jump via LSP to definition, implementation, type definition, or references"},extensionId:null,extensionName:CORE_NAME},{id:"core.lsp.hover",category:"navigation",keys:["K"],mode:"Normal",title:{zh:"\u67E5\u770B\u7B26\u53F7\u60AC\u505C\u6587\u6863",en:"Show symbol hover"},description:{zh:"\u5728\u5149\u6807\u5904\u5F39\u51FA\u7C7B\u578B\u7B7E\u540D\u4E0E\u6587\u6863\u8BF4\u660E",en:"Show hover signature and documentation at cursor"},extensionId:null,extensionName:CORE_NAME},{id:"core.history",category:"navigation",keys:["<C-o>","<C-i>"],mode:"Normal",title:{zh:"\u8DE8\u6587\u4EF6\u8DF3\u8F6C\u540E\u9000 / \u524D\u8FDB",en:"Jump back / forward"},description:{zh:"\u5728\u4EE3\u7801\u8DF3\u8F6C\u5386\u53F2\u4E2D\u56DE\u5230\u4E0A\u4E00\u4F4D\u7F6E\u6216\u524D\u8FDB\u5230\u4E0B\u4E00\u4F4D\u7F6E",en:"Navigate backward or forward across jump history"},extensionId:null,extensionName:CORE_NAME},{id:"ext.diagnosticNav",category:"navigation",keys:["[d","]d"],mode:"Normal",title:{zh:"\u4E0A\u4E00\u6761 / \u4E0B\u4E00\u6761\u8BCA\u65AD\u95EE\u9898",en:"Previous / Next diagnostic"},description:{zh:"\u5728\u5F53\u524D\u6587\u4EF6\u7684\u9519\u8BEF\u4E0E\u8B66\u544A\u6807\u8BB0\u95F4\u5FEB\u901F\u8DF3\u8F6C",en:"Jump to previous or next error/warning marker"},extensionId:"builtin.vim-diagnostic-nav",extensionName:{zh:"\u8BCA\u65AD\u8DF3\u8F6C",en:"Diagnostic Nav"}},{id:"core.viewport",category:"viewport-folding",keys:["zz","zt","zb"],mode:"Normal",title:{zh:"\u5149\u6807\u884C\u5C45\u4E2D / \u7F6E\u9876 / \u7F6E\u5E95",en:"Center / Top / Bottom cursor line"},description:{zh:"\u6EDA\u52A8\u89C6\u53E3\u5C06\u5F53\u524D\u5149\u6807\u6240\u5728\u884C\u5BF9\u9F50\u5230\u5C4F\u5E55\u4E2D\u592E\u3001\u9876\u90E8\u6216\u5E95\u90E8",en:"Scroll viewport to align current line to center, top, or bottom"},extensionId:null,extensionName:CORE_NAME},{id:"ext.folding.toggle",category:"viewport-folding",keys:["za","zc","zo"],mode:"Normal",title:{zh:"\u5207\u6362 / \u6298\u53E0 / \u5C55\u5F00\u5F53\u524D\u4EE3\u7801\u5757",en:"Toggle / Fold / Unfold block"},description:{zh:"\u63A7\u5236\u5149\u6807\u6240\u5728\u4EE3\u7801\u5757\u6216\u4F5C\u7528\u57DF\u7684\u6298\u53E0\u72B6\u6001",en:"Toggle, collapse, or expand the current code block"},extensionId:"builtin.vim-folding",extensionName:{zh:"\u4EE3\u7801\u6298\u53E0",en:"Code Folding"}},{id:"ext.folding.all",category:"viewport-folding",keys:["zC","zO","zM","zR"],mode:"Normal",title:{zh:"\u9012\u5F52\u6298\u53E0\u5C55\u5F00 / \u5168\u6587\u4EF6\u6298\u53E0\u5C55\u5F00",en:"Recursive / All fold & unfold"},description:{zh:"zC/zO \u9012\u5F52\u64CD\u4F5C\u5F53\u524D\u5757\u53CA\u5B50\u5757\uFF0CzM/zR \u6298\u53E0\u6216\u5C55\u5F00\u6574\u4E2A\u6587\u4EF6",en:"zC/zO act recursively; zM/zR fold or unfold the entire file"},extensionId:"builtin.vim-folding",extensionName:{zh:"\u4EE3\u7801\u6298\u53E0",en:"Code Folding"}},{id:"ext.relativeNumbers",category:"viewport-folding",keys:["5j","8k"],mode:"Normal",title:{zh:"\u6DF7\u5408\u76F8\u5BF9\u884C\u53F7\u8DF3\u8F6C\u8F85\u52A9",en:"Hybrid relative line numbers"},description:{zh:"\u5DE6\u4FA7\u884C\u53F7\u69FD\u663E\u793A\u5F53\u524D\u884C\u7EDD\u5BF9\u884C\u53F7\u4E0E\u4E0A\u4E0B\u884C\u76F8\u5BF9\u8DDD\u79BB\uFF0C\u914D\u5408\u6570\u5B57+j/k \u7CBE\u51C6\u8DF3\u8F6C",en:"Shows absolute line number on cursor line and relative distances elsewhere"},extensionId:"builtin.vim-relative-numbers",extensionName:{zh:"\u6DF7\u5408\u76F8\u5BF9\u884C\u53F7",en:"Relative Line Numbers"}},{id:"ext.centerOnSearch",category:"viewport-folding",keys:["n","N"],mode:"Normal",title:{zh:"\u641C\u7D22\u8DF3\u8F6C\u540E\u81EA\u52A8\u5C45\u4E2D",en:"Center viewport on search"},description:{zh:"\u6309 n / N \u8DF3\u8F6C\u5230\u4E0B\u4E00\u4E2A\u6216\u4E0A\u4E00\u4E2A\u641C\u7D22\u7ED3\u679C\u540E\u81EA\u52A8\u5C06\u5149\u6807\u884C\u5C45\u4E2D",en:"Automatically centers the cursor line after jumping with n or N"},extensionId:"builtin.vim-center-on-search",extensionName:{zh:"\u641C\u7D22\u8DF3\u8F6C\u81EA\u52A8\u5C45\u4E2D",en:"Center on Search"}},{id:"ext.comment",category:"editing",keys:["gcc","gc"],mode:"Normal",title:{zh:"\u5207\u6362\u884C\u6CE8\u91CA / \u9009\u533A\u6CE8\u91CA",en:"Toggle line / selection comment"},description:{zh:"Normal \u6A21\u5F0F\u6309 gcc \u6CE8\u91CA\u5F53\u524D\u884C\uFF0CVisual \u6A21\u5F0F\u9009\u4E2D\u540E\u6309 gc \u6279\u91CF\u6CE8\u91CA",en:"gcc toggles current line comment in Normal mode; gc comments selection in Visual mode"},extensionId:"builtin.vim-comment",extensionName:{zh:"\u4EE3\u7801\u6CE8\u91CA\u64CD\u4F5C\u7B26",en:"Comment Operator"}},{id:"ext.moveAndIndent",category:"editing",keys:["J","K",">","<"],mode:"Visual",title:{zh:"\u79FB\u52A8\u9009\u4E2D\u884C / \u8C03\u6574\u7F29\u8FDB",en:"Move selected lines / Indent"},description:{zh:"Visual \u6A21\u5F0F\u4E0B J/K \u5411\u4E0B\u6216\u5411\u4E0A\u79FB\u52A8\u9009\u4E2D\u884C\uFF0C>/< \u589E\u52A0\u6216\u51CF\u5C11\u7F29\u8FDB",en:"Move selected lines down/up with J/K and indent/outdent with >/< in Visual mode"},extensionId:"builtin.vim-move-and-indent",extensionName:{zh:"Visual \u79FB\u52A8\u884C\u4E0E\u7F29\u8FDB",en:"Visual Move & Indent"}},{id:"ext.escapeClearSearch",category:"editing",keys:["<Esc>"],mode:"Normal",title:{zh:"\u6E05\u9664\u641C\u7D22\u9AD8\u4EAE",en:"Clear search highlights"},description:{zh:"Normal \u6A21\u5F0F\u4E0B\u6309 Esc \u81EA\u52A8\u6267\u884C :nohlsearch \u6E05\u9664\u9AD8\u4EAE",en:"Pressing Esc in Normal mode clears active search highlights"},extensionId:"builtin.vim-escape-clear-search",extensionName:{zh:"Esc \u6E05\u9664\u641C\u7D22\u9AD8\u4EAE",en:"Esc Clears Search"}}];function buildActiveVimCheatsheet(snapshot,options){let includeDisabled=!!options?.includeDisabled,byId=new Map((snapshot?.items??[]).map(item=>[item.manifest.id,item])),manifestById=new Map(BUILTIN_VIM_EXTENSIONS.map(m=>[m.id,m])),isExtensionEnabled=id=>{let runtime=byId.get(id);return runtime?runtime.effectiveEnabled:manifestById.get(id)?.defaultEnabled??!0},getSetting=(id,key)=>byId.get(id)?.effectiveSettings?.[key],entries=STATIC_SEEDS.map(seed=>({...seed,enabled:seed.extensionId?isExtensionEnabled(seed.extensionId):!0})),clipboardEnabled=isExtensionEnabled("builtin.vim-clipboard"),unnamedplus=clipboardEnabled&&!!getSetting("builtin.vim-clipboard","unnamedplus");entries.push({id:"ext.clipboard",category:"editing",keys:unnamedplus?['"+y','"+p',"y / p"]:['"+y','"+p','"*y'],mode:"Normal",title:{zh:"\u7CFB\u7EDF\u526A\u8D34\u677F\u590D\u5236 / \u7C98\u8D34",en:"System clipboard yank / paste"},description:unnamedplus?{zh:'\u5DF2\u542F\u7528 unnamedplus\uFF1A\u5E38\u89C4 y/p \u4E0E "+ \u5BC4\u5B58\u5668\u5747\u76F4\u901A\u7CFB\u7EDF\u526A\u8D34\u677F',en:'unnamedplus active: standard y/p and "+ register sync directly with OS clipboard'}:{zh:'\u901A\u8FC7 "+ \u6216 "* \u5BC4\u5B58\u5668\u8BFB\u5199\u7CFB\u7EDF\u526A\u8D34\u677F\uFF08\u53EF\u5728\u6269\u5C55\u8BBE\u7F6E\u5F00\u542F unnamedplus\uFF09',en:'Read/write OS clipboard via "+ or "* registers (enable unnamedplus in settings)'},extensionId:"builtin.vim-clipboard",extensionName:{zh:"\u7CFB\u7EDF\u526A\u8D34\u677F\u5BC4\u5B58\u5668",en:"System Clipboard"},enabled:clipboardEnabled});let insertEscapeEnabled=isExtensionEnabled("builtin.vim-insert-escape"),seq=getSetting("builtin.vim-insert-escape","sequence")==="jj"?"jj":"jk";entries.push({id:"ext.insertEscape",category:"editing",keys:[seq],mode:"Insert",title:{zh:"\u63D2\u5165\u6A21\u5F0F\u53CC\u952E\u9000\u51FA",en:"Two-key Insert mode escape"},description:{zh:`\u5728 Insert \u6A21\u5F0F\u4E0B\u5FEB\u901F\u8FDE\u6309 ${seq} \u8FD4\u56DE Normal \u6A21\u5F0F`,en:`Press ${seq} quickly in Insert mode to return to Normal mode`},extensionId:"builtin.vim-insert-escape",extensionName:{zh:"\u63D2\u5165\u6A21\u5F0F\u53CC\u952E\u9000\u51FA",en:"Insert Escape Sequence"},enabled:insertEscapeEnabled});let totalExtensionCount=BUILTIN_VIM_EXTENSIONS.length,enabledExtensionCount=BUILTIN_VIM_EXTENSIONS.filter(ext=>isExtensionEnabled(ext.id)).length;return{categories:VIM_CHEATSHEET_CATEGORIES,entries:includeDisabled?entries:entries.filter(entry=>entry.enabled),enabledExtensionCount,totalExtensionCount}}function filterVimCheatsheetEntries(entries,filter){let category=filter.category??"all",q=(filter.query??"").trim().toLowerCase();return entries.filter(entry=>category!=="all"&&entry.category!==category?!1:q?[...entry.keys,entry.mode,entry.title.zh,entry.title.en,entry.description.zh,entry.description.en,entry.extensionName.zh,entry.extensionName.en].join(" ").toLowerCase().includes(q):!0)}var LANGUAGE_DESCRIPTORS=[{lspLanguageId:"typescript",monacoLanguageId:"typescript",extensions:[".ts",".mts",".cts"],aliases:["ts"],triggerCharacters:[".",'"',"'","`","/","@","<"],formattable:!0,backendLsp:!0},{lspLanguageId:"typescriptreact",monacoLanguageId:"typescript",extensions:[".tsx"],aliases:["tsx"],triggerCharacters:[".",'"',"'","`","/","@","<"],formattable:!0,backendLsp:!0},{lspLanguageId:"javascript",monacoLanguageId:"javascript",extensions:[".js",".mjs",".cjs"],aliases:["js"],triggerCharacters:[".",'"',"'","`","/","@","<"],formattable:!0,backendLsp:!0},{lspLanguageId:"javascriptreact",monacoLanguageId:"javascript",extensions:[".jsx"],aliases:["jsx"],triggerCharacters:[".",'"',"'","`","/","@","<"],formattable:!0,backendLsp:!0},{lspLanguageId:"html",monacoLanguageId:"html",extensions:[".html",".htm"],triggerCharacters:[".",":","-",'"',"'","/","<","@"," "],formattable:!0,backendLsp:!0},{lspLanguageId:"css",monacoLanguageId:"css",extensions:[".css"],triggerCharacters:[".",":","-",'"',"'","/","@"," "],formattable:!0,backendLsp:!0},{lspLanguageId:"scss",monacoLanguageId:"scss",extensions:[".scss"],triggerCharacters:[".",":","-",'"',"'","/","@","$"," "],formattable:!0,backendLsp:!0},{lspLanguageId:"less",monacoLanguageId:"less",extensions:[".less"],triggerCharacters:[".",":","-",'"',"'","/","@"," "],formattable:!0,backendLsp:!0},{lspLanguageId:"json",monacoLanguageId:"json",extensions:[".json"],triggerCharacters:['"',":",","],formattable:!0,backendLsp:!0},{lspLanguageId:"jsonc",monacoLanguageId:"json",extensions:[".jsonc"],triggerCharacters:['"',":",","],formattable:!0,backendLsp:!0},{lspLanguageId:"yaml",monacoLanguageId:"yaml",extensions:[".yml",".yaml"],aliases:["yml"],triggerCharacters:[":"," ","-","."],formattable:!0,backendLsp:!0},{lspLanguageId:"python",monacoLanguageId:"python",extensions:[".py",".pyi"],aliases:["py"],triggerCharacters:[".","@"],formattable:!0,backendLsp:!0},{lspLanguageId:"go",monacoLanguageId:"go",extensions:[".go"],aliases:["golang"],triggerCharacters:["."],formattable:!0,backendLsp:!0},{lspLanguageId:"rust",monacoLanguageId:"rust",extensions:[".rs"],aliases:["rs"],triggerCharacters:[".",":","<"],formattable:!0,backendLsp:!0},{lspLanguageId:"c",monacoLanguageId:"c",extensions:[".c",".h"],triggerCharacters:[".",">",":","/"],backendLsp:!0},{lspLanguageId:"cpp",monacoLanguageId:"cpp",extensions:[".cc",".cpp",".cxx",".hh",".hpp",".hxx"],aliases:["c++","cxx","cc"],triggerCharacters:[".",">",":","/"],backendLsp:!0},{lspLanguageId:"java",monacoLanguageId:"java",extensions:[".java"],triggerCharacters:[".","@","#"],backendLsp:!0},{lspLanguageId:"dockerfile",monacoLanguageId:"dockerfile",extensions:[".dockerfile"],filenames:["Dockerfile","Containerfile",".dockerfile"],filenamePrefixes:["Dockerfile.","Containerfile."],aliases:["docker"],shikiGrammar:"docker",triggerCharacters:[".","/","-","="],comments:{lineComment:"#"},backendLsp:!0},{lspLanguageId:"markdown",monacoLanguageId:"markdown",extensions:[".md",".mdx"],aliases:["md"],formattable:!0,backendLsp:!0},{lspLanguageId:"graphql",monacoLanguageId:"graphql",extensions:[".graphql",".gql"],aliases:["gql"],formattable:!0},{lspLanguageId:"shell",monacoLanguageId:"shell",extensions:[".sh",".bash",".zsh"],aliases:["sh","bash","zsh","shellscript"],shikiGrammar:"shellscript",formattable:!0,backendLsp:!0},{lspLanguageId:"toml",monacoLanguageId:"toml",extensions:[".toml"],formattable:!0,shikiFallback:!0,shikiGrammar:"toml",comments:{lineComment:"#"},brackets:[["[","]"],["{","}"]],backendLsp:!0},{lspLanguageId:"ini",monacoLanguageId:"ini",extensions:[".ini",".cfg",".cnf",".conf"],filenames:[".editorconfig",".gitconfig",".gitattributes",".npmrc",".yarnrc",".flake8",".pylintrc"],aliases:["cfg","conf","editorconfig"],shikiGrammar:"ini",comments:{lineComment:";"},brackets:[["[","]"]]},{lspLanguageId:"apache",monacoLanguageId:"apache",extensions:[".htaccess",".apacheconf"],filenames:["httpd.conf","apache2.conf",".htaccess"],filenameSuffixes:[".apache.conf",".httpd.conf"],aliases:["apacheconf","htaccess"],shikiFallback:!0,shikiGrammar:"apache",comments:{lineComment:"#"},brackets:[["<",">"]]},{lspLanguageId:"systemd",monacoLanguageId:"systemd",extensions:[".service",".timer",".socket",".mount",".automount",".target",".path",".slice",".scope"],aliases:["systemd-unit"],shikiFallback:!0,shikiGrammar:"systemd",comments:{lineComment:"#"},brackets:[["[","]"]]},{lspLanguageId:"nginx",monacoLanguageId:"nginx",extensions:[".nginx",".nginxconf"],filenames:["nginx.conf"],filenameSuffixes:[".nginx.conf"],aliases:["nginxconf"],shikiFallback:!0,shikiGrammar:"nginx",comments:{lineComment:"#"},brackets:[["{","}"],["(",")"]]},{lspLanguageId:"dotenv",monacoLanguageId:"dotenv",extensions:[".env"],filenames:[".env"],filenamePrefixes:[".env."],aliases:["env"],shikiFallback:!0,shikiGrammar:"dotenv",comments:{lineComment:"#"}},{lspLanguageId:"ignore",monacoLanguageId:"ignore",extensions:[".gitignore",".dockerignore",".npmignore",".ignore"],filenames:[".gitignore",".dockerignore",".npmignore",".eslintignore",".prettierignore",".hgignore",".cursorignore",".helmignore",".gcloudignore"],aliases:["gitignore","dockerignore","npmignore"],shikiFallback:!0,shikiGrammar:"shellscript",comments:{lineComment:"#"}},{lspLanguageId:"properties",monacoLanguageId:"properties",extensions:[".properties"],aliases:["prop"],shikiFallback:!0,shikiGrammar:"properties",comments:{lineComment:"#"}},{lspLanguageId:"ssh-config",monacoLanguageId:"ssh-config",extensions:[".sshconfig"],filenames:["ssh_config","sshd_config"],aliases:["ssh_config","sshconfig"],shikiFallback:!0,shikiGrammar:"ssh-config",comments:{lineComment:"#"}},{lspLanguageId:"caddyfile",monacoLanguageId:"caddyfile",extensions:[".caddyfile",".caddy"],filenames:["Caddyfile"],filenamePrefixes:["Caddyfile."],aliases:["caddy"],shikiFallback:!0,shikiGrammar:"nginx",comments:{lineComment:"#"},brackets:[["{","}"],["(",")"]]},{lspLanguageId:"makefile",monacoLanguageId:"makefile",extensions:[".mk",".mak"],filenames:["Makefile","GNUmakefile"],filenamePrefixes:["Makefile.","GNUmakefile."],aliases:["make"],shikiFallback:!0,shikiGrammar:"makefile",comments:{lineComment:"#"},brackets:[["(",")"],["{","}"]]},{lspLanguageId:"cmake",monacoLanguageId:"cmake",extensions:[".cmake"],filenames:["CMakeLists.txt"],comments:{lineComment:"#"},brackets:[["(",")"]]},{lspLanguageId:"zig",monacoLanguageId:"zig",extensions:[".zig",".zon"],triggerCharacters:[".","@"],shikiFallback:!0,shikiGrammar:"zig",comments:{lineComment:"//"},brackets:[["{","}"],["[","]"],["(",")"]],backendLsp:!0},{lspLanguageId:"prisma",monacoLanguageId:"prisma",extensions:[".prisma"],triggerCharacters:["@","."],shikiFallback:!0,shikiGrammar:"prisma",comments:{lineComment:"//"},brackets:[["{","}"],["[","]"],["(",")"]],backendLsp:!0},{lspLanguageId:"nix",monacoLanguageId:"nix",extensions:[".nix"],triggerCharacters:["."],shikiFallback:!0,shikiGrammar:"nix",comments:{lineComment:"#",blockComment:["/*","*/"]},brackets:[["{","}"],["[","]"],["(",")"]]},{lspLanguageId:"vue",monacoLanguageId:"vue",extensions:[".vue"],triggerCharacters:[".",'"',"'","/","<","@",":","#"],shikiFallback:!0,shikiGrammar:"vue",comments:{blockComment:["<!--","-->"]},brackets:[["{","}"],["[","]"],["(",")"],["<",">"]],backendLsp:!0,formattable:!0},{lspLanguageId:"svelte",monacoLanguageId:"svelte",extensions:[".svelte"],triggerCharacters:[".",'"',"'","/","<","@",":"],shikiFallback:!0,shikiGrammar:"svelte",comments:{blockComment:["<!--","-->"]},brackets:[["{","}"],["[","]"],["(",")"],["<",">"]],backendLsp:!0,formattable:!0},{lspLanguageId:"astro",monacoLanguageId:"astro",extensions:[".astro"],triggerCharacters:[".",'"',"'","/","<","@"],shikiFallback:!0,shikiGrammar:"astro",comments:{blockComment:["<!--","-->"]},brackets:[["{","}"],["[","]"],["(",")"],["<",">"]],formattable:!0},{lspLanguageId:"lua",monacoLanguageId:"lua",extensions:[".lua"],triggerCharacters:[".",":"],comments:{lineComment:"--",blockComment:["--[[","]]"]},brackets:[["{","}"],["[","]"],["(",")"]],backendLsp:!0},{lspLanguageId:"kotlin",monacoLanguageId:"kotlin",extensions:[".kt",".kts"],triggerCharacters:[".",":"],comments:{lineComment:"//",blockComment:["/*","*/"]},brackets:[["{","}"],["[","]"],["(",")"]],backendLsp:!0},{lspLanguageId:"gleam",monacoLanguageId:"gleam",extensions:[".gleam"],shikiFallback:!0,shikiGrammar:"gleam",comments:{lineComment:"//"},brackets:[["{","}"],["[","]"],["(",")"]]},{lspLanguageId:"ocaml",monacoLanguageId:"ocaml",extensions:[".ml",".mli"],shikiFallback:!0,shikiGrammar:"ocaml",comments:{blockComment:["(*","*)"]},brackets:[["{","}"],["[","]"],["(",")"]]},{lspLanguageId:"haskell",monacoLanguageId:"haskell",extensions:[".hs",".lhs"],shikiFallback:!0,shikiGrammar:"haskell",comments:{lineComment:"--",blockComment:["{-","-}"]},brackets:[["{","}"],["[","]"],["(",")"]]},{lspLanguageId:"erlang",monacoLanguageId:"erlang",extensions:[".erl",".hrl"],shikiFallback:!0,shikiGrammar:"erlang",comments:{lineComment:"%"},brackets:[["{","}"],["[","]"],["(",")"]]},{lspLanguageId:"nim",monacoLanguageId:"nim",extensions:[".nim",".nims",".nimble"],shikiFallback:!0,shikiGrammar:"nim",comments:{lineComment:"#",blockComment:["#[","]#"]},brackets:[["{","}"],["[","]"],["(",")"]]},{lspLanguageId:"crystal",monacoLanguageId:"crystal",extensions:[".cr"],shikiFallback:!0,shikiGrammar:"crystal",comments:{lineComment:"#"},brackets:[["{","}"],["[","]"],["(",")"]]},{lspLanguageId:"odin",monacoLanguageId:"odin",extensions:[".odin"],shikiFallback:!0,shikiGrammar:"odin",comments:{lineComment:"//",blockComment:["/*","*/"]},brackets:[["{","}"],["[","]"],["(",")"]]},{lspLanguageId:"d",monacoLanguageId:"d",extensions:[".d",".di"],shikiFallback:!0,shikiGrammar:"d",comments:{lineComment:"//",blockComment:["/*","*/"]},brackets:[["{","}"],["[","]"],["(",")"]]},{lspLanguageId:"move",monacoLanguageId:"move",extensions:[".move"],shikiFallback:!0,shikiGrammar:"move",comments:{lineComment:"//",blockComment:["/*","*/"]},brackets:[["{","}"],["[","]"],["(",")"]]},{lspLanguageId:"cairo",monacoLanguageId:"cairo",extensions:[".cairo"],shikiFallback:!0,shikiGrammar:"cairo",comments:{lineComment:"//"},brackets:[["{","}"],["[","]"],["(",")"]]},{lspLanguageId:"glsl",monacoLanguageId:"glsl",extensions:[".glsl",".vert",".frag",".geom",".comp"],shikiFallback:!0,shikiGrammar:"glsl",comments:{lineComment:"//",blockComment:["/*","*/"]},brackets:[["{","}"],["[","]"],["(",")"]]},{lspLanguageId:"hlsl",monacoLanguageId:"hlsl",extensions:[".hlsl",".hlsli",".fx"],shikiFallback:!0,shikiGrammar:"hlsl",comments:{lineComment:"//",blockComment:["/*","*/"]},brackets:[["{","}"],["[","]"],["(",")"]]},{lspLanguageId:"cmake",monacoLanguageId:"cmake",extensions:[".cmake"],filenames:["CMakeLists.txt"],shikiFallback:!0,shikiGrammar:"cmake",comments:{lineComment:"#"},brackets:[["(",")"]]},{lspLanguageId:"just",monacoLanguageId:"just",extensions:[".just"],filenames:["Justfile","justfile",".justfile"],shikiFallback:!0,shikiGrammar:"just",comments:{lineComment:"#"},brackets:[["{","}"],["[","]"],["(",")"]]},{lspLanguageId:"cue",monacoLanguageId:"cue",extensions:[".cue"],shikiFallback:!0,shikiGrammar:"cue",comments:{lineComment:"//"},brackets:[["{","}"],["[","]"],["(",")"]]},{lspLanguageId:"jsonnet",monacoLanguageId:"jsonnet",extensions:[".jsonnet",".libsonnet"],shikiFallback:!0,shikiGrammar:"jsonnet",comments:{lineComment:"//",blockComment:["/*","*/"]},brackets:[["{","}"],["[","]"],["(",")"]]},{lspLanguageId:"kdl",monacoLanguageId:"kdl",extensions:[".kdl"],shikiFallback:!0,shikiGrammar:"kdl",comments:{lineComment:"//",blockComment:["/*","*/"]},brackets:[["{","}"],["(",")"]]},{lspLanguageId:"starlark",monacoLanguageId:"starlark",extensions:[".bzl",".star"],filenames:["BUILD","BUILD.bazel","WORKSPACE","WORKSPACE.bazel","MODULE.bazel"],shikiFallback:!0,shikiGrammar:"python",comments:{lineComment:"#"},brackets:[["{","}"],["[","]"],["(",")"]]},{lspLanguageId:"groovy",monacoLanguageId:"groovy",extensions:[".groovy",".gradle",".gvy"],filenames:["Jenkinsfile"],shikiFallback:!0,shikiGrammar:"groovy",comments:{lineComment:"//",blockComment:["/*","*/"]},brackets:[["{","}"],["[","]"],["(",")"]]},{lspLanguageId:"fish",monacoLanguageId:"fish",extensions:[".fish"],shikiFallback:!0,shikiGrammar:"fish",comments:{lineComment:"#"},brackets:[["(",")"],["[","]"]]},{lspLanguageId:"nushell",monacoLanguageId:"nushell",extensions:[".nu"],aliases:["nu"],shikiFallback:!0,shikiGrammar:"nushell",comments:{lineComment:"#"},brackets:[["{","}"],["[","]"],["(",")"]]},{lspLanguageId:"typst",monacoLanguageId:"typst",extensions:[".typ"],shikiFallback:!0,shikiGrammar:"typst",comments:{lineComment:"//",blockComment:["/*","*/"]},brackets:[["{","}"],["[","]"],["(",")"]]},{lspLanguageId:"latex",monacoLanguageId:"latex",extensions:[".tex",".sty",".cls.tex"],aliases:["tex"],shikiFallback:!0,shikiGrammar:"latex",comments:{lineComment:"%"},brackets:[["{","}"],["[","]"],["(",")"]]},{lspLanguageId:"bibtex",monacoLanguageId:"bibtex",extensions:[".bib"],shikiFallback:!0,shikiGrammar:"bibtex",comments:{lineComment:"%"},brackets:[["{","}"],["(",")"]]},{lspLanguageId:"diff",monacoLanguageId:"diff",extensions:[".diff",".patch"],shikiFallback:!0,shikiGrammar:"diff"},{lspLanguageId:"csv",monacoLanguageId:"csv",extensions:[".csv"],shikiFallback:!0,shikiGrammar:"csv"},{lspLanguageId:"http",monacoLanguageId:"http",extensions:[".http",".rest"],shikiFallback:!0,shikiGrammar:"http",comments:{lineComment:"#"}},{lspLanguageId:"mermaid",monacoLanguageId:"mermaid",extensions:[".mmd",".mermaid"],shikiFallback:!0,shikiGrammar:"mermaid",comments:{lineComment:"%%"}}];var MONACO_BUILTIN_LANGUAGES=[{id:"abap",extensions:[".abap"]},{id:"aes",extensions:[".aes"]},{id:"apex",extensions:[".cls"]},{id:"azcli",extensions:[".azcli"]},{id:"bat",extensions:[".bat",".cmd"],aliases:["batch"]},{id:"bicep",extensions:[".bicep"]},{id:"cameligo",extensions:[".mligo"]},{id:"clojure",extensions:[".clj",".cljs",".cljc",".edn"]},{id:"coffeescript",extensions:[".coffee"],aliases:["coffee"]},{id:"csharp",extensions:[".cs",".csx",".cake"],aliases:["cs","c#"]},{id:"csp",extensions:[".csp"]},{id:"cypher",extensions:[".cypher",".cyp"]},{id:"dart",extensions:[".dart"]},{id:"ecl",extensions:[".ecl"]},{id:"elixir",extensions:[".ex",".exs"]},{id:"flow9",extensions:[".flow"]},{id:"freemarker2",extensions:[".ftl",".ftlh",".ftlx"]},{id:"fsharp",extensions:[".fs",".fsi",".fsx",".fsscript"],aliases:["fs","f#"]},{id:"graphql",extensions:[".graphql",".gql"]},{id:"handlebars",extensions:[".handlebars",".hbs"]},{id:"hcl",extensions:[".tf",".tfvars",".hcl"],aliases:["terraform"]},{id:"julia",extensions:[".jl"]},{id:"lexon",extensions:[".lex"]},{id:"liquid",extensions:[".liquid"]},{id:"m3",extensions:[".m3",".i3",".mg",".ig"]},{id:"mdx",extensions:[".mdx"]},{id:"mips",extensions:[".s"]},{id:"msdax",extensions:[".dax",".msdax"]},{id:"objective-c",extensions:[".m",".mm"],aliases:["objc"]},{id:"pascal",extensions:[".pas",".p"]},{id:"pascaligo",extensions:[".ligo"]},{id:"perl",extensions:[".pl",".pm"]},{id:"php",extensions:[".php",".php4",".php5",".phtml",".ctp"]},{id:"pla",extensions:[".pla"]},{id:"postiats",extensions:[".dats",".sats",".hats"]},{id:"powerquery",extensions:[".pq",".pqm"]},{id:"powershell",extensions:[".ps1",".psm1",".psd1"],aliases:["pwsh","ps1"]},{id:"proto",extensions:[".proto"],aliases:["protobuf"]},{id:"pug",extensions:[".jade",".pug"]},{id:"qsharp",extensions:[".qs"]},{id:"r",extensions:[".r",".rhistory",".rmd",".rprofile",".rt"]},{id:"razor",extensions:[".cshtml"]},{id:"redis",extensions:[".redis"]},{id:"restructuredtext",extensions:[".rst"],aliases:["rst"]},{id:"ruby",extensions:[".rb",".rbx",".rjs",".gemspec"],filenames:["Gemfile","Rakefile","Guardfile","Podfile","Vagrantfile","Fastfile"],aliases:["rb"]},{id:"sb",extensions:[".sb"]},{id:"scala",extensions:[".scala",".sc",".sbt"]},{id:"scheme",extensions:[".scm",".ss",".sch",".rkt"]},{id:"sol",extensions:[".sol"],aliases:["solidity"]},{id:"sparql",extensions:[".rq"]},{id:"sql",extensions:[".sql"]},{id:"st",extensions:[".st",".iecst",".iecplc"]},{id:"swift",extensions:[".swift"]},{id:"systemverilog",extensions:[".sv",".svh"],aliases:["sv"]},{id:"tcl",extensions:[".tcl"]},{id:"twig",extensions:[".twig"]},{id:"typespec",extensions:[".tsp"]},{id:"vb",extensions:[".vb"]},{id:"wgsl",extensions:[".wgsl"]},{id:"xml",extensions:[".xml",".xsd",".dtd",".ascx",".csproj",".plist",".props",".targets",".wxi",".wxl",".wxs",".xaml",".svg",".svgz",".opf",".xslt",".xsl"]}],MONACO_BUILTIN_LANGUAGE_IDS=MONACO_BUILTIN_LANGUAGES.map(entry=>entry.id),BUILTIN_EXT_TO_ID=new Map,BUILTIN_FILENAME_TO_ID=new Map,BUILTIN_ALIAS_TO_ID=new Map;for(let entry of MONACO_BUILTIN_LANGUAGES){BUILTIN_ALIAS_TO_ID.set(entry.id.toLowerCase(),entry.id);for(let alias of entry.aliases??[]){let key=alias.toLowerCase();BUILTIN_ALIAS_TO_ID.has(key)||BUILTIN_ALIAS_TO_ID.set(key,entry.id)}for(let ext of entry.extensions){let key=ext.toLowerCase();BUILTIN_EXT_TO_ID.has(key)||BUILTIN_EXT_TO_ID.set(key,entry.id)}for(let fn of entry.filenames??[]){let key=fn.toLowerCase();BUILTIN_FILENAME_TO_ID.has(key)||BUILTIN_FILENAME_TO_ID.set(key,entry.id)}}function resolveMonacoBuiltinAlias(language){return BUILTIN_ALIAS_TO_ID.get(language.trim().toLowerCase())??null}function resolveMonacoBuiltinLanguageId(basename2){let lower=basename2.trim().toLowerCase();if(!lower)return null;let byFilename=BUILTIN_FILENAME_TO_ID.get(lower);if(byFilename)return byFilename;let dotIdx=lower.lastIndexOf(".");return dotIdx>0?BUILTIN_EXT_TO_ID.get(lower.slice(dotIdx))??null:null}function collectExtensions(languageIds){let idSet=new Set(languageIds);return LANGUAGE_DESCRIPTORS.filter(d=>idSet.has(d.lspLanguageId)).flatMap(d=>d.extensions)}var TS_JS_LANGUAGE_IDS=["typescript","typescriptreact","javascript","javascriptreact"],PYTHON_LANGUAGE_IDS=["python"],GO_LANGUAGE_IDS=["go"],RUST_LANGUAGE_IDS=["rust"],HTML_LANGUAGE_IDS=["html"],CSS_LANGUAGE_IDS=["css","scss","less"],JSON_LANGUAGE_IDS=["json","jsonc"],YAML_LANGUAGE_IDS=["yaml"],CPP_LANGUAGE_IDS=["c","cpp"],JAVA_LANGUAGE_IDS=["java"],TS_JS_EXTENSIONS=collectExtensions(TS_JS_LANGUAGE_IDS),PYTHON_EXTENSIONS=collectExtensions(PYTHON_LANGUAGE_IDS),GO_EXTENSIONS=collectExtensions(GO_LANGUAGE_IDS),RUST_EXTENSIONS=collectExtensions(RUST_LANGUAGE_IDS),HTML_EXTENSIONS=collectExtensions(HTML_LANGUAGE_IDS),CSS_EXTENSIONS=collectExtensions(CSS_LANGUAGE_IDS),JSON_EXTENSIONS=collectExtensions(JSON_LANGUAGE_IDS),YAML_EXTENSIONS=collectExtensions(YAML_LANGUAGE_IDS),CPP_EXTENSIONS=collectExtensions(CPP_LANGUAGE_IDS),JAVA_EXTENSIONS=collectExtensions(JAVA_LANGUAGE_IDS),BACKEND_LSP_LANGUAGE_IDS=LANGUAGE_DESCRIPTORS.filter(d=>d.backendLsp).map(d=>d.lspLanguageId),MONACO_BACKEND_LSP_LANGUAGES=Array.from(new Set(LANGUAGE_DESCRIPTORS.filter(d=>d.backendLsp).map(d=>d.monacoLanguageId))),MONACO_FORMATTABLE_LANGUAGES=Array.from(new Set(LANGUAGE_DESCRIPTORS.filter(d=>d.formattable).map(d=>d.monacoLanguageId))),SHIKI_FALLBACK_LANGUAGES=Array.from(new Set(LANGUAGE_DESCRIPTORS.filter(d=>d.shikiFallback).map(d=>d.monacoLanguageId))),LSP_LANGUAGE_TO_MONACO=Object.fromEntries(LANGUAGE_DESCRIPTORS.map(d=>[d.lspLanguageId,d.monacoLanguageId])),MONACO_BACKEND_LSP_LANGUAGE_SET=new Set(MONACO_BACKEND_LSP_LANGUAGES),EXTENSION_TO_DESCRIPTOR=new Map,FILENAME_TO_DESCRIPTOR=new Map,FILENAME_SUFFIX_ENTRIES=[],FILENAME_PREFIX_ENTRIES=[],ALIAS_TO_MONACO=new Map,MONACO_TO_TRIGGERS=new Map,MONACO_TO_SHIKI_GRAMMAR=new Map;for(let descriptor of LANGUAGE_DESCRIPTORS){for(let ext of descriptor.extensions){let key=ext.toLowerCase();EXTENSION_TO_DESCRIPTOR.has(key)||EXTENSION_TO_DESCRIPTOR.set(key,descriptor)}for(let filename of descriptor.filenames??[]){let key=filename.toLowerCase();FILENAME_TO_DESCRIPTOR.has(key)||FILENAME_TO_DESCRIPTOR.set(key,descriptor)}for(let suffix of descriptor.filenameSuffixes??[])FILENAME_SUFFIX_ENTRIES.push([suffix.toLowerCase(),descriptor]);for(let prefix of descriptor.filenamePrefixes??[])FILENAME_PREFIX_ENTRIES.push([prefix.toLowerCase(),descriptor]);ALIAS_TO_MONACO.set(descriptor.lspLanguageId.toLowerCase(),descriptor.monacoLanguageId),ALIAS_TO_MONACO.set(descriptor.monacoLanguageId.toLowerCase(),descriptor.monacoLanguageId);for(let alias of descriptor.aliases??[]){let key=alias.toLowerCase();ALIAS_TO_MONACO.has(key)||ALIAS_TO_MONACO.set(key,descriptor.monacoLanguageId)}descriptor.triggerCharacters&&!MONACO_TO_TRIGGERS.has(descriptor.monacoLanguageId)&&MONACO_TO_TRIGGERS.set(descriptor.monacoLanguageId,descriptor.triggerCharacters);let grammarId=descriptor.shikiGrammar??(descriptor.shikiFallback?descriptor.monacoLanguageId:void 0),monacoKey=descriptor.monacoLanguageId.toLowerCase();grammarId&&!MONACO_TO_SHIKI_GRAMMAR.has(monacoKey)&&MONACO_TO_SHIKI_GRAMMAR.set(monacoKey,grammarId)}FILENAME_SUFFIX_ENTRIES.sort((a,b)=>b[0].length-a[0].length);FILENAME_PREFIX_ENTRIES.sort((a,b)=>b[0].length-a[0].length);function extractFileBasename(filePath){let normalized=filePath.trim(),slashIdx=Math.max(normalized.lastIndexOf("/"),normalized.lastIndexOf("\\"));return slashIdx>=0?normalized.slice(slashIdx+1):normalized}function extractLowerExtensionFromBasename(base){let dotIdx=base.lastIndexOf(".");return dotIdx<=0?"":base.slice(dotIdx).toLowerCase()}function normalizeLanguageAlias(language){let lower=language.trim().toLowerCase();return ALIAS_TO_MONACO.get(lower)??resolveMonacoBuiltinAlias(lower)??lower}function resolveFileAssociation(basename2,fileAssociations){if(!fileAssociations)return null;let lowerBase=basename2.toLowerCase(),ext=extractLowerExtensionFromBasename(basename2),suffixMatch=null;for(let[pattern,target]of Object.entries(fileAssociations)){let pat=pattern.trim().toLowerCase(),lang=target.trim();if(!(!pat||!lang)){if(pat===lowerBase)return normalizeLanguageAlias(lang);if(pat.startsWith("*.")){let suffix=pat.slice(1);lowerBase.length>suffix.length&&lowerBase.endsWith(suffix)&&(!suffixMatch||suffix.length>suffixMatch.len)&&(suffixMatch={len:suffix.length,lang})}else pat.startsWith(".")&&ext===pat&&(!suffixMatch||pat.length>suffixMatch.len)&&(suffixMatch={len:pat.length,lang})}}return suffixMatch?normalizeLanguageAlias(suffixMatch.lang):null}function resolveDynamicRuleLanguageId(filePath,dynamicRules){if(!dynamicRules||dynamicRules.length===0)return null;let base=extractFileBasename(filePath);if(!base)return null;let lowerBase=base.toLowerCase(),ext=extractLowerExtensionFromBasename(base);for(let rule of dynamicRules){if(rule.filenames?.some(fn=>fn.toLowerCase()===lowerBase))return ext&&rule.languageIdByExtension?.[ext]||rule.languageId;if(ext&&rule.extensions.some(item=>item.toLowerCase()===ext))return(rule.languageIdByExtension?Object.entries(rule.languageIdByExtension).find(([k])=>k.toLowerCase()===ext)?.[1]:void 0)??rule.languageId}return null}function resolveLanguageDescriptor(filePath){let base=extractFileBasename(filePath);if(!base)return null;let lowerBase=base.toLowerCase(),byFilename=FILENAME_TO_DESCRIPTOR.get(lowerBase);if(byFilename)return byFilename;for(let[suffix,descriptor]of FILENAME_SUFFIX_ENTRIES)if(lowerBase.length>suffix.length&&lowerBase.endsWith(suffix))return descriptor;let ext=extractLowerExtensionFromBasename(base);if(ext){let byExt=EXTENSION_TO_DESCRIPTOR.get(ext);if(byExt)return byExt}for(let[prefix,descriptor]of FILENAME_PREFIX_ENTRIES)if(lowerBase.length>prefix.length&&lowerBase.startsWith(prefix))return descriptor;return null}function resolveExtensionLanguageId(filePath,fallback,dynamicRules){if(filePath){let descriptor=resolveLanguageDescriptor(filePath);if(descriptor)return descriptor.lspLanguageId;let dynamic=resolveDynamicRuleLanguageId(filePath,dynamicRules);if(dynamic)return dynamic;let builtin=resolveMonacoBuiltinLanguageId(extractFileBasename(filePath));if(builtin)return builtin}return(fallback??"").trim().toLowerCase()||null}function resolveMonacoLanguageId(filePath,explicitLanguage,options){let lowerExplicit=(explicitLanguage??"").trim().toLowerCase();if(lowerExplicit&&lowerExplicit!=="text"&&lowerExplicit!=="plaintext")return normalizeLanguageAlias(lowerExplicit);if(filePath){let base=extractFileBasename(filePath);if(base){let associated=resolveFileAssociation(base,options?.fileAssociations);if(associated)return associated;let descriptor=resolveLanguageDescriptor(filePath);if(descriptor)return descriptor.monacoLanguageId;let builtin=resolveMonacoBuiltinLanguageId(base);if(builtin)return builtin;let dynamic=resolveDynamicRuleLanguageId(filePath,options?.dynamicRules);if(dynamic)return normalizeLanguageAlias(dynamic)}}return"plaintext"}function listAvailableLanguageIds(dynamicRules){let ids=new Set(["plaintext"]);for(let d of LANGUAGE_DESCRIPTORS)ids.add(d.monacoLanguageId);for(let id of MONACO_BUILTIN_LANGUAGE_IDS)ids.add(id);for(let r of dynamicRules??[])r.languageId.trim()&&ids.add(r.languageId.trim().toLowerCase());return Array.from(ids).sort()}var EMPTY_NAVIGATION_HISTORY={backStack:[],forwardStack:[]};function normalizePath(raw){return raw.trim().replace(/\\/gu,"/").replace(/^\/+/u,"")}function normalizeNavigationEntry(entry){if(!entry)return null;let path=normalizePath(entry.path);if(!path)return null;let line=Number.isFinite(entry.line)?Math.max(1,Math.trunc(entry.line)):1,column=Number.isFinite(entry.column)?Math.max(1,Math.trunc(entry.column)):1;return{path,line,column}}function isSameFileNearby(a,b,threshold=3){return a.path===b.path&&Math.abs(a.line-b.line)<=threshold}function pushToStack(stack,entry){let top=stack[stack.length-1];if(top&&isSameFileNearby(top,entry))return top.line===entry.line&&top.column===entry.column?stack:[...stack.slice(0,-1),entry];let next=[...stack,entry];return next.length>50?next.slice(next.length-50):next}function compactAdjacentEntries(stack){let result=[];for(let item of stack){let prev=result[result.length-1];prev&&isSameFileNearby(prev,item)?result[result.length-1]=item:result.push(item)}return result}function recordNavigationOrigin(state,origin,target){let normalizedOrigin=normalizeNavigationEntry(origin);if(!normalizedOrigin)return state;let normalizedTarget=normalizeNavigationEntry(target);if(normalizedTarget&&isSameFileNearby(normalizedOrigin,normalizedTarget))return state;let nextBack=pushToStack(state.backStack,normalizedOrigin);return nextBack===state.backStack&&state.forwardStack.length===0?state:{backStack:nextBack,forwardStack:[]}}function navigateBack(state,current){if(state.backStack.length===0)return{state,target:null};let target=state.backStack[state.backStack.length-1]??null;if(!target)return{state,target:null};let nextBack=state.backStack.slice(0,-1),normalizedCurrent=normalizeNavigationEntry(current),nextForward=normalizedCurrent&&!isSameFileNearby(normalizedCurrent,target)?pushToStack(state.forwardStack,normalizedCurrent):state.forwardStack;return{state:{backStack:nextBack,forwardStack:nextForward},target}}function navigateForward(state,current){if(state.forwardStack.length===0)return{state,target:null};let target=state.forwardStack[state.forwardStack.length-1]??null;if(!target)return{state,target:null};let nextForward=state.forwardStack.slice(0,-1),normalizedCurrent=normalizeNavigationEntry(current);return{state:{backStack:normalizedCurrent&&!isSameFileNearby(normalizedCurrent,target)?pushToStack(state.backStack,normalizedCurrent):state.backStack,forwardStack:nextForward},target}}function peekBackTarget(state){return state.backStack[state.backStack.length-1]??null}function peekForwardTarget(state){return state.forwardStack[state.forwardStack.length-1]??null}function matchesPathOrPrefix(candidatePath,targetPath){let candidate=normalizePath(candidatePath),target=normalizePath(targetPath);return!candidate||!target?!1:candidate===target||candidate.startsWith(`${target}/`)}function pruneNavigationPath(state,deletedPath){let norm=normalizePath(deletedPath);if(!norm)return state;let filteredBack=state.backStack.filter(item=>!matchesPathOrPrefix(item.path,norm)),filteredForward=state.forwardStack.filter(item=>!matchesPathOrPrefix(item.path,norm));return filteredBack.length===state.backStack.length&&filteredForward.length===state.forwardStack.length?state:{backStack:compactAdjacentEntries(filteredBack),forwardStack:compactAdjacentEntries(filteredForward)}}function remapNavigationPath(state,fromPath,toPath){let normFrom=normalizePath(fromPath),normTo=normalizePath(toPath);if(!normFrom||!normTo||normFrom===normTo)return state;let prefix=`${normFrom}/`,changed=!1,remapEntry=entry=>{let norm=normalizePath(entry.path);return norm===normFrom?(changed=!0,{...entry,path:normTo}):norm.startsWith(prefix)?(changed=!0,{...entry,path:`${normTo}/${norm.slice(prefix.length)}`}):entry},nextBack=state.backStack.map(remapEntry),nextForward=state.forwardStack.map(remapEntry);return changed?{backStack:compactAdjacentEntries(nextBack),forwardStack:compactAdjacentEntries(nextForward)}:state}function rollbackNavigationOrigin(state,direction,originPath){let normalized=normalizePath(originPath);if(!normalized)return state;if(direction==="back"){let top2=state.forwardStack[state.forwardStack.length-1];return!top2||top2.path!==normalized?state:{backStack:state.backStack,forwardStack:state.forwardStack.slice(0,-1)}}let top=state.backStack[state.backStack.length-1];return!top||top.path!==normalized?state:{backStack:state.backStack.slice(0,-1),forwardStack:state.forwardStack}}function projectScopeKey(projectId){return(typeof projectId=="string"?projectId.trim():"")||"__default__"}function createEditorNavigationHistoryStore(){let statesByProject=new Map,listeners=new Set,suppressDepth=0,getState=projectId=>statesByProject.get(projectScopeKey(projectId))??EMPTY_NAVIGATION_HISTORY,setState=(projectId,next)=>{let scope=projectScopeKey(projectId),prev=statesByProject.get(scope)??EMPTY_NAVIGATION_HISTORY;if(next!==prev){next.backStack.length===0&&next.forwardStack.length===0?statesByProject.delete(scope):statesByProject.set(scope,next);for(let listener of listeners)listener(scope,next)}};return{getState,peekBack:projectId=>peekBackTarget(getState(projectId)),peekForward:projectId=>peekForwardTarget(getState(projectId)),recordOrigin(projectId,origin,target){if(suppressDepth>0)return;let prev=getState(projectId),next=recordNavigationOrigin(prev,origin,target);setState(projectId,next)},goBack(projectId,current){let prev=getState(projectId),result=navigateBack(prev,current);return result.target?(setState(projectId,result.state),result.target):null},goForward(projectId,current){let prev=getState(projectId),result=navigateForward(prev,current);return result.target?(setState(projectId,result.state),result.target):null},prunePath(projectId,deletedPath){let prev=getState(projectId),next=pruneNavigationPath(prev,deletedPath);setState(projectId,next)},remapPath(projectId,fromPath,toPath){let prev=getState(projectId),next=remapNavigationPath(prev,fromPath,toPath);setState(projectId,next)},rollbackOrigin(projectId,direction,originPath){let prev=getState(projectId),next=rollbackNavigationOrigin(prev,direction,originPath);setState(projectId,next)},clear(projectId){setState(projectId,EMPTY_NAVIGATION_HISTORY)},isRecordingSuppressed:()=>suppressDepth>0,runWithoutRecording(fn){suppressDepth+=1;try{return fn()}finally{suppressDepth-=1}},subscribe(listener){return listeners.add(listener),()=>{listeners.delete(listener)}}}}function scopeKey(projectId){return projectId?`project:${projectId}`:"global"}var ProjectScopedStore=class{byScope=new Map;listeners=new Set;initialValue;constructor(initialValue){this.initialValue=initialValue}get(projectId){return this.byScope.get(scopeKey(projectId))??this.initialValue}update(projectId,updater){let scope=scopeKey(projectId),prev=this.byScope.get(scope)??this.initialValue,next=updater(prev);if(next===prev)return prev;this.byScope.set(scope,next);for(let listener of[...this.listeners])listener(scope,next);return next}subscribe(listener){return this.listeners.add(listener),()=>{this.listeners.delete(listener)}}clear(){this.byScope.clear(),this.listeners.clear()}};var PLUGIN_ID="community.code-explorer-ide",STYLE_ATTR="data-atelier-plugin",PINNED_STORAGE_KEY="pinned-files",OPEN_TABS_STORAGE_KEY="open-tabs",CODE_EDITOR_RESOURCE_KEY="code-editor";function inferLanguage(filePath){let lang=resolveMonacoLanguageId(filePath);return lang==="plaintext"?"text":lang}function fileAccentClass(name){let lower=String(name||"").toLowerCase();return lower.endsWith(".ts")||lower.endsWith(".tsx")||lower.endsWith(".mts")||lower.endsWith(".cts")?"ce-file-icon--ts":lower.endsWith(".js")||lower.endsWith(".mjs")||lower.endsWith(".jsx")||lower.endsWith(".cjs")?"ce-file-icon--js":lower.endsWith(".json")||lower.endsWith(".jsonc")?"ce-file-icon--json":lower.endsWith(".css")||lower.endsWith(".scss")?"ce-file-icon--css":lower.endsWith(".md")||lower.endsWith(".mdx")?"ce-file-icon--md":lower.endsWith(".py")||lower.endsWith(".pyi")?"ce-file-icon--py":lower.endsWith(".rs")?"ce-file-icon--rs":lower.endsWith(".go")?"ce-file-icon--go":"ce-file-icon--default"}function formatBytes(bytes){let n=Number(bytes||0);return!Number.isFinite(n)||n<=0?"0 B":n<1024?`${n} B`:n<1024*1024?`${(n/1024).toFixed(1)} KB`:`${(n/(1024*1024)).toFixed(1)} MB`}function gitStatusBadge(file){let idx=String(file.indexStatus??"").trim(),wt=String(file.workingTreeStatus??"").trim();return idx==="?"||wt==="?"?{code:"U",tone:"success"}:idx==="D"||wt==="D"?{code:"D",tone:"destructive"}:idx==="A"||wt==="A"?{code:"A",tone:"success"}:idx==="R"||wt==="R"?{code:"R",tone:"info"}:{code:"M",tone:"warning"}}function copyText(text){return typeof navigator<"u"&&navigator.clipboard?.writeText?navigator.clipboard.writeText(text):Promise.reject(new Error("Clipboard unavailable"))}function basename(filePath){let idx=filePath.lastIndexOf("/");return idx>=0?filePath.slice(idx+1):filePath}function resolvePlatformInstallHint(hints){if(!hints)return null;let ua=typeof navigator<"u"?(navigator.userAgent||"").toLowerCase():"";return ua.includes("win")?hints.windows??hints.macos??hints.linux??null:ua.includes("mac")?hints.macos??hints.linux??hints.windows??null:ua.includes("linux")?hints.linux??hints.macos??hints.windows??null:hints.macos??hints.linux??hints.windows??null}import{jsx}from"react/jsx-runtime";var registeredControls=null;function setCodeExplorerHostUi(sdk){registeredControls={Checkbox:sdk.ui.components.Checkbox,Textarea:sdk.ui.components.Textarea,Tooltip:sdk.ui.components.Tooltip}}function clearCodeExplorerHostUi(){registeredControls=null}function HostCheckbox(props){let Checkbox=registeredControls?.Checkbox;return Checkbox?jsx(Checkbox,{...props}):null}function HostTextarea(props){let Textarea=registeredControls?.Textarea;return Textarea?jsx(Textarea,{...props}):null}function HostTooltip(props){let Tooltip=registeredControls?.Tooltip;return Tooltip?jsx(Tooltip,{...props}):props.children}import{jsx as jsx2,jsxs}from"react/jsx-runtime";function BranchStatusBar({projectId,sdk,actions}){let{t}=usePluginI18n(),[branch,setBranch]=useState("HEAD"),[isGitRepo,setIsGitRepo]=useState(!0),[dirtyCount,setDirtyCount]=useState(0),[toolCalls,setToolCalls]=useState(0),[offline,setOffline]=useState(!1);useEffect(()=>{let alive=!0,refresh=async()=>{try{let status=await sdk.worker.call("git.status",{},{projectId});if(!alive)return;let repoAvailable=status?.isRepository!==!1;setIsGitRepo(repoAvailable),setBranch(repoAvailable?status?.branch||"HEAD":""),setDirtyCount(repoAvailable&&Array.isArray(status?.files)?status.files.length:0),setOffline(!1)}catch{alive&&setOffline(!0)}};refresh();let unsubEvent=null;return sdk.worker.onEvent(evt=>{if(!alive)return;let payload=evt?.payload;evt?.event==="workspace.activity"&&typeof payload?.recentToolCalls=="number"&&setToolCalls(payload.recentToolCalls),evt?.event==="run.completed"&&(typeof payload?.recentToolCalls=="number"&&setToolCalls(payload.recentToolCalls),refresh())},{projectId}).then(fn=>{alive?unsubEvent=fn:fn?.()}).catch(()=>{}),()=>{alive=!1,unsubEvent?.()}},[projectId,sdk]);let{diagnostics}=actions.useProjectDiagnostics(projectId),{totalErrors:diagErrors,totalWarnings:diagWarnings}=useMemo2(()=>aggregateDiagnosticsByTreePath(diagnostics),[diagnostics]);return jsxs("div",{"data-plugin-id":PLUGIN_ID,className:"ce-status-bar",children:[jsx2(HostTooltip,{content:t(!offline&&!isGitRepo?"status.noGitRepoTitle":"status.openGitDiff"),children:jsxs("button",{type:"button",className:"ce-btn",disabled:!offline&&!isGitRepo,onClick:()=>actions.openDiffSurface(""),children:[jsx2(GitBranch,{size:12,"aria-hidden":"true"}),jsx2("span",{className:"ce-status-branch",children:offline?t("status.offline"):isGitRepo?branch:t("status.noGitRepo")}),!offline&&isGitRepo&&jsx2("span",{className:dirtyCount>0?"ce-dot ce-dot--warning":"ce-dot ce-dot--success"}),!offline&&isGitRepo&&dirtyCount>0&&jsx2("span",{className:"ce-status-dirty",children:t("status.changed",{count:dirtyCount})})]})}),jsx2(HostTooltip,{content:t("status.lspDiagnosticsTitle",{errors:diagErrors,warnings:diagWarnings}),children:jsxs("span",{className:"ce-status-diag",children:[jsxs("span",{className:`ce-diag-count ${diagErrors>0?"ce-diag-count--error":""}`,children:[jsx2(CircleExclamationPoint,{size:11,"aria-hidden":"true"}),diagErrors]}),jsxs("span",{className:`ce-diag-count ${diagWarnings>0?"ce-diag-count--warning":""}`,children:[jsx2(TriangleExclamationPoint,{size:11,"aria-hidden":"true"}),diagWarnings]})]})}),jsx2(HostTooltip,{content:t("status.searchTitle"),children:jsxs("button",{type:"button",className:"ce-btn",onClick:actions.openSearchSurface,children:[jsx2(Search,{size:12,"aria-hidden":"true"}),t("status.search")]})}),toolCalls>0&&jsx2(HostTooltip,{content:t("status.toolsTitle"),children:jsxs("span",{className:"ce-status-tools",children:[jsx2(Sparkles,{size:11,"aria-hidden":"true"}),t("status.tools",{count:toolCalls})]})})]})}import{useCallback as useCallback13,useEffect as useEffect18,useMemo as useMemo10,useRef as useRef17,useState as useState16}from"react";import{useCallback as useCallback2,useEffect as useEffect3,useMemo as useMemo3,useRef as useRef2,useState as useState3}from"react";function isTransientExternalTabPath(filePath){return filePath.startsWith("@external/")}function normalizeTabPath(raw){return raw.replace(/\\/gu,"/").replace(/^\/+|\/+$/gu,"")}function matchesPathOrPrefix2(candidatePath,targetPath){let candidate=normalizeTabPath(candidatePath),target=normalizeTabPath(targetPath);return!candidate||!target?!1:candidate===target||candidate.startsWith(`${target}/`)}function getEditorTab(state,filePath){if(filePath)return state.tabs.find(t=>t.path===filePath)}function computeTabDisambiguation(paths){let byBase=new Map;for(let p of paths){let normalized=p.replace(/\\/g,"/"),parts=normalized.split("/").filter(Boolean),base=parts[parts.length-1]??normalized,list=byBase.get(base)??[];list.push(p),byBase.set(base,list)}let result=new Map;for(let group of byBase.values()){if(group.length<2)continue;let dirSegmentsByPath=group.map(p=>{let parts=p.replace(/\\/g,"/").split("/").filter(Boolean);return{path:p,dirs:parts.slice(0,-1)}});for(let item of dirSegmentsByPath){if(item.dirs.length===0)continue;let chosen=item.dirs[item.dirs.length-1]??"";for(let depth=1;depth<=item.dirs.length;depth+=1){let candidate=item.dirs.slice(item.dirs.length-depth).join("/"),collides=dirSegmentsByPath.some(other=>other.path!==item.path&&other.dirs.slice(Math.max(0,other.dirs.length-depth)).join("/")===candidate);if(chosen=candidate,!collides)break}chosen&&result.set(item.path,chosen)}}return result}function parsePersistedEditorTabs(raw){if(!raw||typeof raw!="object")return null;let candidate=raw;if(!Array.isArray(candidate.paths))return null;let paths=[],seen=new Set;for(let item of candidate.paths){if(typeof item!="string")continue;let trimmed=item.trim();if(!(!trimmed||isTransientExternalTabPath(trimmed)||seen.has(trimmed))&&(seen.add(trimmed),paths.push(trimmed),paths.length>=24))break}let rawActive=typeof candidate.activePath=="string"?candidate.activePath.trim():"",activePath=rawActive&&paths.includes(rawActive)?rawActive:paths[paths.length-1]??null;return{paths,activePath}}async function runSaveAllDirtyTabs(options){let savedCount=0,failedCount=0,firstFailedPath=null;for(let targetPath of options.dirtyPaths){if(options.getCurrentProjectId()!==options.startProjectId)return{abortedByProjectSwitch:!0,savedCount,failedCount,firstFailedPath};let latestTab=options.getLatestTab(targetPath);if(!latestTab||!latestTab.isDirty||options.isReadOnlyPath(latestTab.path))continue;if(await options.saveTab(latestTab.path,latestTab.draftContent)?savedCount+=1:(failedCount+=1,firstFailedPath||(firstFailedPath=latestTab.path)),options.getCurrentProjectId()!==options.startProjectId)return{abortedByProjectSwitch:!0,savedCount,failedCount,firstFailedPath}}return{abortedByProjectSwitch:options.getCurrentProjectId()!==options.startProjectId,savedCount,failedCount,firstFailedPath}}import{useEffect as useEffect2,useLayoutEffect,useRef,useState as useState2}from"react";import{createPortal}from"react-dom";import{Fragment,jsx as jsx3,jsxs as jsxs2}from"react/jsx-runtime";function TabContextMenu({contextMenu,tabs,pinnedPaths,hasAnyCleanTabs,onClose,onRestoreFocus,onRequestCloseTab,onCloseOtherTabs,onCloseTabsToRight,onCloseCleanTabs,onSplitRight,onSplitDown,onTogglePin,onRevealInExplorer,onRevealInFileManager,onCopyRelativePath,onCopyName}){let{t}=usePluginI18n(),contextMenuRef=useRef(null),[menuPos,setMenuPos]=useState2(null),portalRoot=typeof document<"u"?document.body:null;if(useEffect2(()=>{let targetPath=contextMenu.path,getItems=()=>Array.from(contextMenuRef.current?.querySelectorAll('[role="menuitem"]:not([disabled])')??[]),rafId=window.requestAnimationFrame(()=>{getItems()[0]?.focus({preventScroll:!0})}),onMouseDown=event=>{contextMenuRef.current&&!contextMenuRef.current.contains(event.target)&&onClose()},onKeyDown=event=>{if(event.key==="Escape"){event.stopPropagation(),onClose(),onRestoreFocus(targetPath);return}if(event.key==="ArrowDown"||event.key==="ArrowUp"||event.key==="Home"||event.key==="End"){let items=getItems();if(items.length===0)return;event.preventDefault(),event.stopPropagation();let activeIdx=items.indexOf(document.activeElement),nextIdx=0;event.key==="ArrowDown"?nextIdx=activeIdx>=0?(activeIdx+1)%items.length:0:event.key==="ArrowUp"?nextIdx=activeIdx>=0?(activeIdx-1+items.length)%items.length:items.length-1:event.key==="End"&&(nextIdx=items.length-1),items[nextIdx]?.focus({preventScroll:!0})}},onScroll=()=>onClose();return document.addEventListener("mousedown",onMouseDown),document.addEventListener("keydown",onKeyDown),window.addEventListener("resize",onScroll),()=>{window.cancelAnimationFrame(rafId),document.removeEventListener("mousedown",onMouseDown),document.removeEventListener("keydown",onKeyDown),window.removeEventListener("resize",onScroll)}},[contextMenu,onClose,onRestoreFocus]),useLayoutEffect(()=>{let el=contextMenuRef.current,pad=8,width=el?.offsetWidth||220,height=el?.offsetHeight||280,left=Math.max(pad,Math.min(contextMenu.x,window.innerWidth-width-pad)),top=Math.max(pad,Math.min(contextMenu.y,window.innerHeight-height-pad));setMenuPos({left,top})},[contextMenu]),!portalRoot)return null;let targetIdx=tabs.findIndex(item=>item.path===contextMenu.path),hasOthers=tabs.some(item=>item.path!==contextMenu.path&&!item.isDirty),hasRightClean=targetIdx>=0&&tabs.slice(targetIdx+1).some(item=>!item.isDirty),isExternal=contextMenu.path.startsWith("@external/"),isPinned=!!pinnedPaths?.includes(contextMenu.path);return createPortal(jsx3("div",{"data-plugin-id":PLUGIN_ID,className:"ce-portal-layer",children:jsxs2("div",{ref:contextMenuRef,role:"menu","aria-label":t("tabs.menuAria"),className:"ce-context-menu",style:{left:menuPos?.left??Math.max(8,Math.min(contextMenu.x,window.innerWidth-220)),top:menuPos?.top??Math.max(8,Math.min(contextMenu.y,window.innerHeight-280))},children:[jsxs2("button",{type:"button",role:"menuitem",className:"ce-context-item",onClick:()=>{onRequestCloseTab(contextMenu.path),onClose()},children:[jsx3(X,{size:13,"aria-hidden":"true"}),jsx3("span",{children:t("tabs.close")})]}),onCloseOtherTabs&&jsx3("button",{type:"button",role:"menuitem",className:"ce-context-item",disabled:!hasOthers,onClick:()=>{onCloseOtherTabs(contextMenu.path),onClose()},children:jsx3("span",{children:t("tabs.closeOthers")})}),onCloseTabsToRight&&jsx3("button",{type:"button",role:"menuitem",className:"ce-context-item",disabled:!hasRightClean,onClick:()=>{onCloseTabsToRight(contextMenu.path),onClose()},children:jsx3("span",{children:t("tabs.closeToRight")})}),onCloseCleanTabs&&jsx3("button",{type:"button",role:"menuitem",className:"ce-context-item",disabled:!hasAnyCleanTabs,onClick:()=>{onCloseCleanTabs(),onClose()},children:jsx3("span",{children:t("tabs.closeSaved")})}),(onSplitRight||onSplitDown)&&jsxs2(Fragment,{children:[jsx3("div",{className:"ce-context-sep",role:"separator"}),onSplitRight&&jsxs2("button",{type:"button",role:"menuitem",className:"ce-context-item",onClick:()=>{onSplitRight(contextMenu.path),onClose()},children:[jsx3(Columns2,{size:13,"aria-hidden":"true"}),jsx3("span",{children:t("tabs.splitRight")})]}),onSplitDown&&jsxs2("button",{type:"button",role:"menuitem",className:"ce-context-item",onClick:()=>{onSplitDown(contextMenu.path),onClose()},children:[jsx3(Rows2,{size:13,"aria-hidden":"true"}),jsx3("span",{children:t("tabs.splitDown")})]})]}),!isExternal&&(onTogglePin||onRevealInExplorer||onRevealInFileManager)&&jsxs2(Fragment,{children:[jsx3("div",{className:"ce-context-sep",role:"separator"}),onTogglePin&&jsxs2("button",{type:"button",role:"menuitem",className:"ce-context-item",onClick:()=>{onTogglePin(contextMenu.path),onClose()},children:[jsx3(Pin,{size:13,"aria-hidden":"true"}),jsx3("span",{children:t(isPinned?"tabs.unpin":"tabs.pin")})]}),onRevealInExplorer&&jsxs2("button",{type:"button",role:"menuitem",className:"ce-context-item",onClick:()=>{onRevealInExplorer(contextMenu.path),onClose()},children:[jsx3(Crosshair,{size:13,"aria-hidden":"true"}),jsx3("span",{children:t("tabs.revealInExplorer")})]}),onRevealInFileManager&&jsxs2("button",{type:"button",role:"menuitem",className:"ce-context-item",onClick:()=>{onRevealInFileManager(contextMenu.path),onClose()},children:[jsx3(FolderOpen,{size:13,"aria-hidden":"true"}),jsx3("span",{children:t("tabs.revealInFileManager")})]})]}),(onCopyRelativePath||onCopyName)&&jsxs2(Fragment,{children:[jsx3("div",{className:"ce-context-sep",role:"separator"}),onCopyRelativePath&&jsxs2("button",{type:"button",role:"menuitem",className:"ce-context-item",onClick:()=>{onCopyRelativePath(contextMenu.path),onClose()},children:[jsx3(Copy,{size:13,"aria-hidden":"true"}),jsx3("span",{children:t("tabs.copyRelativePath")})]}),onCopyName&&jsxs2("button",{type:"button",role:"menuitem",className:"ce-context-item",onClick:()=>{onCopyName(contextMenu.path),onClose()},children:[jsx3(FileType,{size:13,"aria-hidden":"true"}),jsx3("span",{children:t("tabs.copyName")})]})]})]})}),portalRoot)}import{jsx as jsx4,jsxs as jsxs3}from"react/jsx-runtime";var TAB_DRAG_MIME="application/x-atelier-editor-tab";function parseDraggedTab(event){let raw=event.dataTransfer.getData(TAB_DRAG_MIME);if(!raw)return null;try{let parsed=JSON.parse(raw);if(typeof parsed.groupId=="string"&&typeof parsed.path=="string"&&parsed.path)return{groupId:parsed.groupId,path:parsed.path}}catch{return null}return null}function TabItem({tab,tabIdx,active,isDropTarget,dirHint,diag,groupId,draggable,onRegisterRef,onSelect,onRequestClose,onDragOverTab,onDropTab,onContextMenu}){let name=basename(tab.path),isExternalReadOnly=tab.path.startsWith("@external/"),hasError=(diag?.errors??0)>0,hasWarning=!hasError&&(diag?.warnings??0)>0;return jsxs3("div",{role:"presentation",className:isDropTarget?"ce-editor-tab-wrap ce-editor-tab-wrap--drop-before":"ce-editor-tab-wrap","data-active":active||void 0,"data-dirty":tab.isDirty||void 0,draggable,onDragStart:e=>{draggable&&(e.dataTransfer.setData(TAB_DRAG_MIME,JSON.stringify({groupId,path:tab.path})),e.dataTransfer.effectAllowed="move")},onDragOver:e=>onDragOverTab(e,tabIdx),onDrop:e=>onDropTab(e,tabIdx),onContextMenu:e=>onContextMenu(e,tab.path),onMouseDown:e=>{e.button===1&&(e.preventDefault(),onRequestClose(tab.path))},children:[jsx4(HostTooltip,{content:tab.path,children:jsxs3("button",{ref:el=>onRegisterRef(tab.path,el),type:"button",role:"tab","aria-selected":active,tabIndex:active?0:-1,className:"ce-editor-tab",onClick:()=>onSelect(tab.path),children:[jsx4(FileCodeCorner,{size:12,className:`ce-file-icon ${fileAccentClass(name)}`,"aria-hidden":"true"}),isExternalReadOnly&&jsx4(Lock,{size:11,className:"ce-tab-readonly-icon","aria-label":"Read-only"}),jsx4("span",{className:"ce-editor-tab-label",children:name}),dirHint&&jsx4("span",{className:"ce-editor-tab-dir",children:dirHint}),!isExternalReadOnly&&tab.isDirty&&jsx4(HostTooltip,{content:"Unsaved changes",children:jsx4("span",{className:"ce-tab-dirty-dot","aria-label":"Unsaved"})}),hasError&&jsx4(HostTooltip,{content:`${diag?.errors} errors`,children:jsx4("span",{className:"ce-tab-diag ce-tab-diag--error",children:diag?.errors})}),hasWarning&&jsx4(HostTooltip,{content:`${diag?.warnings} warnings`,children:jsx4("span",{className:"ce-tab-diag ce-tab-diag--warning",children:diag?.warnings})})]})}),jsx4(HostTooltip,{content:`Close ${name}`,children:jsx4("button",{type:"button",className:"ce-editor-tab-close","aria-label":`Close ${name}`,onClick:e=>{e.stopPropagation(),onRequestClose(tab.path)},children:jsx4(X,{size:11,"aria-hidden":"true"})})})]})}import{jsx as jsx5,jsxs as jsxs4}from"react/jsx-runtime";function TabOverflowMenu({tabCount,activePath,recentlyClosedCount,dirtyCount,hasOtherCleanTabs,hasAnyCleanTabs,menuOpen,menuWrapRef,menuBtnRef,onToggleOpen,onCloseMenu,onReopenLastClosedTab,onSaveAllDirtyTabs,onCloseOtherTabs,onCloseCleanTabs}){let{t}=usePluginI18n(),closeAndFocus=()=>{onCloseMenu(),menuBtnRef.current?.focus()};return jsxs4("div",{ref:menuWrapRef,className:"ce-tabs-overflow",children:[jsx5(HostTooltip,{content:`Tab actions (${tabCount} open)`,children:jsx5("button",{ref:menuBtnRef,type:"button",className:"ce-icon-btn","aria-label":"Tab actions","aria-haspopup":"menu","aria-expanded":menuOpen,onClick:onToggleOpen,children:jsx5(Ellipsis,{size:13,"aria-hidden":"true"})})}),menuOpen&&jsxs4("div",{className:"ce-popover-menu",role:"menu","aria-label":"Tab actions",children:[jsx5("div",{className:"ce-popover-header",children:`${tabCount} open tabs`}),onReopenLastClosedTab&&jsx5("button",{type:"button",role:"menuitem",className:"ce-popover-item",disabled:recentlyClosedCount===0,onClick:()=>{onReopenLastClosedTab(),closeAndFocus()},children:t("tabs.reopenClosed")}),onSaveAllDirtyTabs&&jsx5("button",{type:"button",role:"menuitem",className:"ce-popover-item",disabled:dirtyCount===0,onClick:()=>{onSaveAllDirtyTabs(),closeAndFocus()},children:t("tabs.saveAll")}),onCloseOtherTabs&&activePath&&jsx5("button",{type:"button",role:"menuitem",className:"ce-popover-item",disabled:!hasOtherCleanTabs,onClick:()=>{onCloseOtherTabs(activePath),closeAndFocus()},children:t("tabs.closeOthers")}),onCloseCleanTabs&&jsx5("button",{type:"button",role:"menuitem",className:"ce-popover-item",disabled:!hasAnyCleanTabs,onClick:()=>{onCloseCleanTabs(),closeAndFocus()},children:t("tabs.closeSaved")})]})]})}function isWorkbenchVisibleInDom(){return typeof document>"u"?!1:!!document.querySelector('[data-workbench-shell="true"][data-workbench-visible="true"]')}function isNonEditorEditableTarget(targetOrEvent){if(!targetOrEvent||typeof targetOrEvent!="object")return!1;let rawTarget=targetOrEvent;if("composedPath"in targetOrEvent&&typeof targetOrEvent.composedPath=="function"?rawTarget=targetOrEvent.composedPath()[0]??targetOrEvent.target:"target"in targetOrEvent&&(rawTarget=targetOrEvent.target),!rawTarget||typeof rawTarget!="object")return!1;let el=rawTarget;if(typeof el.matches=="function"&&el.matches(".monaco-editor textarea.inputarea"))return!1;let tag=typeof el.tagName=="string"?el.tagName.toUpperCase():"";return tag==="INPUT"||tag==="TEXTAREA"||tag==="SELECT"?!0:!!el.isContentEditable}function isModalDialogOpenInDom(root){let queryRoot=root??(typeof document<"u"?document:null);return queryRoot?Array.from(queryRoot.querySelectorAll('[role="dialog"], [role="alertdialog"]')).some(el=>!(el.hidden||el.getAttribute?.("aria-hidden")==="true"||el.getAttribute?.("data-state")==="closed"||typeof el.getClientRects=="function"&&el.getClientRects().length===0)):!1}async function copyPathWithToast(copyFn,onCopied){try{return await copyFn()?(onCopied(),!0):!1}catch{return!1}}function shouldRenderTabBar(params){return params.tabCount>0||params.hasBack||params.hasForward||params.recentlyClosedCount>0}function shouldShowTabBarOverflow(params){return params.tabCount>1||params.recentlyClosedCount>0||params.dirtyCount>0}function focusMonacoEditorInput(){if(typeof document>"u")return!1;let textarea=document.querySelector(".monaco-editor textarea.inputarea");return textarea?(textarea.focus(),!0):!1}function detectMacPlatform(){if(typeof navigator>"u")return!1;let platform=navigator.userAgentData?.platform||navigator.platform||navigator.userAgent||"";return/mac|iphone|ipad|ipod/iu.test(platform)}function resolveListNavigationKey(key,currentIndex,itemCount){return key==="Escape"?{action:"escape",nextIndex:itemCount>0?currentIndex:-1}:itemCount<=0?{action:"none",nextIndex:-1}:key==="ArrowDown"?{action:"move",nextIndex:currentIndex<0?0:(currentIndex+1)%itemCount}:key==="ArrowUp"?{action:"move",nextIndex:currentIndex<=0?itemCount-1:currentIndex-1}:key==="Home"?{action:"move",nextIndex:0}:key==="End"?{action:"move",nextIndex:itemCount-1}:key==="Enter"?currentIndex>=0&&currentIndex<itemCount?{action:"select",nextIndex:currentIndex}:{action:"none",nextIndex:currentIndex}:{action:"none",nextIndex:currentIndex}}function matchesCustomBinding(event,binding,isMac){if(!(event.code?event.code===binding.code:binding.code.startsWith("Key")?event.key.toLowerCase()===binding.code.slice(3).toLowerCase():event.key===binding.code))return!1;let expectCtrl=!1,expectMeta=!1,expectAlt=!1,expectShift=!1;for(let mod of binding.modifiers)mod==="Mod"?isMac?expectMeta=!0:expectCtrl=!0:mod==="Control"?expectCtrl=!0:mod==="Meta"?expectMeta=!0:mod==="Alt"?expectAlt=!0:mod==="Shift"&&(expectShift=!0);return event.ctrlKey===expectCtrl&&event.metaKey===expectMeta&&event.altKey===expectAlt&&event.shiftKey===expectShift}function matchCommandWithPrefs(event,isMac,commandId,prefs,defaultMatcher){if(prefs&&!prefs.enabled)return!1;let overrides=prefs?.editorBindings;if(overrides&&Object.hasOwn(overrides,commandId)){let custom=overrides[commandId];return custom?matchesCustomBinding(event,custom,isMac):!1}return defaultMatcher()}function formatEditorShortcutHint(commandId,isMac,defaultHint,prefs){if(prefs&&!prefs.enabled)return"";let overrides=prefs?.editorBindings;if(!overrides||!Object.hasOwn(overrides,commandId))return defaultHint;let custom=overrides[commandId];if(!custom)return"";let parts=[],hasCtrl=custom.modifiers.includes("Control")||!isMac&&custom.modifiers.includes("Mod"),hasAlt=custom.modifiers.includes("Alt"),hasShift=custom.modifiers.includes("Shift"),hasMeta=custom.modifiers.includes("Meta")||isMac&&custom.modifiers.includes("Mod"),keyLabel={ArrowLeft:"\u2190",ArrowRight:"\u2192",ArrowUp:"\u2191",ArrowDown:"\u2193",Minus:"-",Equal:"=",BracketLeft:"[",BracketRight:"]",Backslash:"\\",Comma:",",Period:".",Slash:"/",Backquote:"`"}[custom.code]??custom.code.replace(/^(?:Key|Digit)/u,"");return isMac?(hasCtrl&&parts.push("\u2303"),hasAlt&&parts.push("\u2325"),hasShift&&parts.push("\u21E7"),hasMeta&&parts.push("\u2318"),parts.push(keyLabel),parts.join("")):(hasCtrl&&parts.push("Ctrl"),hasMeta&&parts.push("Meta"),hasAlt&&parts.push("Alt"),hasShift&&parts.push("Shift"),parts.push(keyLabel),parts.join("+"))}function matchIdeShortcut(event,isMac=detectMacPlatform(),prefs){if(event.defaultPrevented||event.isComposing||event.repeat)return null;let key=event.key.toLowerCase(),isDefaultModShift=(event.metaKey||event.ctrlKey)&&event.shiftKey&&!event.altKey;return matchCommandWithPrefs(event,isMac,"editor.focusSearch",prefs,()=>isDefaultModShift&&key==="f")?"focus-search":matchCommandWithPrefs(event,isMac,"editor.focusReplace",prefs,()=>isDefaultModShift&&key==="h")?"focus-replace":matchCommandWithPrefs(event,isMac,"editor.quickOpen",prefs,()=>isDefaultModShift&&key==="o")?"focus-outline":matchCommandWithPrefs(event,isMac,"editor.focusExplorer",prefs,()=>isDefaultModShift&&key==="e")?"focus-explorer":matchCommandWithPrefs(event,isMac,"editor.focusProblems",prefs,()=>isDefaultModShift&&key==="m")?"focus-problems":matchCommandWithPrefs(event,isMac,"editor.focusExtensions",prefs,()=>isDefaultModShift&&key==="x")?"focus-extensions":null}function isGoToLineShortcut(event,isMac=detectMacPlatform(),prefs){return event.defaultPrevented||event.isComposing||event.repeat?!1:matchCommandWithPrefs(event,isMac,"editor.goToLine",prefs,()=>event.ctrlKey&&!event.metaKey&&!event.altKey&&!event.shiftKey&&event.key.toLowerCase()==="g")}function matchHistoryNavigationShortcut(event,isMac=detectMacPlatform(),prefs){if(event.defaultPrevented||event.isComposing||event.repeat)return null;let defaultBack=()=>isMac?!event.ctrlKey||event.metaKey||event.altKey||event.shiftKey?!1:event.code==="Minus"||event.key==="-"||event.key==="_":event.altKey&&!event.ctrlKey&&!event.metaKey&&!event.shiftKey&&event.key==="ArrowLeft",defaultForward=()=>isMac?!event.ctrlKey||event.metaKey||event.altKey||!event.shiftKey?!1:event.code==="Minus"||event.key==="-"||event.key==="_":event.altKey&&!event.ctrlKey&&!event.metaKey&&!event.shiftKey&&event.key==="ArrowRight";return matchCommandWithPrefs(event,isMac,"editor.navigateBack",prefs,defaultBack)?"back":matchCommandWithPrefs(event,isMac,"editor.navigateForward",prefs,defaultForward)?"forward":null}function matchHistoryNavigationMouseButton(button){return button===3?"back":button===4?"forward":null}function matchesKeyOrCode(event,code,lowerKey){return event.code?event.code===code:event.key.toLowerCase()===lowerKey}function resolveDigit1To9(event){return event.code&&/^Digit[1-9]$/u.test(event.code)?Number(event.code.slice(5)):/^[1-9]$/u.test(event.key)?Number(event.key):null}function matchEditorTabShortcut(event,isMac=detectMacPlatform(),prefs){if(event.defaultPrevented||event.isComposing||event.repeat||prefs&&!prefs.enabled)return null;let primaryMod=isMac?event.metaKey&&!event.ctrlKey:event.ctrlKey&&!event.metaKey;if(event.ctrlKey&&!event.metaKey&&!event.altKey&&(event.code==="Tab"||event.key==="Tab"))return{type:"cycle-tab",direction:event.shiftKey?"prev":"next"};if(matchCommandWithPrefs(event,isMac,"editor.saveAll",prefs,()=>primaryMod&&event.altKey&&!event.shiftKey&&matchesKeyOrCode(event,"KeyS","s")))return{type:"save-all-tabs"};if(matchCommandWithPrefs(event,isMac,"editor.addToChat",prefs,()=>primaryMod&&!event.altKey&&!event.shiftKey&&matchesKeyOrCode(event,"KeyL","l")))return{type:"quote-to-chat"};if(matchCommandWithPrefs(event,isMac,"editor.closeTab",prefs,()=>(primaryMod&&!event.altKey||event.altKey&&!event.ctrlKey&&!event.metaKey)&&!event.shiftKey&&matchesKeyOrCode(event,"KeyW","w")))return{type:"close-active-tab"};if(matchCommandWithPrefs(event,isMac,"editor.reopenClosedTab",prefs,()=>(primaryMod&&!event.altKey||event.altKey&&!event.ctrlKey&&!event.metaKey)&&event.shiftKey&&matchesKeyOrCode(event,"KeyT","t")))return{type:"reopen-closed-tab"};if(matchCommandWithPrefs(event,isMac,"editor.copyRelativePath",prefs,()=>primaryMod&&event.altKey&&event.shiftKey&&matchesKeyOrCode(event,"KeyC","c")))return{type:"copy-relative-path"};if(matchCommandWithPrefs(event,isMac,"editor.toggleWordWrap",prefs,()=>event.altKey&&!event.ctrlKey&&!event.metaKey&&!event.shiftKey&&matchesKeyOrCode(event,"KeyZ","z")))return{type:"toggle-word-wrap"};if(matchCommandWithPrefs(event,isMac,"editor.revealInExplorer",prefs,()=>event.altKey&&!event.ctrlKey&&!event.metaKey&&event.shiftKey&&matchesKeyOrCode(event,"KeyR","r")))return{type:"reveal-in-explorer"};if(event.altKey&&!event.ctrlKey&&!event.metaKey&&!event.shiftKey){let digit=resolveDigit1To9(event);if(digit!==null)return{type:"activate-tab-index",index:digit}}return null}import{jsx as jsx6,jsxs as jsxs5}from"react/jsx-runtime";function EditorTabBar({tabs,activePath,diagnosticsByFile,pinnedPaths,onSelectTab,onRequestCloseTab,onCloseOtherTabs,onCloseTabsToRight,onCloseCleanTabs,onTogglePin,onRevealInExplorer,onRevealInFileManager,onCopyRelativePath,onCopyName,backTarget,forwardTarget,onNavigateBack,onNavigateForward,recentlyClosedCount=0,onReopenLastClosedTab,dirtyCount=0,onSaveAllDirtyTabs,groupId="group-1",isSplit=!1,isActiveGroup=!0,onSplitRight,onSplitDown,onCloseGroup,onMoveTab}){let{t}=usePluginI18n(),tabRefs=useRef2(new Map),menuWrapRef=useRef2(null),menuBtnRef=useRef2(null),[menuOpen,setMenuOpen]=useState3(!1),[dragOverBar,setDragOverBar]=useState3(!1),[dragOverTabIdx,setDragOverTabIdx]=useState3(null),[contextMenu,setContextMenu]=useState3(null),disambiguation=useMemo3(()=>computeTabDisambiguation(tabs.map(t2=>t2.path)),[tabs]);useEffect3(()=>{activePath&&tabRefs.current.get(activePath)?.scrollIntoView?.({block:"nearest",inline:"nearest"})},[activePath]),useEffect3(()=>{if(!menuOpen)return;let onPointerDown=event=>{menuWrapRef.current&&!menuWrapRef.current.contains(event.target)&&setMenuOpen(!1)},onKeyDown=event=>{event.key==="Escape"&&(event.stopPropagation(),setMenuOpen(!1),menuBtnRef.current?.focus())};return document.addEventListener("mousedown",onPointerDown),document.addEventListener("keydown",onKeyDown),()=>{document.removeEventListener("mousedown",onPointerDown),document.removeEventListener("keydown",onKeyDown)}},[menuOpen]);let registerTabRef=useCallback2((path,el)=>{el?tabRefs.current.set(path,el):tabRefs.current.delete(path)},[]),closeContextMenu=useCallback2(()=>setContextMenu(null),[]),restoreTabFocus=useCallback2(targetPath=>{tabRefs.current.get(targetPath)?.focus()},[]);if(!shouldRenderTabBar({tabCount:tabs.length,hasBack:!!backTarget,hasForward:!!forwardTarget,recentlyClosedCount}))return null;let hasOtherCleanTabs=!!(activePath&&tabs.some(tab=>tab.path!==activePath&&!tab.isDirty)),hasAnyCleanTabs=tabs.some(tab=>!tab.isDirty),handleKeyDown=event=>{let idx=tabs.findIndex(tab=>tab.path===activePath);if(idx<0)return;let nextIdx=null;if(event.key==="ArrowRight"?nextIdx=(idx+1)%tabs.length:event.key==="ArrowLeft"?nextIdx=(idx-1+tabs.length)%tabs.length:event.key==="Home"?nextIdx=0:event.key==="End"&&(nextIdx=tabs.length-1),nextIdx!==null){event.preventDefault();let target=tabs[nextIdx];target&&(onSelectTab(target.path),tabRefs.current.get(target.path)?.focus())}},openTabContextMenu=(event,tabPath)=>{event.preventDefault(),event.stopPropagation(),setMenuOpen(!1),setContextMenu({x:event.clientX,y:event.clientY,path:tabPath})},backTooltip=backTarget?t("editor.navBackWithTarget",{target:`${basename(backTarget.path)}:${backTarget.line}`}):t("editor.navBack"),forwardTooltip=forwardTarget?t("editor.navForwardWithTarget",{target:`${basename(forwardTarget.path)}:${forwardTarget.line}`}):t("editor.navForward"),handleBarDragOver=event=>{!onMoveTab||!event.dataTransfer.types.includes(TAB_DRAG_MIME)||(event.preventDefault(),event.dataTransfer.dropEffect="move",setDragOverBar(!0))},handleTabDragOver=(event,tabIdx)=>{!onMoveTab||!event.dataTransfer.types.includes(TAB_DRAG_MIME)||(event.preventDefault(),event.dataTransfer.dropEffect="move",setDragOverBar(!0),setDragOverTabIdx(tabIdx))},handleBarDrop=(event,targetIndex)=>{if(setDragOverBar(!1),setDragOverTabIdx(null),!onMoveTab)return;let dragged=parseDraggedTab(event);dragged&&(event.preventDefault(),event.stopPropagation(),onMoveTab(dragged.groupId,dragged.path,targetIndex))};return jsxs5("div",{className:dragOverBar?"ce-editor-tabs-bar ce-tab-drop-target":"ce-editor-tabs-bar","data-active-group":isActiveGroup?"true":"false",onDragOver:handleBarDragOver,onDragLeave:()=>{setDragOverBar(!1),setDragOverTabIdx(null)},onDrop:e=>handleBarDrop(e),children:[(onNavigateBack||onNavigateForward)&&jsxs5("div",{className:"ce-nav-history-group",role:"group","aria-label":t("editor.navBack"),children:[jsx6(HostTooltip,{content:backTooltip,children:jsx6("button",{type:"button",className:"ce-icon-btn ce-nav-history-btn",disabled:!backTarget,"aria-label":backTooltip,onClick:()=>onNavigateBack?.(),children:jsx6(ArrowLeft,{size:13,"aria-hidden":"true"})})}),jsx6(HostTooltip,{content:forwardTooltip,children:jsx6("button",{type:"button",className:"ce-icon-btn ce-nav-history-btn",disabled:!forwardTarget,"aria-label":forwardTooltip,onClick:()=>onNavigateForward?.(),children:jsx6(ArrowRight,{size:13,"aria-hidden":"true"})})})]}),jsx6("div",{className:"ce-editor-tabs",role:"tablist","aria-label":"Open files",onKeyDown:handleKeyDown,onWheel:e=>{Math.abs(e.deltaY)>Math.abs(e.deltaX)&&e.deltaY!==0&&(e.currentTarget.scrollLeft+=e.deltaY)},children:tabs.map((tab,tabIdx)=>jsx6(TabItem,{tab,tabIdx,active:tab.path===activePath,isDropTarget:dragOverTabIdx===tabIdx,dirHint:disambiguation.get(tab.path),diag:diagnosticsByFile.get(tab.path),groupId,draggable:!!onMoveTab,onRegisterRef:registerTabRef,onSelect:onSelectTab,onRequestClose:onRequestCloseTab,onDragOverTab:handleTabDragOver,onDropTab:handleBarDrop,onContextMenu:openTabContextMenu},tab.path))}),(onSplitRight||onSplitDown||isSplit&&onCloseGroup)&&jsxs5("div",{className:"ce-split-actions",role:"group","aria-label":t("tabs.splitActions"),children:[onSplitRight&&jsx6(HostTooltip,{content:t("tabs.splitRight"),children:jsx6("button",{type:"button",className:"ce-icon-btn ce-split-action-btn",disabled:!activePath,"aria-label":t("tabs.splitRight"),onClick:()=>onSplitRight(activePath??void 0),children:jsx6(Columns2,{size:13,"aria-hidden":"true"})})}),onSplitDown&&jsx6(HostTooltip,{content:t("tabs.splitDown"),children:jsx6("button",{type:"button",className:"ce-icon-btn ce-split-action-btn",disabled:!activePath,"aria-label":t("tabs.splitDown"),onClick:()=>onSplitDown(activePath??void 0),children:jsx6(Rows2,{size:13,"aria-hidden":"true"})})}),isSplit&&onCloseGroup&&jsx6(HostTooltip,{content:t("tabs.closeGroup"),children:jsx6("button",{type:"button",className:"ce-icon-btn ce-split-action-btn","aria-label":t("tabs.closeGroup"),onClick:()=>onCloseGroup(),children:jsx6(X,{size:13,"aria-hidden":"true"})})})]}),shouldShowTabBarOverflow({tabCount:tabs.length,recentlyClosedCount,dirtyCount})&&(onCloseOtherTabs||onCloseCleanTabs||onReopenLastClosedTab||onSaveAllDirtyTabs)&&jsx6(TabOverflowMenu,{tabCount:tabs.length,activePath,recentlyClosedCount,dirtyCount,hasOtherCleanTabs,hasAnyCleanTabs,menuOpen,menuWrapRef,menuBtnRef,onToggleOpen:()=>setMenuOpen(v=>!v),onCloseMenu:()=>setMenuOpen(!1),onReopenLastClosedTab,onSaveAllDirtyTabs,onCloseOtherTabs,onCloseCleanTabs}),contextMenu&&jsx6(TabContextMenu,{contextMenu,tabs,pinnedPaths,hasAnyCleanTabs,onClose:closeContextMenu,onRestoreFocus:restoreTabFocus,onRequestCloseTab,onCloseOtherTabs,onCloseTabsToRight,onCloseCleanTabs,onSplitRight,onSplitDown,onTogglePin,onRevealInExplorer,onRevealInFileManager,onCopyRelativePath,onCopyName})]})}import{useEffect as useEffect4,useLayoutEffect as useLayoutEffect2,useMemo as useMemo4,useRef as useRef3,useState as useState4}from"react";var BUILTIN_VIEWER_MEDIA="builtin.media-preview",BUILTIN_VIEWER_MARKDOWN="builtin.markdown-preview",BUILTIN_VIEWER_MARKDOWN_SPLIT="builtin.markdown-split",BUILTIN_VIEWER_CODE="builtin.code-editor";var MEDIA_EXTENSION_MAP=Object.freeze({png:{kind:"image",mimeType:"image/png",label:"PNG",previewFileType:"image",supportsSourceToggle:!1},jpg:{kind:"image",mimeType:"image/jpeg",label:"JPEG",previewFileType:"image",supportsSourceToggle:!1},jpeg:{kind:"image",mimeType:"image/jpeg",label:"JPEG",previewFileType:"image",supportsSourceToggle:!1},gif:{kind:"image",mimeType:"image/gif",label:"GIF",previewFileType:"image",supportsSourceToggle:!1},webp:{kind:"image",mimeType:"image/webp",label:"WebP",previewFileType:"image",supportsSourceToggle:!1},bmp:{kind:"image",mimeType:"image/bmp",label:"BMP",previewFileType:"image",supportsSourceToggle:!1},ico:{kind:"image",mimeType:"image/x-icon",label:"ICO",previewFileType:"image",supportsSourceToggle:!1},avif:{kind:"image",mimeType:"image/avif",label:"AVIF",previewFileType:"image",supportsSourceToggle:!1},svg:{kind:"svg",mimeType:"image/svg+xml",label:"SVG",previewFileType:"image",supportsSourceToggle:!0},mp4:{kind:"video",mimeType:"video/mp4",label:"MP4",previewFileType:"video",supportsSourceToggle:!1},webm:{kind:"video",mimeType:"video/webm",label:"WebM",previewFileType:"video",supportsSourceToggle:!1},mov:{kind:"video",mimeType:"video/quicktime",label:"MOV",previewFileType:"video",supportsSourceToggle:!1},mp3:{kind:"audio",mimeType:"audio/mpeg",label:"MP3",previewFileType:"audio",supportsSourceToggle:!1},wav:{kind:"audio",mimeType:"audio/wav",label:"WAV",previewFileType:"audio",supportsSourceToggle:!1},ogg:{kind:"audio",mimeType:"audio/ogg",label:"OGG",previewFileType:"audio",supportsSourceToggle:!1},m4a:{kind:"audio",mimeType:"audio/mp4",label:"M4A",previewFileType:"audio",supportsSourceToggle:!1},flac:{kind:"audio",mimeType:"audio/flac",label:"FLAC",previewFileType:"audio",supportsSourceToggle:!1},pdf:{kind:"pdf",mimeType:"application/pdf",label:"PDF",previewFileType:"pdf",supportsSourceToggle:!1},docx:{kind:"docx",mimeType:"application/vnd.openxmlformats-officedocument.wordprocessingml.document",label:"DOCX",previewFileType:"docx",supportsSourceToggle:!1},xlsx:{kind:"spreadsheet",mimeType:"application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",label:"XLSX",previewFileType:"xlsx",supportsSourceToggle:!1},xls:{kind:"spreadsheet",mimeType:"application/vnd.ms-excel",label:"XLS",previewFileType:"xls",supportsSourceToggle:!1},xlsm:{kind:"spreadsheet",mimeType:"application/vnd.ms-excel.sheet.macroEnabled.12",label:"XLSM",previewFileType:"xlsx",supportsSourceToggle:!1},ods:{kind:"spreadsheet",mimeType:"application/vnd.oasis.opendocument.spreadsheet",label:"ODS",previewFileType:"xlsx",supportsSourceToggle:!1},csv:{kind:"csv",mimeType:"text/csv",label:"CSV",previewFileType:"csv",supportsSourceToggle:!0},tsv:{kind:"csv",mimeType:"text/tab-separated-values",label:"TSV",previewFileType:"xlsx",supportsSourceToggle:!0},pptx:{kind:"pptx",mimeType:"application/vnd.openxmlformats-officedocument.presentationml.presentation",label:"PPTX",previewFileType:"pptx",supportsSourceToggle:!1,exemptFromSizeLimit:!0},rtf:{kind:"docx",mimeType:"application/rtf",label:"RTF",previewFileType:"rtf",supportsSourceToggle:!1},epub:{kind:"pdf",mimeType:"application/epub+zip",label:"EPUB",previewFileType:"epub",supportsSourceToggle:!1},zip:{kind:"archive",mimeType:"application/zip",label:"ZIP",previewFileType:"zip",supportsSourceToggle:!1,exemptFromSizeLimit:!0},"tar.gz":{kind:"archive",mimeType:"application/gzip",label:"TAR.GZ",previewFileType:"zip",supportsSourceToggle:!1,exemptFromSizeLimit:!0},tgz:{kind:"archive",mimeType:"application/gzip",label:"TGZ",previewFileType:"zip",supportsSourceToggle:!1,exemptFromSizeLimit:!0},tar:{kind:"archive",mimeType:"application/x-tar",label:"TAR",previewFileType:"zip",supportsSourceToggle:!1,exemptFromSizeLimit:!0}}),BINARY_FALLBACK_EXTENSIONS=new Set(["ppt","doc","rar","7z","gz","bz2","xz","dmg","pkg","exe","msi","dll","so","dylib","bin","iso","img","apk","ipa","woff","woff2","ttf","otf","eot","sqlite","sqlite3","db3","xlsb","db","wasm","pyc","class","jar","o","a"]);function extractFileExtension(filePath){let normalized=filePath.replace(/\\/gu,"/"),name=normalized.slice(normalized.lastIndexOf("/")+1);if(name.toLowerCase().endsWith(".tar.gz")&&name.length>7)return"tar.gz";let dot=name.lastIndexOf(".");return dot<=0||dot===name.length-1?"":name.slice(dot+1).toLowerCase()}function classifyEditorFile(filePath){let ext=extractFileExtension(filePath),descriptor=ext?MEDIA_EXTENSION_MAP[ext]:void 0;if(!descriptor){if(ext&&BINARY_FALLBACK_EXTENSIONS.has(ext))return{kind:"binary",isMedia:!0,isMarkdown:!1,supportsSourceToggle:!1,exemptFromSizeLimit:!0,mimeType:"application/octet-stream",label:ext.toUpperCase()};let isMarkdown=ext==="md"||ext==="markdown"||ext==="mdx";return{kind:"code",isMedia:!1,isMarkdown,supportsSourceToggle:!1,exemptFromSizeLimit:!1,mimeType:isMarkdown?"text/markdown":"text/plain",label:ext?ext.toUpperCase():"TEXT"}}return{kind:descriptor.kind,isMedia:!0,isMarkdown:!1,supportsSourceToggle:descriptor.supportsSourceToggle,exemptFromSizeLimit:!!descriptor.exemptFromSizeLimit,mimeType:descriptor.mimeType,label:descriptor.label,previewFileType:descriptor.previewFileType}}function resolveAvailableViewers(filePath,customViewers){let info=classifyEditorFile(filePath),customOptions=customViewers.map(viewer=>({id:viewer.id,kind:"custom",customLabel:viewer.label,customViewer:viewer})),binary=customOptions.filter(option=>option.customViewer?.binary);if(binary.length){let others=customOptions.filter(option=>!option.customViewer?.binary);return[...binary,...info.isMedia?[{id:BUILTIN_VIEWER_MEDIA,kind:"media"}]:[{id:BUILTIN_VIEWER_CODE,kind:"code"}],...others]}return info.supportsSourceToggle?[{id:BUILTIN_VIEWER_MEDIA,kind:"media"},...customOptions,{id:BUILTIN_VIEWER_CODE,kind:"code"}]:info.isMedia?[{id:BUILTIN_VIEWER_MEDIA,kind:"media"},...customOptions]:info.isMarkdown?[{id:BUILTIN_VIEWER_CODE,kind:"code"},{id:BUILTIN_VIEWER_MARKDOWN_SPLIT,kind:"markdown-split"},{id:BUILTIN_VIEWER_MARKDOWN,kind:"markdown"},...customOptions]:[...customOptions.filter(v=>v.customViewer?.editableText),{id:BUILTIN_VIEWER_CODE,kind:"code"},...customOptions.filter(v=>!v.customViewer?.editableText)]}function resolveActiveViewerId(params){let{availableViewers,tabOverrideId,preferredViewerId}=params;return tabOverrideId&&availableViewers.some(viewer=>viewer.id===tabOverrideId)?tabOverrideId:preferredViewerId&&availableViewers.some(viewer=>viewer.id===preferredViewerId)?preferredViewerId:availableViewers[0]?.id??BUILTIN_VIEWER_CODE}function buildRawProjectFileUrl(projectId,filePath,reloadNonce=0){let trimmedPath=filePath.trim();if(!projectId||!trimmedPath||trimmedPath.startsWith("@external/"))return null;let params=new URLSearchParams({path:trimmedPath});return reloadNonce>0&&params.set("v",String(reloadNonce)),`/api/projects/${encodeURIComponent(projectId)}/files/raw?${params.toString()}`}function isOversizedMediaFile(sizeBytes){return Number.isFinite(sizeBytes)&&sizeBytes>524288e3}function isDependencyReadOnlyPath(filePath){return filePath.startsWith("@external/")?!0:/(?:^|\/)(?:node_modules|dist|\.cache)(?:\/|$)/u.test(filePath.replace(/\\/gu,"/"))}function isNotFoundFileError(message,reason){return reason==="not_found"?!0:/\b(?:enoent|404)\b|not\s+found|no\s+such\s+file/iu.test(message)}var MAX_BYTES=16*1024*1024,canWriteBinaryPath=path=>!isDependencyReadOnlyPath(path)&&/\.(?:png|jpe?g|xlsx|xlsm|ods)$/iu.test(path);function isBinaryDraft(value){return typeof value=="string"&&value.length>0&&value.length<=Math.ceil(MAX_BYTES/3)*4&&value.length%4===0&&!/[^A-Za-z0-9+/=]/u.test(value)}async function readBinaryDocument(url,signal,t){let response=await fetch(url,{signal,cache:"no-store"});if(!response.ok)throw new Error(`HTTP ${response.status}`);let size=Number(response.headers.get("Content-Length")),mtime=response.headers.get("X-Atelier-Mtime-Ms"),version=response.headers.get("X-Atelier-File-Version");if(size>MAX_BYTES)throw new Error(t("editor.binarySizeLimit"));if(!response.headers.has("Content-Length")||!Number.isSafeInteger(size)||size<0||!version||!mtime||!Number.isFinite(Number(mtime)))throw new Error(t("editor.binaryLoadFailed"));let bytes=new Uint8Array(await response.arrayBuffer());if(bytes.byteLength!==size)throw new Error(t("editor.binaryLoadFailed"));let chunks=[];for(let offset=0;offset<bytes.length;offset+=32768)chunks.push(String.fromCharCode(...bytes.subarray(offset,offset+32768)));return{base64:btoa(chunks.join("")),mtimeMs:Number(mtime),version,size,readOnly:response.headers.get("X-Atelier-Read-Only")==="1"}}async function saveBinaryDraft(sdk,tabs,projectId,path,t){let denied={ok:!1,reason:"invalid-target",message:t("editor.binarySaveUnavailable")},registered=(viewerId,pluginId)=>sdk.ui.getFileViewers?.(path).some(viewer=>viewer.id===viewerId&&viewer.pluginId===pluginId&&viewer.binary==="editable"),current=tabs.getBuffer(path)?.binary;if(!projectId||sdk.context.getActiveProjectId()!==projectId||!current||!registered(current.viewerId,current.pluginId)||current.readOnly||!canWriteBinaryPath(path)||!current.flush||!await current.flush())return denied;let buf=tabs.getBuffer(path),binary=buf?.binary;if(!binary||binary.readOnly||binary.pending||binary.flush!==current.flush||!registered(binary.viewerId,binary.pluginId)||sdk.context.getActiveProjectId()!==projectId||buf?.mtimeMs===void 0||!isBinaryDraft(binary.draft))return denied;let result=await sdk.workbench.files.saveContent({projectId,path,content:binary.draft,encoding:"base64",expectedMtimeMs:buf.mtimeMs,expectedVersion:binary.version});return result.ok&&tabs.updateBuffer(path,latest=>{let next=latest.binary;if(!next||next.flush!==binary.flush)return latest;let isDirty=next.pending||next.draft!==binary.draft;return{...latest,binary:{...next,saved:binary.draft,version:result.data.version??binary.version},isDirty,fileSize:result.data.bytesWritten,mtimeMs:result.data.mtimeMs,externalChange:void 0}}),result}import{jsx as jsx7}from"react/jsx-runtime";function BinaryViewer({projectId,sdk,tabs,path,viewer,saveTab,reloadNonce}){let{t}=usePluginI18n(),[error,setError]=useState4(""),latest=useRef3({tabs,saveTab});latest.current={tabs,saveTab};let mounted=useRef3(!1),session=useRef3(Symbol()),previousNonce=useRef3(reloadNonce),[loading,setLoading]=useState4(!1),viewerId=viewer.id,pluginId=viewer.pluginId,rawUrl=sdk.workbench.files.getRawUrl?.({path,projectId})??null,buffer=tabs.groupsState.buffers[path],binary=buffer?.binary;useLayoutEffect2(()=>(mounted.current=!0,()=>{mounted.current=!1}),[]),useEffect4(()=>{let force=reloadNonce!==previousNonce.current;previousNonce.current=reloadNonce;let current=latest.current.tabs.getBuffer(path);if(!rawUrl||!projectId){setError(t("editor.mediaLoadFailed"));return}if(!force&&current?.binary?.viewerId===viewerId&&current.binary.pluginId===pluginId)return;let controller=new AbortController;return setLoading(!0),setError(""),readBinaryDocument(rawUrl,controller.signal,t).then(snapshot=>{controller.signal.aborted||sdk.context.getActiveProjectId()!==projectId||latest.current.tabs.updateBuffer(path,buf=>!force&&buf.binary?buf:{...buf,loaded:!1,isDirty:!1,savedContent:"",draftContent:"",externalChange:void 0,mtimeMs:snapshot.mtimeMs,fileSize:snapshot.size,binary:{version:snapshot.version,viewerId,pluginId,saved:snapshot.base64,draft:snapshot.base64,readOnly:snapshot.readOnly||viewer.binary!=="editable"||!canWriteBinaryPath(path),pending:!1}})}).catch(err=>{controller.signal.aborted||setError(err instanceof Error?err.message:String(err))}).finally(()=>{controller.signal.aborted||setLoading(!1)}),()=>controller.abort()},[rawUrl,projectId,path,viewerId,viewer.binary,pluginId,sdk,reloadNonce,t]);let callbacks=useMemo4(()=>{let alive=()=>mounted.current&&projectId&&sdk.context.getActiveProjectId()===projectId&&sdk.ui.getFileViewers?.(path).some(item=>item.id===viewerId&&item.pluginId===pluginId&&item.binary==="editable")&&latest.current.tabs.getBuffer(path)?.binary?.pluginId===pluginId&&latest.current.tabs.getBuffer(path)?.binary?.readOnly===!1&&(!latest.current.tabs.getBuffer(path)?.binary?.flushOwner||latest.current.tabs.getBuffer(path)?.binary?.flushOwner===session.current);return{markDirty:()=>{alive()&&latest.current.tabs.updateBuffer(path,buf=>buf.binary?{...buf,isDirty:!0,binary:{...buf.binary,pending:!0}}:buf)},replaceBinaryDraft:(expected,next)=>{if(!alive()||!isBinaryDraft(next))return!1;let accepted=!1;return latest.current.tabs.updateBuffer(path,buf=>!buf.binary||buf.binary.draft!==expected?buf:(accepted=!0,{...buf,isDirty:next!==buf.binary.saved,binary:{...buf.binary,draft:next,pending:!1}})),accepted},registerFlush:flush=>alive()?(latest.current.tabs.updateBuffer(path,buf=>buf.binary?{...buf,binary:{...buf.binary,flush,flushOwner:session.current}}:buf),()=>latest.current.tabs.updateBuffer(path,buf=>buf.binary?.flush===flush?{...buf,binary:{...buf.binary,flush:void 0,flushOwner:void 0}}:buf)):()=>{},save:async()=>!!(alive()&&await latest.current.saveTab(path,""))}},[projectId,path,sdk,viewerId,pluginId]);return error?jsx7("div",{role:"alert",className:"ce-error-box",children:error}):loading||!binary||binary.viewerId!==viewerId?jsx7("div",{role:"status",children:t("editor.loadingDocument")}):viewer.render({projectId,filePath:path,fileName:basename(path),rawUrl,mimeType:classifyEditorFile(path).mimeType,sizeBytes:buffer.fileSize,base64Content:binary.draft,...binary.readOnly||binary.flushOwner&&binary.flushOwner!==session.current?{}:callbacks})}function BinaryViewerTabs({projectId,sdk,tabs,activePath,activeViewer,saveTab,reloadNonce}){let mounted=useRef3(new Map),previousNonce=useRef3(reloadNonce);for(let path of mounted.current.keys())tabs.groupsState.buffers[path]||mounted.current.delete(path);return activeViewer?.binary&&(!mounted.current.has(activePath)||previousNonce.current!==reloadNonce)&&mounted.current.set(activePath,reloadNonce),previousNonce.current=reloadNonce,Object.entries(tabs.groupsState.buffers).map(([path,buf])=>{let active=path===activePath&&!!activeViewer?.binary,viewer=active?activeViewer:sdk.ui.getFileViewers?.(path).find(item=>item.id===buf.binary?.viewerId&&item.pluginId===buf.binary?.pluginId);return!viewer?.binary||!mounted.current.has(path)?null:jsx7("div",{hidden:!active,className:active?"ce-custom-viewer-shell":void 0,children:jsx7(BinaryViewer,{projectId,sdk,tabs,path,viewer,saveTab,reloadNonce:mounted.current.get(path)??0})},JSON.stringify([projectId,path,viewer.pluginId,viewer.id]))})}import{useCallback as useCallback4,useState as useState7}from"react";import{useEffect as useEffect5,useMemo as useMemo5,useRef as useRef4,useState as useState5}from"react";import{jsx as jsx8,jsxs as jsxs6}from"react/jsx-runtime";var MIN_VISIBLE_MS=450,READY_HOLD_MS=1200,SERVER_DISPLAY_NAMES={typescript:"TypeScript",pyright:"Pyright",ruff:"Ruff","rust-analyzer":"Rust",gopls:"Go",clangd:"C/C++",tailwindcss:"Tailwind",eslint:"ESLint",oxlint:"Oxlint",biome:"Biome",vue:"Vue",svelte:"Svelte",json:"JSON",css:"CSS",html:"HTML",yaml:"YAML"};function formatLspServerDisplayName(serverId){let mapped=SERVER_DISPLAY_NAMES[serverId.toLowerCase()];return mapped||(serverId?serverId.charAt(0).toUpperCase()+serverId.slice(1):"LSP")}function applyLspProgressEvent(prev,event,now=Date.now()){let next=new Map(prev),key=`${event.serverId}\0${event.token}`;if(event.phase==="begin")next.set(key,{serverId:event.serverId,token:event.token,kind:event.kind,title:event.title,...event.message!==void 0?{message:event.message}:{},...event.percentage!==void 0?{percentage:event.percentage}:{},startedAt:now});else if(event.phase==="report"){let existing=next.get(key);next.set(key,{serverId:event.serverId,token:event.token,kind:existing?.kind??event.kind,title:event.title||existing?.title||"Indexing",...event.message!==void 0?{message:event.message}:existing?.message!==void 0?{message:existing.message}:{},...event.percentage!==void 0?{percentage:event.percentage}:existing?.percentage!==void 0?{percentage:existing.percentage}:{},startedAt:existing?.startedAt??now})}else next.delete(key);return next}var KIND_PRIORITY={indexing:0,starting:1,querying:2};function selectPrimaryLspProgress(items){let first=items[0];if(!first)return null;let best=first;for(let i=1;i<items.length;i+=1){let candidate=items[i];candidate&&KIND_PRIORITY[candidate.kind]<KIND_PRIORITY[best.kind]&&(best=candidate)}return best}function useLspProgressState(sdk,projectId){let[itemsMap,setItemsMap]=useState5(()=>new Map),[displayItems,setDisplayItems]=useState5([]),[showReady,setShowReady]=useState5(!1),shownAtRef=useRef4(null),minHoldTimerRef=useRef4(null),readyTimerRef=useRef4(null);useEffect5(()=>{if(setItemsMap(new Map),setDisplayItems([]),setShowReady(!1),shownAtRef.current=null,minHoldTimerRef.current&&(clearTimeout(minHoldTimerRef.current),minHoldTimerRef.current=null),readyTimerRef.current&&(clearTimeout(readyTimerRef.current),readyTimerRef.current=null),!projectId)return;let diagApi=sdk.workbench?.diagnostics;if(!diagApi)return;let cancelled=!1;typeof diagApi.getStatus=="function"&&diagApi.getStatus({projectId}).then(res=>{if(cancelled||!res.ok)return;let initial=res.data.activeProgress;!initial||initial.length===0||setItemsMap(prev=>{let next=new Map(prev);for(let item of initial){let key=`${item.serverId}\0${item.token}`;next.has(key)||next.set(key,item)}return next})}).catch(()=>{});let unsubscribe=typeof diagApi.onProgress=="function"?diagApi.onProgress(event=>{cancelled||setItemsMap(prev=>applyLspProgressEvent(prev,event))},{projectId}):void 0;return()=>{cancelled=!0,unsubscribe?.()}},[sdk,projectId]);let rawItems=useMemo5(()=>[...itemsMap.values()],[itemsMap]);return useEffect5(()=>{if(rawItems.length>0){minHoldTimerRef.current&&(clearTimeout(minHoldTimerRef.current),minHoldTimerRef.current=null),readyTimerRef.current&&(clearTimeout(readyTimerRef.current),readyTimerRef.current=null),shownAtRef.current===null&&(shownAtRef.current=Date.now()),setShowReady(!1),setDisplayItems(rawItems);return}if(shownAtRef.current===null){setDisplayItems([]);return}let elapsed=Date.now()-shownAtRef.current,remaining=Math.max(0,MIN_VISIBLE_MS-elapsed),transitionToReady=()=>{minHoldTimerRef.current=null,shownAtRef.current=null,setDisplayItems([]),setShowReady(!0),readyTimerRef.current=setTimeout(()=>{readyTimerRef.current=null,setShowReady(!1)},READY_HOLD_MS)};remaining>0?minHoldTimerRef.current=setTimeout(transitionToReady,remaining):transitionToReady()},[rawItems]),useEffect5(()=>()=>{minHoldTimerRef.current&&clearTimeout(minHoldTimerRef.current),readyTimerRef.current&&clearTimeout(readyTimerRef.current)},[]),{items:displayItems,isActive:displayItems.length>0,showReady}}function LspProgressBar({active}){return active?jsx8("div",{className:"ce-lsp-topbar","aria-hidden":"true",children:jsx8("div",{className:"ce-lsp-topbar-track"})}):null}function LspProgressPill({items,showReady,t}){if(items.length===0)return showReady?jsxs6("span",{className:"ce-lsp-progress ce-lsp-progress--ready",role:"status","aria-live":"polite",children:[jsx8("svg",{className:"ce-lsp-check",viewBox:"0 0 16 16",width:"11",height:"11",fill:"none",stroke:"currentColor",strokeWidth:"2",strokeLinecap:"round",strokeLinejoin:"round","aria-hidden":"true",children:jsx8("path",{d:"M3.5 8.5l3 3 6-6.5"})}),jsx8("span",{children:t("editor.lspProgressReady")})]}):null;let primary=selectPrimaryLspProgress(items);if(!primary)return null;let server=formatLspServerDisplayName(primary.serverId),label;primary.kind==="starting"?label=t("editor.lspProgressStarting",{server}):primary.kind==="querying"?label=t("editor.lspProgressQuerying",{server}):label=t("editor.lspProgressIndexing",{server});let pct=typeof primary.percentage=="number"&&Number.isFinite(primary.percentage)?`${Math.max(0,Math.min(100,Math.round(primary.percentage)))}%`:null,tooltip=items.map(item=>{let name=formatLspServerDisplayName(item.serverId),detail=item.message?`${item.title} \u2014 ${item.message}`:item.title,itemPct=typeof item.percentage=="number"&&Number.isFinite(item.percentage)?` (${Math.max(0,Math.min(100,Math.round(item.percentage)))}%)`:"";return`${name}: ${detail}${itemPct}`}).join(`
`);return jsx8(HostTooltip,{content:tooltip,children:jsxs6("span",{className:"ce-lsp-progress ce-lsp-progress--active",role:"status","aria-live":"polite",children:[jsxs6("svg",{className:"ce-lsp-spinner",viewBox:"0 0 16 16",width:"11",height:"11",fill:"none",stroke:"currentColor",strokeWidth:"1.8",strokeLinecap:"round","aria-hidden":"true",children:[jsx8("circle",{cx:"8",cy:"8",r:"5.5",opacity:"0.22"}),jsx8("path",{d:"M13.5 8a5.5 5.5 0 0 0-5.5-5.5"})]}),jsx8("span",{className:"ce-lsp-progress-label",children:label}),pct?jsx8("span",{className:"ce-lsp-progress-pct",children:pct}):null,items.length>1?jsxs6("span",{className:"ce-lsp-progress-extra",children:["+",items.length-1]}):null]})})}import{useCallback as useCallback3,useLayoutEffect as useLayoutEffect3,useRef as useRef5}from"react";function EditableTextViewer({viewer,file,write}){let current=useRef5({content:file.content,write});useLayoutEffect3(()=>(current.current={content:file.content,write},()=>{current.current.write=void 0}),[file.content,write]);let replaceDraft=useCallback3((expected,next)=>{let state=current.current;return typeof next!="string"||state.content!==expected||!state.write?.(next)?!1:(state.content=next,!0)},[]);return viewer.render({...file,replaceDraft:write?replaceDraft:void 0})}import{useEffect as useEffect6,useRef as useRef6}from"react";function shouldIgnoreScrollEcho(lock,currentSource,nowMs){return lock?lock.source!==currentSource&&nowMs<=lock.until:!1}function interpolatePreviewScrollTop(editorTopLine,anchors,maxScrollTop){if(anchors.length===0)return null;let clampedMax=Math.max(0,maxScrollTop),first=anchors[0],last=anchors[anchors.length-1];if(!first||!last)return null;if(editorTopLine<=first.line)return Math.min(clampedMax,Math.max(0,first.offsetTop));if(editorTopLine>=last.line)return Math.min(clampedMax,Math.max(0,last.offsetTop));for(let i=0;i<anchors.length-1;i+=1){let start=anchors[i],end=anchors[i+1];if(!(!start||!end)&&editorTopLine>=start.line&&editorTopLine<=end.line){let span=end.line-start.line,ratio=span>0?(editorTopLine-start.line)/span:0,rawOffset=start.offsetTop+ratio*(end.offsetTop-start.offsetTop);return Math.min(clampedMax,Math.max(0,Math.round(rawOffset)))}}return Math.min(clampedMax,Math.max(0,last.offsetTop))}function interpolateEditorTopLine(previewScrollTop,anchors,totalLines){if(anchors.length===0)return null;let maxLine=Math.max(1,totalLines),first=anchors[0],last=anchors[anchors.length-1];if(!first||!last)return null;if(previewScrollTop<=first.offsetTop)return Math.min(maxLine,Math.max(1,Math.round(first.line)));if(previewScrollTop>=last.offsetTop)return Math.min(maxLine,Math.max(1,Math.round(last.line)));for(let i=0;i<anchors.length-1;i+=1){let start=anchors[i],end=anchors[i+1];if(!(!start||!end)&&previewScrollTop>=start.offsetTop&&previewScrollTop<=end.offsetTop){let span=end.offsetTop-start.offsetTop,ratio=span>0?(previewScrollTop-start.offsetTop)/span:0,rawLine=start.line+ratio*(end.line-start.line);return Math.min(maxLine,Math.max(1,Math.round(rawLine)))}}return Math.min(maxLine,Math.max(1,Math.round(last.line)))}function collectSourceLineAnchors(container){let containerRect=container.getBoundingClientRect(),nodes=container.querySelectorAll("[data-source-line]"),anchors=[];for(let node of nodes){let rawLine=node.getAttribute("data-source-line");if(!rawLine)continue;let line=Number.parseInt(rawLine,10);if(!Number.isFinite(line)||line<1)continue;let offsetTop=node.getBoundingClientRect().top-containerRect.top+container.scrollTop,prev=anchors[anchors.length-1];prev&&prev.line===line||prev&&line<prev.line||anchors.push({line,offsetTop:Math.max(0,offsetTop)})}return anchors}import{jsx as jsx9,jsxs as jsxs7}from"react/jsx-runtime";function resolveMarkdownScrollContainer(shell){let candidates=[shell.querySelector(".fv-markdown__preview"),shell.querySelector(".ce-md-reading-host"),shell];for(let el of candidates)if(el&&el.scrollHeight>el.clientHeight+1)return el;return candidates[0]??shell}function EditorMediaPreview({mode,projectId,filePath,fileMeta,fileSize,content,error,isDirty,reloadNonce,revealLine,revealSeq,mediaOversized,mediaError,mediaLoading,rawMediaUrl,dirtyInlineBytes,FilePreview,onOpenExternal,onSwitchToSource,onRetryMedia,onMediaError,onMarkdownLinkClick,resolveMarkdownImageSrc,t}){let shellRef=useRef6(null);return useEffect6(()=>{if(mode!=="markdown"||typeof revealLine!="number"||revealLine<1)return;let scrollToRevealLine=()=>{let shell=shellRef.current;if(!shell)return!1;let scrollContainer=resolveMarkdownScrollContainer(shell),anchors=collectSourceLineAnchors(scrollContainer);if(anchors.length===0)return!1;let maxScrollTop=Math.max(0,scrollContainer.scrollHeight-scrollContainer.clientHeight),nextScrollTop=interpolatePreviewScrollTop(revealLine,anchors,maxScrollTop);return nextScrollTop===null?!1:(scrollContainer.scrollTo({top:nextScrollTop,behavior:"smooth"}),!0)};if(scrollToRevealLine())return;let rafId=requestAnimationFrame(()=>{scrollToRevealLine()});return()=>{cancelAnimationFrame(rafId)}},[mode,revealLine,revealSeq,content]),mode==="markdown"?error?jsx9("div",{className:"ce-error-box",children:error}):FilePreview?jsx9("div",{ref:shellRef,className:"ce-media-preview-shell",children:jsx9(FilePreview,{id:`md:${projectId??"none"}:${filePath}:${reloadNonce}`,name:basename(filePath),text:content,fileType:"markdown",sourceLineMap:!0,hideViewModeToggle:!0,onLinkClick:onMarkdownLinkClick,resolveImageSrc:resolveMarkdownImageSrc,className:"ce-media-preview-host ce-md-reading-host"},`md:${projectId??"none"}:${filePath}:${reloadNonce}`)}):jsx9("div",{className:"ce-media-state-wrap",children:jsxs7("div",{className:"ce-media-state-card",role:"status",children:[jsx9(TriangleExclamationPoint,{size:22,className:"ce-media-state-icon","aria-hidden":"true"}),jsx9("p",{className:"ce-media-state-desc",children:t("editor.mediaUnavailable")})]})}):mediaOversized?jsx9("div",{className:"ce-media-state-wrap",children:jsxs7("div",{className:"ce-media-state-card",role:"alert",children:[jsx9(TriangleExclamationPoint,{size:22,className:"ce-media-state-icon","aria-hidden":"true"}),jsx9("h3",{className:"ce-media-state-title",children:basename(filePath)}),jsx9("p",{className:"ce-media-state-desc",children:t("editor.mediaOversized",{size:fileSize===0&&mediaLoading?"\u2014":formatBytes(fileSize),limit:formatBytes(524288e3)})}),jsxs7("div",{className:"ce-media-state-actions",children:[jsx9("button",{type:"button",className:"ce-btn",onClick:onOpenExternal,children:t("editor.mediaOpenExternal")}),fileMeta.supportsSourceToggle&&jsx9("button",{type:"button",className:"ce-btn",onClick:onSwitchToSource,children:t("editor.mediaOpenSource")})]})]})}):mediaError?jsx9("div",{className:"ce-media-state-wrap",children:jsxs7("div",{className:"ce-media-state-card",role:"alert",children:[jsx9(CircleExclamationPoint,{size:22,className:"ce-media-state-icon","aria-hidden":"true"}),jsx9("h3",{className:"ce-media-state-title",children:t("editor.mediaLoadFailed")}),jsx9("p",{className:"ce-media-state-desc",children:mediaError}),jsxs7("div",{className:"ce-media-state-actions",children:[jsx9("button",{type:"button",className:"ce-btn ce-btn-primary",onClick:onRetryMedia,children:t("editor.mediaRetry")}),fileMeta.supportsSourceToggle&&jsx9("button",{type:"button",className:"ce-btn",onClick:onSwitchToSource,children:t("editor.mediaOpenSource")})]})]})}):fileMeta.kind==="binary"?jsx9("div",{className:"ce-media-state-wrap",children:jsxs7("div",{className:"ce-media-state-card",role:"status",children:[jsx9(TriangleExclamationPoint,{size:22,className:"ce-media-state-icon","aria-hidden":"true"}),jsx9("h3",{className:"ce-media-state-title",children:t("editor.binaryUnsupportedTitle")}),jsx9("p",{className:"ce-media-state-desc",children:t("editor.binaryUnsupportedDesc",{type:fileMeta.label,size:fileSize===0&&mediaLoading?"\u2014":formatBytes(fileSize)})}),jsxs7("div",{className:"ce-media-state-actions",children:[rawMediaUrl?jsx9("a",{href:rawMediaUrl,download:basename(filePath),className:"ce-btn ce-btn-primary",children:t("editor.binaryDownload")}):null,jsx9("button",{type:"button",className:"ce-btn",onClick:onOpenExternal,children:t("editor.mediaOpenExternal")})]})]})}):FilePreview?mediaLoading?jsx9("div",{className:"ce-media-state-wrap",children:jsx9("div",{className:"ce-media-state-card",role:"status",children:jsx9("p",{className:"ce-media-state-desc",children:t("editor.mediaLoading")})})}):jsx9("div",{className:"ce-media-preview-shell",children:jsx9(FilePreview,{id:`${projectId??"none"}:${filePath}:${reloadNonce}`,name:basename(filePath),...dirtyInlineBytes?{bytes:dirtyInlineBytes}:{url:rawMediaUrl??void 0},size:fileSize,mimeType:fileMeta.mimeType,fileType:fileMeta.previewFileType,className:"ce-media-preview-host",onError:previewErr=>{onMediaError(previewErr.message||t("editor.mediaLoadFailed"))}},`${projectId??"none"}:${filePath}:${reloadNonce}:${isDirty?"dirty":"clean"}`)}):jsx9("div",{className:"ce-media-state-wrap",children:jsxs7("div",{className:"ce-media-state-card",role:"status",children:[jsx9(TriangleExclamationPoint,{size:22,className:"ce-media-state-icon","aria-hidden":"true"}),jsx9("p",{className:"ce-media-state-desc",children:t("editor.mediaUnavailable")}),jsx9("div",{className:"ce-media-state-actions",children:jsx9("button",{type:"button",className:"ce-btn",onClick:onOpenExternal,children:t("editor.mediaOpenExternal")})})]})})}var IMAGE_MIME_TO_EXT=Object.freeze({"image/png":"png","image/jpeg":"jpg","image/jpg":"jpg","image/gif":"gif","image/webp":"webp","image/bmp":"bmp","image/avif":"avif","image/svg+xml":"svg"});function pad2(n){return String(n).padStart(2,"0")}function formatTimestamp(ms){let d=new Date(ms);return[d.getUTCFullYear(),pad2(d.getUTCMonth()+1),pad2(d.getUTCDate()),"-",pad2(d.getUTCHours()),pad2(d.getUTCMinutes()),pad2(d.getUTCSeconds())].join("")}function sanitizeAltFromFileName(fileName){if(!fileName)return"image";let cleaned=fileName.replace(/^.*[\\/]/u,"").replace(/\.[^.]+$/u,"").replace(/[\[\]()<>\\\r\n\t]/gu," ").replace(/\s+/gu," ").trim();return!cleaned||/^image$/iu.test(cleaned)?"image":cleaned.slice(0,64)}function buildPastedImageTarget(currentFilePath,mimeType,originalFileName,nowMs=Date.now(),suffix){let normalizedMime=mimeType.split(";")[0]?.trim().toLowerCase()??"",ext=IMAGE_MIME_TO_EXT[normalizedMime];if(!ext)return null;let normalizedCurrent=currentFilePath.replace(/\\/gu,"/").replace(/^\/+|\/+$/gu,""),slashIdx=normalizedCurrent.lastIndexOf("/"),parentDir=slashIdx>=0?normalizedCurrent.slice(0,slashIdx):"",token=suffix??Math.random().toString(36).slice(2,6).padEnd(4,"0"),fileName=`pasted-${formatTimestamp(nowMs)}-${token}.${ext}`;return{workspacePath:parentDir?`${parentDir}/assets/${fileName}`:`assets/${fileName}`,markdownPath:`./assets/${fileName}`,alt:sanitizeAltFromFileName(originalFileName)}}var SCHEME_RE=/^[a-zA-Z][a-zA-Z0-9+.-]*:/u,CONTROL_CHAR_RE=/[\u0000-\u001f\u007f]/u,SAFE_WORKSPACE_IMAGE_EXTENSIONS=new Set(["png","jpg","jpeg","gif","webp","svg","avif","bmp","ico"]);function getParentDir(posixPath){let normalized=posixPath.replace(/\\/gu,"/").replace(/^\/+|\/+$/gu,""),idx=normalized.lastIndexOf("/");return idx>=0?normalized.slice(0,idx):""}function normalizePosixSegments(rawPath){let segments=rawPath.replace(/\\/gu,"/").split("/"),resolved=[];for(let segment of segments)if(!(!segment||segment===".")){if(segment===".."){if(resolved.length===0)return null;resolved.pop();continue}resolved.push(segment)}return resolved.length===0||resolved[0]===".git"?null:resolved.join("/")}function resolveMarkdownRelativeLink(currentFilePath,rawHref){let trimmed=rawHref.trim();if(!trimmed||CONTROL_CHAR_RE.test(trimmed)||trimmed.startsWith("#")||trimmed.startsWith("//")||SCHEME_RE.test(trimmed))return null;let pathPart=trimmed,hash,hashIdx=pathPart.indexOf("#");if(hashIdx>=0){let rawHash=pathPart.slice(hashIdx+1).trim();rawHash&&(hash=rawHash),pathPart=pathPart.slice(0,hashIdx)}let queryIdx=pathPart.indexOf("?");if(queryIdx>=0&&(pathPart=pathPart.slice(0,queryIdx)),!pathPart)return null;let decoded=pathPart;try{decoded=decodeURIComponent(pathPart)}catch{return null}if(!decoded||CONTROL_CHAR_RE.test(decoded))return null;let baseDir=decoded.startsWith("/")?"":getParentDir(currentFilePath),combined=baseDir?`${baseDir}/${decoded}`:decoded.replace(/^\/+/u,""),normalized=normalizePosixSegments(combined);return normalized?hash?{path:normalized,hash}:{path:normalized}:null}function resolveMarkdownWorkspaceImagePath(currentFilePath,rawSrc){let resolved=resolveMarkdownRelativeLink(currentFilePath,rawSrc);if(!resolved)return null;let dotIdx=resolved.path.lastIndexOf(".");if(dotIdx<0)return null;let ext=resolved.path.slice(dotIdx+1).toLowerCase();return SAFE_WORKSPACE_IMAGE_EXTENSIONS.has(ext)?resolved.path:null}import{useEffect as useEffect7,useRef as useRef7,useState as useState6}from"react";var MARKDOWN_SPLIT_LARGE_FILE_BYTES=512*1024,MARKDOWN_SPLIT_DEBOUNCE_MS=180,utf8Encoder=new TextEncoder;function shouldUseManualMarkdownPreview(content){return utf8Encoder.encode(content).byteLength>MARKDOWN_SPLIT_LARGE_FILE_BYTES}function resolveMarkdownToggleTarget(currentViewerId,target){return target==="split"?currentViewerId===BUILTIN_VIEWER_MARKDOWN_SPLIT?BUILTIN_VIEWER_CODE:BUILTIN_VIEWER_MARKDOWN_SPLIT:currentViewerId===BUILTIN_VIEWER_MARKDOWN?BUILTIN_VIEWER_CODE:BUILTIN_VIEWER_MARKDOWN}import{jsx as jsx10,jsxs as jsxs8}from"react/jsx-runtime";function MarkdownSplitView({projectId,filePath,content,reloadNonce,editorTopLine,onPreviewScrollLine,onMarkdownLinkClick,resolveMarkdownImageSrc,editorNode,FilePreview,SplitPane,t}){let isManualMode=shouldUseManualMarkdownPreview(content),[renderedContent,setRenderedContent]=useState6(content),[manualRefreshSeq,setManualRefreshSeq]=useState6(0),[scrollSyncEnabled,setScrollSyncEnabled]=useState6(!0),previewScrollRef=useRef7(null),syncLockRef=useRef7(null);useEffect7(()=>{if(isManualMode)return;let timer=setTimeout(()=>{setRenderedContent(content)},MARKDOWN_SPLIT_DEBOUNCE_MS);return()=>{clearTimeout(timer)}},[content,isManualMode]),useEffect7(()=>{if(!scrollSyncEnabled||typeof editorTopLine!="number"||editorTopLine<1)return;let container=previewScrollRef.current;if(!container)return;let now=Date.now();if(shouldIgnoreScrollEcho(syncLockRef.current,"editor",now))return;let anchors=collectSourceLineAnchors(container),maxScrollTop=container.scrollHeight-container.clientHeight,nextScrollTop=interpolatePreviewScrollTop(editorTopLine,anchors,maxScrollTop);nextScrollTop!==null&&(Math.abs(container.scrollTop-nextScrollTop)<2||(syncLockRef.current={source:"editor",until:now+120},container.scrollTop=nextScrollTop))},[editorTopLine,renderedContent,scrollSyncEnabled]);let handlePreviewScroll=()=>{if(!scrollSyncEnabled||!onPreviewScrollLine)return;let container=previewScrollRef.current;if(!container)return;let now=Date.now();if(shouldIgnoreScrollEcho(syncLockRef.current,"preview",now))return;let anchors=collectSourceLineAnchors(container),totalLines=renderedContent.split(/\r?\n/u).length,nextLine=interpolateEditorTopLine(container.scrollTop,anchors,totalLines);nextLine!==null&&(syncLockRef.current={source:"preview",until:now+120},onPreviewScrollLine(nextLine))},isPreviewStale=isManualMode&&renderedContent!==content,previewPane=jsxs8("div",{className:"ce-md-split-preview","aria-label":t("editor.viewerMarkdownPreview"),children:[jsx10("div",{className:"ce-md-split-header",children:jsxs8("button",{type:"button",className:"ce-md-sync-btn","aria-pressed":scrollSyncEnabled,"aria-label":t(scrollSyncEnabled?"editor.markdownScrollSyncOn":"editor.markdownScrollSyncOff"),onClick:()=>setScrollSyncEnabled(prev=>!prev),children:[scrollSyncEnabled?jsx10(Link2,{size:12,"aria-hidden":"true"}):jsx10(Link2Off,{size:12,"aria-hidden":"true"}),jsx10("span",{children:t("editor.markdownScrollSync")})]})}),isManualMode?jsxs8("div",{className:"ce-md-split-large-banner",role:"status",children:[jsxs8("span",{className:"ce-md-split-large-text",children:[jsx10(TriangleExclamationPoint,{size:13,"aria-hidden":"true"}),jsx10("span",{children:t("editor.markdownLargeManualHint")})]}),jsxs8("button",{type:"button",className:"ce-btn",disabled:!isPreviewStale,onClick:()=>{setRenderedContent(content),setManualRefreshSeq(n=>n+1)},children:[jsx10(RefreshCw,{size:12,"aria-hidden":"true"}),jsx10("span",{children:t("editor.markdownRefreshPreview")})]})]}):null,FilePreview?jsx10("div",{ref:previewScrollRef,className:"ce-md-split-preview-scroll",onScroll:handlePreviewScroll,children:jsx10(FilePreview,{id:`md-split:${projectId??"none"}:${filePath}:${reloadNonce}:${manualRefreshSeq}`,name:basename(filePath),text:renderedContent,fileType:"markdown",hideViewModeToggle:!0,sourceLineMap:!0,onLinkClick:onMarkdownLinkClick,resolveImageSrc:resolveMarkdownImageSrc,className:"ce-media-preview-host ce-md-reading-host"},`md-split:${projectId??"none"}:${filePath}:${reloadNonce}:${manualRefreshSeq}`)}):jsx10("div",{className:"ce-media-state-wrap",children:jsxs8("div",{className:"ce-media-state-card",role:"status",children:[jsx10(TriangleExclamationPoint,{size:22,className:"ce-media-state-icon","aria-hidden":"true"}),jsx10("p",{className:"ce-media-state-desc",children:t("editor.mediaUnavailable")})]})})]});return SplitPane?jsx10("div",{className:"ce-md-split-shell",children:jsx10(SplitPane,{orientation:"horizontal",className:"ce-md-split-pane",panes:[{id:"md-source",defaultSize:50,minSize:25,content:jsx10("div",{className:"ce-md-split-editor",children:editorNode})},{id:"md-preview",defaultSize:50,minSize:25,content:previewPane}]})}):jsxs8("div",{className:"ce-md-split-shell ce-md-split-fallback",children:[jsx10("div",{className:"ce-md-split-editor",children:editorNode}),previewPane]})}function dispatchVimCommand(command,actions){switch(command){case"save-all":actions.saveAll();return;case"close-tab":actions.closeTab();return;case"nav-back":actions.navigate("back");return;case"nav-forward":actions.navigate("forward");return;case"quick-open":actions.openQuickOpen();return;case"workspace-search":actions.openWorkspaceSearch();return;case"focus-explorer":actions.focusExplorer();return;case"next-tab":actions.cycleTab("next");return;case"prev-tab":actions.cycleTab("prev");return;case"open-vim-cheatsheet":actions.openVimCheatsheet();return;default:{let exhaustiveCheck=command}}}function dispatchEditorVimCommand(command,{sdkRef,editorTabsRef,handleSaveAllDirtyTabsRef,executeHistoryNavigation,closeTab,openVimCheatsheet}){dispatchVimCommand(command,{saveAll:()=>handleSaveAllDirtyTabsRef.current(),closeTab,navigate:executeHistoryNavigation,openQuickOpen:()=>sdkRef.current.commands.execute(`${PLUGIN_ID}:quick-open`),openWorkspaceSearch:()=>sdkRef.current.commands.execute(`${PLUGIN_ID}:open-search`),focusExplorer:()=>sdkRef.current.ui.focusSlot?.("ide-sidebar","file-tree"),cycleTab:direction=>editorTabsRef.current.cycleTab(direction),openVimCheatsheet})}import{jsx as jsx11,jsxs as jsxs9}from"react/jsx-runtime";function EditorMainContent({projectId,sdk,sdkRef,editorTabs,editorTabsRef,activeGroupId,activeFilePathRef,handleSaveAllDirtyTabsRef,handleRequestCloseTabRef,filePath,fileMeta,fileSize,content,language,explicitLanguageOverride,error,isDirty,isLoaded,streaming,statPending,isReadOnlyFile,wrapLines,reloadNonce,isMediaPreviewActive,isMarkdownPreviewActive,isMarkdownSplitActive,isCustomViewerActive,activeViewer,mediaOversized,mediaError,mediaLoading,rawMediaUrl,dirtyInlineBytes,activeConflict,lspProgressActive,fileLspDiagnostics,revealTarget,revealLine,revealColumn,revealSeq,editorActionRequest,CodeEditor,CodeViewer,FilePreview,SplitPane,setReloadNonce,setMediaError,setConflictsByPath,setCursor,setSelection,setVimCheatsheetOpen,selectViewerForActiveTab,handleSave,handleOpenLocation,handleNavigationJump,handleFindReferences,handleEditorMarkersChange,executeHistoryNavigation,inlineDiffPreview,onAcceptInlineDiff,onRejectInlineDiff,onRefineInlineDiff,onRegenerateInlineDiff,onEscalateInlineDiff,t}){let[mdScrollTopLine,setMdScrollTopLine]=useState7(1),[mdScrollToLineReq,setMdScrollToLineReq]=useState7(void 0),handlePreviewScrollLine=useCallback4(line=>{setMdScrollToLineReq(prev=>({line,seq:(prev?.seq??0)+1}))},[]),handleMarkdownLinkClick=useCallback4(href=>{if(/^https?:\/\//iu.test(href)){window.open(href,"_blank","noopener,noreferrer");return}let resolved=resolveMarkdownRelativeLink(filePath,href);resolved&&editorTabsRef.current.openTab(resolved.path)},[editorTabsRef,filePath]),resolveMarkdownImageSrc=useCallback4(src=>{let workspacePath=resolveMarkdownWorkspaceImagePath(filePath,src);if(!workspacePath)return;let fromSdk=sdk.workbench?.files?.getRawUrl?.({path:workspacePath,projectId,...reloadNonce>0?{cacheBust:reloadNonce}:{}});return fromSdk||(buildRawProjectFileUrl(projectId,workspacePath,reloadNonce)??void 0)},[filePath,projectId,reloadNonce,sdk]),handlePasteImage=useCallback4(async file=>{if(!projectId||!filePath||isReadOnlyFile)return null;let target=buildPastedImageTarget(filePath,file.mimeType,file.name);if(!target)return null;try{return await sdkRef.current.worker.call("fs.writeBinaryFile",{path:target.workspacePath,contentBase64:file.dataBase64},{projectId}),sdkRef.current.ui.toast({message:target.workspacePath,tone:"success",durationMs:2200}),{markdownPath:target.markdownPath,alt:target.alt}}catch(err){return sdkRef.current.ui.toast({message:err instanceof Error?err.message:String(err),tone:"error",durationMs:3200}),null}},[filePath,isReadOnlyFile,projectId,sdkRef]);if(isMediaPreviewActive||isMarkdownPreviewActive)return jsx11(EditorMediaPreview,{mode:isMediaPreviewActive?"media":"markdown",projectId,filePath,fileMeta,fileSize,content,error,isDirty,reloadNonce,revealLine,revealSeq,mediaOversized,mediaError,mediaLoading,rawMediaUrl,dirtyInlineBytes,FilePreview,onOpenExternal:()=>{sdk.workbench.files.openPreview({path:filePath})},onSwitchToSource:()=>selectViewerForActiveTab(BUILTIN_VIEWER_CODE),onRetryMedia:()=>{setMediaError(""),setReloadNonce(n=>n+1)},onMediaError:setMediaError,onMarkdownLinkClick:handleMarkdownLinkClick,resolveMarkdownImageSrc,t});if(isCustomViewerActive&&activeViewer?.customViewer){let viewer=activeViewer.customViewer,file={filePath,fileName:basename(filePath),projectId,rawUrl:rawMediaUrl,mimeType:fileMeta.mimeType,sizeBytes:fileSize,onReload:()=>setReloadNonce(n=>n+1)};if(viewer.editableText){if(error)return jsx11("div",{className:"ce-error-box",role:"alert",children:error});if(!isLoaded||streaming||statPending)return jsx11("div",{role:"status",children:t("editor.loadingDocument")});let writable=projectId&&!isReadOnlyFile&&!filePath.startsWith("@external/")&&!fileMeta.isMedia;return jsx11("div",{className:"ce-custom-viewer-shell",children:jsx11(EditableTextViewer,{viewer,file:{...file,content},write:writable?next=>{let tabs=editorTabsRef.current;return sdk.context.getActiveProjectId()!==projectId||tabs.state.activePath!==filePath||activeFilePathRef.current!==filePath?!1:(tabs.updateDraft(filePath,next),!0)}:void 0},JSON.stringify([projectId,filePath,viewer.pluginId,viewer.id,reloadNonce]))})}return jsx11("div",{className:"ce-custom-viewer-shell",children:viewer.render({...file,content:fileMeta.isMedia?void 0:content})})}if(error)return jsx11("div",{className:"ce-error-box",children:error});let editorShell=jsxs9("div",{className:"ce-editor-shell",children:[jsx11(LspProgressBar,{active:lspProgressActive}),CodeEditor?jsx11(CodeEditor,{value:content,filePath,keepCurrentModel:!0,viewStateKey:`${activeGroupId}::${filePath}`,language:explicitLanguageOverride,projectId,readOnly:streaming||statPending||isReadOnlyFile,wrapLines,minimap:!1,height:"100%",revealTarget,contentReady:isLoaded,revealLine,revealColumn,revealSeq,editorActionRequest,diagnostics:fileLspDiagnostics,onChange:nextValue=>{editorTabs.updateDraft(filePath,nextValue),activeConflict&&filePath&&setConflictsByPath(prev=>{if(!(filePath in prev))return prev;let next={...prev};return delete next[filePath],next})},onSave:nextValue=>handleSave(nextValue,!1),onOpenLocation:handleOpenLocation,onNavigationJump:handleNavigationJump,onCursorChange:setCursor,onSelectionChange:setSelection,onScrollLineChange:isMarkdownSplitActive?setMdScrollTopLine:void 0,scrollToLineRequest:isMarkdownSplitActive?mdScrollToLineReq:void 0,onFindReferences:req=>{handleFindReferences(req)},onMarkersChange:handleEditorMarkersChange,inlineDiffPreview,onAcceptInlineDiff,onRejectInlineDiff,onRefineInlineDiff,onRegenerateInlineDiff,onEscalateInlineDiff,onPasteImage:fileMeta.isMarkdown&&!isReadOnlyFile?handlePasteImage:void 0,onVimCommand:command=>dispatchEditorVimCommand(command,{sdkRef,editorTabsRef,handleSaveAllDirtyTabsRef,executeHistoryNavigation,closeTab:()=>{let targetPath=activeFilePathRef.current;targetPath&&targetPath===filePath&&handleRequestCloseTabRef.current(targetPath)},openVimCheatsheet:()=>setVimCheatsheetOpen(!0)})}):jsx11(CodeViewer,{code:content,language,filePath,showLineNumbers:!0,wrapLines,maxHeightClassName:"max-h-full"})]});return isMarkdownSplitActive?jsx11(MarkdownSplitView,{projectId,filePath,content,reloadNonce,editorTopLine:mdScrollTopLine,onPreviewScrollLine:handlePreviewScrollLine,onMarkdownLinkClick:handleMarkdownLinkClick,resolveMarkdownImageSrc,editorNode:editorShell,FilePreview,SplitPane,t},`${projectId??"none"}:${filePath}:${reloadNonce}`):editorShell}import{useEffect as useEffect8,useMemo as useMemo6,useRef as useRef8,useState as useState8}from"react";import{jsx as jsx12,jsxs as jsxs10}from"react/jsx-runtime";function deriveAssociationPattern(filePath){if(!filePath)return null;let normalized=filePath.replace(/\\/gu,"/"),base=normalized.slice(normalized.lastIndexOf("/")+1).trim();if(!base)return null;let dot=base.lastIndexOf(".");return dot>0&&dot<base.length-1?`*${base.slice(dot).toLowerCase()}`:base.toLowerCase()}function LanguagePickerPopover({currentLanguage,isOverridden,filePath,fileAssociations,dynamicRules,onSelect,onSetFileAssociation}){let{t}=usePluginI18n(),[open,setOpen]=useState8(!1),[query,setQuery]=useState8(""),[highlight,setHighlight]=useState8(0),[savingAssoc,setSavingAssoc]=useState8(!1),wrapRef=useRef8(null),triggerRef=useRef8(null),inputRef=useRef8(null),allLanguages=useMemo6(()=>listAvailableLanguageIds(dynamicRules),[dynamicRules]),associationPattern=useMemo6(()=>deriveAssociationPattern(filePath),[filePath]),currentAssociatedLang=useMemo6(()=>!associationPattern||!fileAssociations?null:fileAssociations[associationPattern]??null,[associationPattern,fileAssociations]),filtered=useMemo6(()=>{let q=query.trim().toLowerCase();return q?allLanguages.filter(lang=>lang.includes(q)):allLanguages},[allLanguages,query]);useEffect8(()=>{if(!open)return;inputRef.current?.focus();let onMouseDown=ev=>{let target=ev.target;target&&wrapRef.current&&!wrapRef.current.contains(target)&&setOpen(!1)};return document.addEventListener("mousedown",onMouseDown),()=>document.removeEventListener("mousedown",onMouseDown)},[open]);let closeAndRestore=()=>{setOpen(!1),setQuery(""),triggerRef.current?.focus()},handleKeyDown=ev=>{if(ev.key==="Escape")ev.preventDefault(),closeAndRestore();else if(ev.key==="ArrowDown")ev.preventDefault(),setHighlight(prev=>filtered.length===0?0:(prev+1)%filtered.length);else if(ev.key==="ArrowUp")ev.preventDefault(),setHighlight(prev=>filtered.length===0?0:(prev-1+filtered.length)%filtered.length);else if(ev.key==="Enter"){ev.preventDefault();let target=filtered[highlight];target&&(onSelect(target),closeAndRestore())}};return jsxs10("div",{className:"ce-lang-picker",ref:wrapRef,children:[jsx12(HostTooltip,{content:t("editor.languageModeTitle"),children:jsxs10("button",{ref:triggerRef,type:"button",className:"ce-meta-trigger ce-lang-picker-trigger","aria-haspopup":"listbox","aria-expanded":open,onClick:()=>{setOpen(prev=>!prev),setQuery(""),setHighlight(0)},children:[jsx12("span",{children:currentLanguage||"plaintext"}),isOverridden&&jsx12("span",{className:"ce-lang-picker-dot","aria-hidden":"true"})]})}),open&&jsxs10("div",{className:"ce-lang-picker-popover",role:"dialog","aria-label":t("editor.languageModeTitle"),children:[jsx12("input",{ref:inputRef,type:"text",className:"ce-input ce-lang-picker-search",placeholder:t("editor.languageSearchPlaceholder"),"aria-label":t("editor.languageSearchPlaceholder"),spellCheck:!1,value:query,onChange:ev=>{setQuery(ev.target.value),setHighlight(0)},onKeyDown:handleKeyDown}),isOverridden&&jsx12("button",{type:"button",className:"ce-lang-picker-auto",onClick:()=>{onSelect(null),closeAndRestore()},children:t("editor.languageAutoDetect")}),jsx12("div",{className:"ce-lang-picker-list",role:"listbox",children:filtered.length===0?jsx12("div",{className:"ce-preset-empty",children:t("customLsp.presetNoMatch")}):filtered.map((lang,idx)=>{let selected=lang===currentLanguage;return jsxs10("button",{type:"button",role:"option","aria-selected":selected,className:"ce-lang-picker-option","data-active":idx===highlight,"data-selected":selected,onMouseEnter:()=>setHighlight(idx),onClick:()=>{onSelect(lang),closeAndRestore()},children:[jsx12("span",{children:lang}),selected&&jsx12("span",{"aria-hidden":"true",children:"\u2713"})]},lang)})}),associationPattern&&onSetFileAssociation&&jsxs10("div",{className:"ce-lang-picker-footer",children:[currentLanguage&&currentLanguage!==currentAssociatedLang&&jsx12("button",{type:"button",className:"ce-lang-picker-assoc",disabled:savingAssoc,onClick:()=>{(async()=>{setSavingAssoc(!0);try{await onSetFileAssociation(associationPattern,currentLanguage),closeAndRestore()}finally{setSavingAssoc(!1)}})()},children:t("editor.languageAssociatePattern",{pattern:associationPattern,lang:currentLanguage})}),currentAssociatedLang&&jsx12("button",{type:"button",className:"ce-lang-picker-assoc",disabled:savingAssoc,onClick:()=>{(async()=>{setSavingAssoc(!0);try{await onSetFileAssociation(associationPattern,null),closeAndRestore()}finally{setSavingAssoc(!1)}})()},children:t("editor.languageClearAssociation",{pattern:associationPattern,lang:currentAssociatedLang})})]})]})]})}import{Fragment as Fragment2,jsx as jsx13,jsxs as jsxs11}from"react/jsx-runtime";function EditorMetaFooter({filePath,fileMeta,fileSize,language,isLanguageOverridden,isMediaPreviewActive,isDirty,mtimeMs,cursor,lineCount,fileDiagnosticsCount,totalErrors,totalWarnings,referencesCount,shortcutPrefs,editorExtSnapshot,lspProgress,fileAssociations,dynamicRules,onFocusProblems,onFocusReferences,onToggleVimMode,onOpenVimCheatsheet,onSelectLanguage,onSetFileAssociation,t}){let isVimMode=(shortcutPrefs?.editorKeymapMode??"default")==="vim",showVimHelp=isVimMode&&(editorExtSnapshot?.items.find(it=>it.manifest.id==="builtin.vim-cheatsheet")?.effectiveEnabled??!0);return jsxs11("div",{className:"ce-meta-row",children:[jsxs11("div",{className:"ce-meta-group",children:[jsx13(HostTooltip,{content:t("editor.openProblemsPanel",{count:fileDiagnosticsCount}),children:jsxs11("button",{type:"button",className:"ce-meta-trigger",onClick:onFocusProblems,children:[jsx13(CircleExclamationPoint,{size:11,className:totalErrors>0?"ce-problems-icon--error":void 0,"aria-hidden":"true"}),jsx13("span",{className:totalErrors>0?"ce-diag-count--error":void 0,children:totalErrors}),jsx13(TriangleExclamationPoint,{size:11,className:totalWarnings>0?"ce-problems-icon--warning":void 0,"aria-hidden":"true"}),jsx13("span",{className:totalWarnings>0?"ce-diag-count--warning":void 0,children:totalWarnings})]})}),referencesCount!==null&&jsx13(HostTooltip,{content:t("editor.openReferencesPanel"),children:jsxs11("button",{type:"button",className:"ce-meta-trigger",onClick:onFocusReferences,children:[jsx13(Crosshair,{size:11,"aria-hidden":"true"}),jsx13("span",{children:t("editor.refsCount",{count:referencesCount})})]})}),isMediaPreviewActive?jsxs11(Fragment2,{children:[jsx13("span",{children:t("editor.mediaTypeMeta",{type:fileMeta.label,mime:fileMeta.mimeType})}),jsx13("span",{children:formatBytes(fileSize)})]}):jsxs11(Fragment2,{children:[jsx13("span",{children:t("editor.cursorPosition",{line:cursor.line,column:cursor.column})}),jsx13("span",{children:t("editor.lineCount",{count:lineCount})})]})]}),jsxs11("div",{className:"ce-meta-group",children:[jsx13(HostTooltip,{content:t("editor.vimModeToggleTitle"),children:jsx13("button",{type:"button",className:"ce-meta-trigger ce-vim-toggle","data-active":isVimMode,"aria-pressed":isVimMode,onClick:onToggleVimMode,children:t(isVimMode?"editor.vimModeOn":"editor.vimModeOff")})}),showVimHelp&&jsx13(HostTooltip,{content:t("editor.vimCheatsheetTriggerTitle"),children:jsx13("button",{type:"button",className:"ce-meta-trigger ce-vim-help-btn","aria-label":t("editor.vimCheatsheetTriggerTitle"),onClick:onOpenVimCheatsheet,children:"?"})}),jsx13(LspProgressPill,{items:lspProgress.items,showReady:lspProgress.showReady,t}),filePath&&jsx13(LanguagePickerPopover,{currentLanguage:language,isOverridden:isLanguageOverridden,filePath,fileAssociations,dynamicRules,onSelect:onSelectLanguage,onSetFileAssociation}),mtimeMs?jsx13("span",{children:t("editor.updatedAt",{time:new Date(mtimeMs).toLocaleTimeString()})}):null,jsx13("span",{className:isDirty?"ce-meta-sync--dirty":"ce-meta-sync",children:t(isDirty?"editor.unsavedStatus":"editor.syncedStatus")})]})]})}import{Fragment as Fragment3,jsx as jsx14,jsxs as jsxs12}from"react/jsx-runtime";function EditorStatusBanners({pendingCloseTabPath,closeConfirmRef,externalChange,activeConflict,canSave,saving,onCancelClose,onSaveAndClose,onDiscardAndClose,onReloadExternalChange,onKeepExternalDraft,onSaveToRestoreDeleted,onCloseDeletedTab,onReloadConflict,binaryDocument,onOverwriteConflict,onDismissConflict,t}){return jsxs12(Fragment3,{children:[pendingCloseTabPath&&jsxs12("div",{ref:closeConfirmRef,tabIndex:-1,className:"ce-close-confirm-bar",role:"alertdialog","aria-label":"Unsaved changes confirmation",onKeyDown:e=>{e.key==="Escape"&&(e.stopPropagation(),onCancelClose())},children:[jsxs12("div",{className:"ce-conflict-copy",children:[jsx14(TriangleExclamationPoint,{size:14,"aria-hidden":"true"}),jsx14("span",{children:t("editor.unsavedPrompt",{name:basename(pendingCloseTabPath)})})]}),jsxs12("div",{className:"ce-toolbar-group",children:[canSave&&jsx14("button",{type:"button",className:"ce-btn ce-btn-primary",disabled:saving,onClick:onSaveAndClose,children:t("editor.saveAndClose")}),jsx14("button",{type:"button",className:"ce-btn ce-btn-danger",disabled:saving,onClick:onDiscardAndClose,children:t("editor.discardAndClose")}),jsx14("button",{type:"button",className:"ce-btn",disabled:saving,onClick:onCancelClose,children:t("explorer.cancel")})]})]}),externalChange==="modified"&&jsxs12("div",{className:"ce-conflict-banner",role:"alert",children:[jsxs12("div",{className:"ce-conflict-copy",children:[jsx14(TriangleExclamationPoint,{size:14,"aria-hidden":"true"}),jsx14("span",{children:t("editor.externalModifiedBanner")})]}),jsxs12("div",{className:"ce-toolbar-group",children:[jsx14("button",{type:"button",className:"ce-btn ce-btn-primary",onClick:onReloadExternalChange,children:t("editor.reloadFromDisk")}),jsx14("button",{type:"button",className:"ce-btn",onClick:onKeepExternalDraft,children:t("editor.keepDraft")})]})]}),externalChange==="deleted"&&jsxs12("div",{className:"ce-conflict-banner",role:"alert",children:[jsxs12("div",{className:"ce-conflict-copy",children:[jsx14(TriangleExclamationPoint,{size:14,"aria-hidden":"true"}),jsx14("span",{children:t("editor.externalDeletedBanner")})]}),jsxs12("div",{className:"ce-toolbar-group",children:[canSave&&!binaryDocument&&jsx14("button",{type:"button",className:"ce-btn ce-btn-primary",disabled:saving,onClick:onSaveToRestoreDeleted,children:t("editor.saveToRestore")}),jsx14("button",{type:"button",className:"ce-btn",onClick:onCloseDeletedTab,children:t("editor.closeTab")})]})]}),activeConflict&&jsxs12("div",{className:"ce-conflict-banner",role:"alert",children:[jsxs12("div",{className:"ce-conflict-copy",children:[jsx14(TriangleExclamationPoint,{size:14,"aria-hidden":"true"}),jsx14("span",{children:activeConflict.message})]}),jsxs12("div",{className:"ce-toolbar-group",children:[jsx14("button",{type:"button",className:"ce-btn",onClick:onReloadConflict,children:t("editor.reloadFromDisk")}),!binaryDocument&&jsx14("button",{type:"button",className:"ce-btn ce-btn-danger",disabled:saving,onClick:onOverwriteConflict,children:t("editor.overwriteAnyway")}),jsx14("button",{type:"button",className:"ce-btn",onClick:onDismissConflict,children:t("editor.dismiss")})]})]})]})}import{Fragment as Fragment4}from"react";import{Fragment as Fragment5,jsx as jsx15,jsxs as jsxs13}from"react/jsx-runtime";function EditorToolbar({filePath,pathSegments,fileMeta,fileExt,fileSize,language,streaming,statPending,isDirty,saving,isPinned,copiedPath,wrapLines,canSave,canFindRefs,hasCodeEditor,isCodeEditorActive,isMediaPreviewActive,isMarkdownPreviewActive,isMarkdownSplitActive,availableViewers,activeViewerId,preferredViewerId,openWithOpen,openWithRef,openWithTriggerRef,selection,shortcutPrefs,canSetPreferredFileViewer,getViewerDisplayLabel,onSelectViewer,onToggleOpenWith,onSetPreferredViewer,onSave,onFormat,onAutoFixAll,onFindReferences,onFind,onReplace,onToggleWrap,onOpenDiff,onQuoteToChat,onTogglePin,onCopyPath,onOpenPreview,onReload,t}){return jsxs13("div",{className:"ce-toolbar ce-toolbar--editor",children:[jsxs13("div",{className:"ce-toolbar-path-group",children:[jsx15(HostTooltip,{content:filePath,children:jsx15("nav",{className:"ce-breadcrumbs","aria-label":"File path",children:pathSegments.map((seg,idx)=>{let isLast=idx===pathSegments.length-1;return jsxs13(Fragment4,{children:[idx>0&&jsx15(ChevronRight,{size:11,className:"ce-breadcrumb-sep","aria-hidden":"true"}),jsx15("span",{className:isLast?"ce-breadcrumb-current":"ce-breadcrumb-seg",children:seg})]},`${idx}:${seg}`)})})}),jsx15("span",{className:"ce-toolbar-meta",children:`${isMediaPreviewActive?fileMeta.label:language} \xB7 ${formatBytes(fileSize)}`}),streaming&&jsx15("span",{className:"ce-pill ce-pill--info",children:t("editor.streaming")})]}),jsxs13("div",{className:"ce-toolbar-actions",children:[fileMeta.isMarkdown&&jsxs13(Fragment5,{children:[jsxs13("div",{className:"ce-segmented-toggle",role:"group","aria-label":t("editor.markdownViewModeAria"),children:[jsxs13("button",{type:"button",className:"ce-segmented-btn","data-active":isCodeEditorActive&&!isMarkdownSplitActive,"aria-pressed":isCodeEditorActive&&!isMarkdownSplitActive,onClick:()=>onSelectViewer(BUILTIN_VIEWER_CODE),children:[jsx15(CodeXml,{size:11,"aria-hidden":"true"}),jsx15("span",{children:t("editor.svgSourceMode")})]}),jsxs13("button",{type:"button",className:"ce-segmented-btn","data-active":isMarkdownSplitActive,"aria-pressed":isMarkdownSplitActive,onClick:()=>onSelectViewer(BUILTIN_VIEWER_MARKDOWN_SPLIT),children:[jsx15(Columns2,{size:11,"aria-hidden":"true"}),jsx15("span",{children:t("editor.markdownSplitMode")})]}),jsxs13("button",{type:"button",className:"ce-segmented-btn","data-active":isMarkdownPreviewActive,"aria-pressed":isMarkdownPreviewActive,onClick:()=>onSelectViewer(BUILTIN_VIEWER_MARKDOWN),children:[jsx15(Eye,{size:11,"aria-hidden":"true"}),jsx15("span",{children:t("editor.svgPreviewMode")})]})]}),jsx15("span",{className:"ce-toolbar-divider","aria-hidden":"true"})]}),fileMeta.supportsSourceToggle&&!fileMeta.isMarkdown&&jsxs13(Fragment5,{children:[jsxs13("div",{className:"ce-segmented-toggle",role:"group","aria-label":t("editor.svgViewModeAria"),children:[jsxs13("button",{type:"button",className:"ce-segmented-btn","data-active":isMediaPreviewActive,"aria-pressed":isMediaPreviewActive,onClick:()=>onSelectViewer(BUILTIN_VIEWER_MEDIA),children:[jsx15(Eye,{size:11,"aria-hidden":"true"}),jsx15("span",{children:t("editor.svgPreviewMode")})]}),jsxs13("button",{type:"button",className:"ce-segmented-btn","data-active":isCodeEditorActive,"aria-pressed":isCodeEditorActive,onClick:()=>onSelectViewer(BUILTIN_VIEWER_CODE),children:[jsx15(CodeXml,{size:11,"aria-hidden":"true"}),jsx15("span",{children:t("editor.svgSourceMode")})]})]}),jsx15("span",{className:"ce-toolbar-divider","aria-hidden":"true"})]}),availableViewers.length>=2&&jsxs13(Fragment5,{children:[jsxs13("div",{ref:openWithRef,className:"ce-open-with-wrap",children:[jsx15(HostTooltip,{content:t("editor.openWithAria"),children:jsxs13("button",{ref:openWithTriggerRef,type:"button",className:"ce-btn","aria-haspopup":"menu","aria-expanded":openWithOpen,"aria-label":t("editor.openWithAria"),onClick:onToggleOpenWith,children:[jsx15(Layers,{size:12,"aria-hidden":"true"}),jsx15("span",{children:t("editor.openWith")}),jsx15(ChevronDown,{size:11,"aria-hidden":"true"})]})}),openWithOpen&&jsxs13("div",{className:"ce-open-with-menu",role:"menu",children:[availableViewers.map(viewer=>{let isCurrent=viewer.id===activeViewerId,isDefault=preferredViewerId===viewer.id;return jsxs13("button",{type:"button",role:"menuitemradio","aria-checked":isCurrent,className:"ce-open-with-item","data-active":isCurrent?"true":"false",onClick:()=>onSelectViewer(viewer.id),children:[jsxs13("span",{className:"ce-open-with-item-left",children:[jsx15("span",{className:"ce-open-with-check","aria-hidden":"true",children:isCurrent?jsx15(Check,{size:11}):null}),jsx15("span",{children:getViewerDisplayLabel(viewer)})]}),isDefault&&jsx15("span",{className:"ce-open-with-badge",children:t("editor.viewerDefaultBadge")})]},viewer.id)}),fileExt&&canSetPreferredFileViewer&&jsxs13(Fragment5,{children:[jsx15("div",{className:"ce-open-with-sep",role:"separator"}),jsx15("button",{type:"button",role:"menuitem",className:"ce-open-with-item",onClick:()=>onSetPreferredViewer(fileExt,preferredViewerId===activeViewerId?null:activeViewerId),children:jsx15("span",{className:"ce-open-with-item-left",children:jsx15("span",{children:preferredViewerId===activeViewerId?t("editor.resetDefaultForExt",{ext:fileExt}):t("editor.setDefaultForExt",{ext:fileExt})})})})]})]})]}),jsx15("span",{className:"ce-toolbar-divider","aria-hidden":"true"})]}),(isCodeEditorActive||availableViewers.some(v=>v.id===activeViewerId&&(v.customViewer?.editableText||v.customViewer?.binary==="editable")))&&canSave&&jsx15(HostTooltip,{content:t(isDirty?"editor.saveDirtyTitle":"editor.saveCleanTitle"),children:jsxs13("button",{type:"button",className:isDirty?"ce-btn ce-btn-save-dirty":"ce-btn ce-btn-save-clean",disabled:!isDirty||saving||streaming||statPending,onClick:onSave,children:[jsx15(Save,{size:12,"aria-hidden":"true"}),jsx15("span",{children:t(saving?"editor.saving":"editor.save")})]})}),isCodeEditorActive&&jsxs13(Fragment5,{children:[hasCodeEditor&&!!filePath&&jsxs13(Fragment5,{children:[jsx15(HostTooltip,{content:t("editor.formatTitle"),children:jsxs13("button",{type:"button",className:"ce-btn",disabled:streaming||statPending,onClick:onFormat,children:[jsx15(Sparkles,{size:12,"aria-hidden":"true"}),jsx15("span",{children:t("editor.format")})]})}),jsx15(HostTooltip,{content:t("editor.autoFixAllTitle"),children:jsxs13("button",{type:"button",className:"ce-btn",disabled:streaming||statPending,onClick:onAutoFixAll,children:[jsx15(WandSparkles,{size:12,"aria-hidden":"true"}),jsx15("span",{children:t("editor.autoFixAll")})]})})]}),canFindRefs&&jsx15(HostTooltip,{content:t("editor.refsTitle"),children:jsxs13("button",{type:"button",className:"ce-btn",onClick:onFindReferences,children:[jsx15(Crosshair,{size:12,"aria-hidden":"true"}),jsx15("span",{children:t("editor.refs")})]})}),jsx15("span",{className:"ce-toolbar-divider","aria-hidden":"true"}),hasCodeEditor&&jsxs13(Fragment5,{children:[jsx15(HostTooltip,{content:t("editor.findTitle"),children:jsx15("button",{type:"button",className:"ce-icon-btn",onClick:onFind,"aria-label":t("editor.findTitle"),children:jsx15(Search,{size:12,"aria-hidden":"true"})})}),jsx15(HostTooltip,{content:t("editor.replaceTitle"),children:jsx15("button",{type:"button",className:"ce-icon-btn",disabled:streaming||statPending,onClick:onReplace,"aria-label":t("editor.replaceTitle"),children:jsx15(Replace,{size:12,"aria-hidden":"true"})})}),jsx15("span",{className:"ce-toolbar-divider","aria-hidden":"true"})]}),jsx15(HostTooltip,{content:(()=>{let isMac=detectMacPlatform(),hint=formatEditorShortcutHint("editor.toggleWordWrap",isMac,isMac?"\u2325Z":"Alt+Z",shortcutPrefs);return hint?t("editor.wrapShortcut",{shortcut:hint}):t("editor.wrapTitle")})(),children:jsxs13("button",{type:"button",className:"ce-btn","data-active":wrapLines,onClick:onToggleWrap,"aria-pressed":wrapLines,children:[jsx15(TextWrap,{size:12,"aria-hidden":"true"}),jsx15("span",{children:t("editor.wrap")})]})}),jsx15(HostTooltip,{content:t("editor.diffTitle"),children:jsxs13("button",{type:"button",className:"ce-btn",onClick:onOpenDiff,children:[jsx15(FileDiff,{size:12,"aria-hidden":"true"}),jsx15("span",{children:t("editor.diff")})]})}),jsx15(HostTooltip,{content:t("editor.quoteToChatShortcut",{shortcut:detectMacPlatform()?"\u2318L":"Ctrl+L"}),children:jsxs13("button",{type:"button",className:"ce-btn ce-btn-quote",onClick:onQuoteToChat,children:[jsx15(MessageSquarePlus,{size:12,"aria-hidden":"true"}),jsx15("span",{children:selection?selection.endLine>selection.startLine?t("editor.quoteRangeToChat",{start:selection.startLine,end:selection.endLine}):`${t("editor.quoteToChat")} (L${selection.startLine})`:t("editor.quoteToChat")})]})}),jsx15("span",{className:"ce-toolbar-divider","aria-hidden":"true"})]}),jsx15(HostTooltip,{content:t(isPinned?"editor.unpin":"editor.pin"),children:jsx15("button",{type:"button",className:"ce-icon-btn","data-pinned":isPinned||void 0,onClick:onTogglePin,"aria-label":t(isPinned?"editor.unpin":"editor.pin"),"aria-pressed":isPinned,children:jsx15(Pin,{size:12,"aria-hidden":"true"})})}),jsx15(HostTooltip,{content:t(copiedPath?"editor.copiedPath":"editor.copyPath"),children:jsx15("button",{type:"button",className:"ce-icon-btn","data-copied":copiedPath||void 0,onClick:onCopyPath,"aria-label":t(copiedPath?"editor.copiedPath":"editor.copyPath"),children:copiedPath?jsx15(Check,{size:12,"aria-hidden":"true"}):jsx15(Copy,{size:12,"aria-hidden":"true"})})}),jsx15(HostTooltip,{content:t("editor.openPreview"),children:jsx15("button",{type:"button",className:"ce-icon-btn",onClick:onOpenPreview,"aria-label":t("editor.openPreview"),children:jsx15(ExternalLink,{size:12,"aria-hidden":"true"})})}),jsx15(HostTooltip,{content:t("editor.reload"),children:jsx15("button",{type:"button",className:"ce-icon-btn",onClick:onReload,"aria-label":t("editor.reload"),children:jsx15(RefreshCw,{size:12,"aria-hidden":"true"})})})]})]})}import{Fragment as Fragment6,jsx as jsx16,jsxs as jsxs14}from"react/jsx-runtime";function SinglePaneEditorShell({activeGroupId,actions,filePath,content,navHistory,cursorRef,pendingHistoryNavRef,closeConfirmRef,pendingCloseTabPath,externalChange,diagnosticsByFile,vimCheatsheet,mainContent,saveTab,toolbar,metaFooter,langOverrideKey,canSave,saving,handleFormatDocument,handleQuoteToChat,handleCopyPath,handleSaveAndClose,handleDiscardAndClose,handleSaveAllDirtyTabs,handleRequestCloseTab,handleSelectLanguage,handleSetFileAssociation,triggerEditorAction,togglePin,focusBottomPanel,executeHistoryNavigation,setPendingClosePath,setOpenWithOpen,setWrapLines,setConflictsByPath,t}){let{editorTabs,sdk,setReloadNonce,setVimCheatsheetOpen,handleSave}=mainContent,clearActiveConflict=()=>{setConflictsByPath(prev=>{if(!filePath||!(filePath in prev))return prev;let next={...prev};return delete next[filePath],next})};return jsxs14("div",{className:"ce-surface ce-surface--editor","data-plugin-id":PLUGIN_ID,children:[jsx16(EditorTabBar,{groupId:activeGroupId,isSplit:!1,isActiveGroup:!0,tabs:editorTabs.state.tabs,activePath:editorTabs.state.activePath,onSplitRight:targetPath=>editorTabs.splitGroup(activeGroupId,"horizontal",targetPath),onSplitDown:targetPath=>editorTabs.splitGroup(activeGroupId,"vertical",targetPath),onMoveTab:(fromGroupId,targetPath,targetIndex)=>editorTabs.moveTabBetweenGroups(fromGroupId,activeGroupId,targetPath,targetIndex),diagnosticsByFile,backTarget:navHistory.backTarget,forwardTarget:navHistory.forwardTarget,onNavigateBack:()=>executeHistoryNavigation("back"),onNavigateForward:()=>executeHistoryNavigation("forward"),onSelectTab:targetPath=>{setPendingClosePath(null),filePath&&targetPath!==filePath&&navHistory.recordOrigin({path:filePath,line:cursorRef.current.line,column:cursorRef.current.column},{path:targetPath,line:1,column:1}),pendingHistoryNavRef.current=null,editorTabs.setActiveTab(targetPath)},onRequestCloseTab:handleRequestCloseTab,onCloseOtherTabs:keepPath=>{setPendingClosePath(null),editorTabs.closeOtherTabs(keepPath)},onCloseCleanTabs:()=>{setPendingClosePath(null),editorTabs.closeCleanTabs()},recentlyClosedCount:editorTabs.state.recentlyClosed?.length??0,onReopenLastClosedTab:()=>editorTabs.reopenLastClosedTab(),dirtyCount:editorTabs.state.tabs.filter(tab=>tab.isDirty).length,onSaveAllDirtyTabs:()=>{handleSaveAllDirtyTabs()}}),filePath?jsxs14(Fragment6,{children:[jsx16(EditorToolbar,{...toolbar,onSelectViewer:mainContent.selectViewerForActiveTab,onToggleOpenWith:()=>setOpenWithOpen(prev=>!prev),onSetPreferredViewer:(ext,viewerId)=>{sdk.ui.setPreferredFileViewer?.(ext,viewerId),setOpenWithOpen(!1)},onSave:()=>toolbar.isCodeEditorActive&&mainContent.CodeEditor?triggerEditorAction("save"):void handleSave(content,!1),onFormat:handleFormatDocument,onAutoFixAll:()=>triggerEditorAction("autoFixAll"),onFindReferences:()=>{mainContent.handleFindReferences({path:filePath,line:metaFooter.cursor.line,column:metaFooter.cursor.column})},onFind:()=>triggerEditorAction("find"),onReplace:()=>triggerEditorAction("replace"),onToggleWrap:()=>setWrapLines(v=>!v),onOpenDiff:()=>actions.openDiffSurface(filePath),onQuoteToChat:()=>{handleQuoteToChat()},onTogglePin:()=>togglePin(filePath),onCopyPath:()=>{handleCopyPath()},onOpenPreview:()=>{sdk.workbench.files.openPreview({path:filePath,line:metaFooter.cursor.line})},onReload:()=>setReloadNonce(n=>n+1),t}),jsx16(EditorStatusBanners,{pendingCloseTabPath,closeConfirmRef,externalChange,activeConflict:mainContent.activeConflict,canSave,saving,onCancelClose:()=>setPendingClosePath(null),onSaveAndClose:()=>{handleSaveAndClose()},onDiscardAndClose:handleDiscardAndClose,onReloadExternalChange:()=>{editorTabs.clearExternalChange(filePath),setReloadNonce(n=>n+1)},onKeepExternalDraft:()=>editorTabs.clearExternalChange(filePath),onSaveToRestoreDeleted:()=>{handleSave(content,!0)},onCloseDeletedTab:()=>handleRequestCloseTab(filePath),onReloadConflict:()=>{clearActiveConflict(),setReloadNonce(n=>n+1)},binaryDocument:!!editorTabs.getBuffer(filePath)?.binary,onOverwriteConflict:()=>{handleSave(content,!0)},onDismissConflict:clearActiveConflict,t}),editorTabs.getBuffer(filePath)?.binary&&mainContent.isDirty&&!mainContent.activeViewer?.customViewer?.binary&&jsx16("div",{className:"ce-conflict-banner",role:"status",children:t("editor.binaryInactiveDraft")}),jsx16(BinaryViewerTabs,{projectId:mainContent.projectId,sdk,tabs:editorTabs,activePath:filePath,activeViewer:mainContent.activeViewer?.customViewer,saveTab,reloadNonce:mainContent.reloadNonce}),!mainContent.activeViewer?.customViewer?.binary&&jsx16(EditorMainContent,{...mainContent}),jsx16(EditorMetaFooter,{...metaFooter,onFocusProblems:()=>focusBottomPanel("problems"),onFocusReferences:()=>focusBottomPanel("references"),onToggleVimMode:()=>{let next=(metaFooter.shortcutPrefs?.editorKeymapMode??"default")==="vim"?"default":"vim";sdk.workbench.setEditorKeymapMode?.(next)},onOpenVimCheatsheet:()=>setVimCheatsheetOpen(!0),onSelectLanguage:nextLang=>handleSelectLanguage(langOverrideKey,nextLang),onSetFileAssociation:(pattern,nextLang)=>handleSetFileAssociation(langOverrideKey,pattern,nextLang),t})]}):jsx16("div",{className:"ce-empty-editor",children:t("editor.empty")}),vimCheatsheet]})}import{jsx as jsx17}from"react/jsx-runtime";function EditorGroupGrid({root,activeGroupId,SplitPane,onResizeBranch,renderLeaf}){let isSplit=root.kind==="branch",renderNode=node=>{if(node.kind==="leaf")return renderLeaf(node,{isActiveGroup:node.id===activeGroupId,isSplit});if(SplitPane)return jsx17(SplitPane,{orientation:node.orientation,className:"ce-split-grid-group",onLayoutChanged:sizes=>onResizeBranch(node.id,sizes),panes:node.children.map((child,idx)=>({id:child.id,defaultSize:node.sizes[idx]??100/Math.max(1,node.children.length),minSize:15,content:renderNode(child)}))},node.id);let isHorizontal=node.orientation==="horizontal";return jsx17("div",{className:isHorizontal?"ce-split-fallback ce-split-fallback--row":"ce-split-fallback ce-split-fallback--col",children:node.children.map((child,idx)=>jsx17("div",{className:"ce-split-fallback-cell",style:{flexGrow:node.sizes[idx]??100/Math.max(1,node.children.length),flexBasis:0},children:renderNode(child)},child.id))},node.id)};return jsx17("div",{className:"ce-split-grid-root",children:renderNode(root)})}import{useCallback as useCallback5,useEffect as useEffect9,useMemo as useMemo7,useRef as useRef9,useState as useState9}from"react";var DEFAULT_GROUP_ID="group-1";var groupRevealRequestSeq=0;function nextGroupRevealRequestId(){return groupRevealRequestSeq+=1,groupRevealRequestSeq}function createEmptyBuffer(filePath){return{path:filePath,savedContent:"",draftContent:"",fileSize:0,loaded:!1,isDirty:!1}}function createEmptyEditorGroupsState(){return{root:{kind:"leaf",id:DEFAULT_GROUP_ID,tabs:[],activePath:null},activeGroupId:DEFAULT_GROUP_ID,buffers:{},nextGroupSeq:2,nextBranchSeq:1}}function listGroupLeaves(node){if(node.kind==="leaf")return[node];let leaves=[];for(let child of node.children)leaves.push(...listGroupLeaves(child));return leaves}function findGroupLeaf(node,groupId){if(node.kind==="leaf")return node.id===groupId?node:void 0;for(let child of node.children){let found=findGroupLeaf(child,groupId);if(found)return found}}function getActiveGroup(state){let found=findGroupLeaf(state.root,state.activeGroupId);return found||(listGroupLeaves(state.root)[0]??{kind:"leaf",id:DEFAULT_GROUP_ID,tabs:[],activePath:null})}function isSplitLayout(state){return state.root.kind==="branch"}function getAllOpenPaths(state){let seen=new Set,ordered=[];for(let leaf of listGroupLeaves(state.root))for(let tabPath of leaf.tabs)seen.has(tabPath)||(seen.add(tabPath),ordered.push(tabPath));return ordered}function getGroupTabEntries(state,group){return group.tabs.map(tabPath=>{let buf=state.buffers[tabPath]??createEmptyBuffer(tabPath),revealTarget=group.revealByPath?.[tabPath];return{path:tabPath,savedContent:buf.savedContent,draftContent:buf.draftContent,mtimeMs:buf.mtimeMs,fileSize:buf.fileSize,loaded:buf.loaded,isDirty:buf.isDirty,externalChange:buf.externalChange,...revealTarget?{revealLine:revealTarget.line,revealColumn:revealTarget.column,revealTarget,revealSeq:revealTarget.requestId}:{revealSeq:0}}})}function normalizeSizes(sizes,count){if(count<=0)return[];if(count===1)return[100];let raw=Array.from({length:count},(_,idx)=>{let value=sizes[idx];return typeof value=="number"&&Number.isFinite(value)&&value>0?value:100/count}),total=raw.reduce((acc,v)=>acc+v,0);if(total<=0)return Array.from({length:count},()=>Math.round(100/count*100)/100);let scaled=raw.map(v=>Math.max(10,v/total*100)),scaledSum=scaled.reduce((acc,v)=>acc+v,0),rounded=scaled.map(v=>Math.round(v/scaledSum*1e4)/100),drift=Math.round((100-rounded.reduce((acc,v)=>acc+v,0))*100)/100;return rounded.length>0&&Math.abs(drift)>0&&(rounded[rounded.length-1]=Math.round(((rounded[rounded.length-1]??0)+drift)*100)/100),rounded}function collectReferencedPaths(node,out=new Set){if(node.kind==="leaf"){for(let p of node.tabs)out.add(p);return out}for(let child of node.children)collectReferencedPaths(child,out);return out}function pruneUnusedBuffers(root,buffers){let referenced=collectReferencedPaths(root),pruned=!1,next={};for(let[key,buf]of Object.entries(buffers))referenced.has(key)?next[key]=buf:pruned=!0;return pruned?next:buffers}function ensureBuffer(buffers,filePath){return buffers[filePath]?buffers:{...buffers,[filePath]:createEmptyBuffer(filePath)}}function mapLeaves(node,fn){if(node.kind==="leaf")return fn(node);let changed=!1,nextChildren=node.children.map(child=>{let updated=mapLeaves(child,fn);return updated!==child&&(changed=!0),updated});return changed?{...node,children:nextChildren}:node}function updateLeafById(node,groupId,fn){return mapLeaves(node,leaf=>leaf.id===groupId?fn(leaf):leaf)}function removeLeafAndCollapse(node,targetGroupId){if(node.kind==="leaf")return node.id===targetGroupId?null:node;let keptChildren=[],keptSizes=[],changed=!1;for(let i=0;i<node.children.length;i+=1){let child=node.children[i];if(!child)continue;let updated=removeLeafAndCollapse(child,targetGroupId);updated!==child&&(changed=!0),updated!==null&&(keptChildren.push(updated),keptSizes.push(node.sizes[i]??100/node.children.length))}return changed?keptChildren.length===0?null:keptChildren.length===1?keptChildren[0]??null:{...node,children:keptChildren,sizes:normalizeSizes(keptSizes,keptChildren.length)}:node}function collapseEmptySplitLeaves(root){let leaves=listGroupLeaves(root);if(leaves.length<=1)return root;let current=root;for(let leaf of leaves){if(listGroupLeaves(current).length<=1)break;if(leaf.tabs.length===0){let next=removeLeafAndCollapse(current,leaf.id);next&&(current=next)}}return current}function resolveValidActiveGroupId(root,preferredGroupId,previousLeaves,removedGroupId){if(findGroupLeaf(root,preferredGroupId))return preferredGroupId;let remaining=listGroupLeaves(root);if(previousLeaves&&removedGroupId){let oldIdx=previousLeaves.findIndex(l=>l.id===removedGroupId);if(oldIdx>=0){let candidate=remaining[Math.min(oldIdx,remaining.length-1)]??remaining[remaining.length-1];if(candidate)return candidate.id}}return remaining[0]?.id??DEFAULT_GROUP_ID}function appendRecentlyClosed2(existing,additions){if(additions.length===0)return existing;let next=existing?existing.slice():[];for(let entry of additions){let prevIdx=next.findIndex(item=>item.path===entry.path);prevIdx>=0&&next.splice(prevIdx,1),next.push(entry)}return next.length>20?next.slice(next.length-20):next}function removePathFromRecentlyClosed2(existing,filePath){if(!existing||existing.length===0||!existing.some(item=>item.path===filePath))return existing;let filtered=existing.filter(item=>item.path!==filePath);return filtered.length>0?filtered:void 0}function buildRevealTarget(filePath,revealLine,revealColumn,range){let normalizedLine=typeof revealLine=="number"&&Number.isFinite(revealLine)&&revealLine>0?Math.trunc(revealLine):void 0;if(!normalizedLine)return;let normalizedCol=typeof revealColumn=="number"&&Number.isFinite(revealColumn)&&revealColumn>0?Math.trunc(revealColumn):1,normalizedEndLine=typeof range?.endLine=="number"&&Number.isFinite(range.endLine)&&range.endLine>0?Math.max(normalizedLine,Math.trunc(range.endLine)):void 0,normalizedEndCol=typeof range?.endColumn=="number"&&Number.isFinite(range.endColumn)&&range.endColumn>0?Math.trunc(range.endColumn):void 0;return{path:filePath,line:normalizedLine,column:normalizedCol,...normalizedEndLine!==void 0?{endLine:normalizedEndLine}:{},...normalizedEndCol!==void 0?{endColumn:normalizedEndCol}:{},requestId:nextGroupRevealRequestId()}}function normalizePathSlashes(raw){return raw.replace(/\\/gu,"/").replace(/^\/+|\/+$/gu,"")}function focusGroup(state,groupId){return state.activeGroupId===groupId||!findGroupLeaf(state.root,groupId)?state:{...state,activeGroupId:groupId}}function focusAdjacentGroup(state,direction){let leaves=listGroupLeaves(state.root);if(leaves.length<=1)return state;let currentIdx=leaves.findIndex(l=>l.id===state.activeGroupId),nextIdx=currentIdx<0?0:(currentIdx+(direction==="next"?1:-1)+leaves.length)%leaves.length,target=leaves[nextIdx];return target?focusGroup(state,target.id):state}function openFileInGroup(state,filePath,options){if(!filePath)return state;let targetGroupId=options?.groupId??state.activeGroupId,targetLeaf=findGroupLeaf(state.root,targetGroupId)??getActiveGroup(state),revealTarget=buildRevealTarget(filePath,options?.revealLine,options?.revealColumn,options?.range),nextRecentlyClosed=removePathFromRecentlyClosed2(state.recentlyClosed,filePath),nextBuffers=ensureBuffer(state.buffers,filePath),nextRoot=updateLeafById(state.root,targetLeaf.id,leaf=>{let exists=leaf.tabs.includes(filePath),nextTabs=leaf.tabs.slice();if(!exists){if(nextTabs.length>=24){let evictIdx=nextTabs.findIndex(p=>p!==leaf.activePath&&!nextBuffers[p]?.isDirty);evictIdx>=0&&nextTabs.splice(evictIdx,1)}nextTabs=[...nextTabs,filePath]}let nextRevealByPath=revealTarget?{...leaf.revealByPath??{},[filePath]:revealTarget}:leaf.revealByPath;return exists&&leaf.activePath===filePath&&!revealTarget&&leaf.revealByPath===nextRevealByPath?leaf:{...leaf,tabs:nextTabs,activePath:filePath,...nextRevealByPath?{revealByPath:nextRevealByPath}:{}}}),prunedBuffers=pruneUnusedBuffers(nextRoot,nextBuffers);return{...state,root:nextRoot,activeGroupId:targetLeaf.id,buffers:prunedBuffers,...nextRecentlyClosed?{recentlyClosed:nextRecentlyClosed}:{recentlyClosed:void 0}}}function insertSplitLeaf(node,sourceGroupId,orientation,newLeaf,newBranchId){if(node.kind==="leaf")return node.id!==sourceGroupId?{node,usedNewBranch:!1,inserted:!1}:{node:{kind:"branch",id:newBranchId,orientation,sizes:[50,50],children:[node,newLeaf]},usedNewBranch:!0,inserted:!0};let directIdx=node.children.findIndex(child=>child.kind==="leaf"&&child.id===sourceGroupId);if(directIdx>=0&&node.orientation===orientation){let nextChildren=node.children.slice();nextChildren.splice(directIdx+1,0,newLeaf);let nextSizes=node.sizes.slice(),sourceSize=nextSizes[directIdx]??100/node.children.length,half=Math.round(sourceSize/2*100)/100;return nextSizes.splice(directIdx,1,half,Math.round((sourceSize-half)*100)/100),{node:{...node,children:nextChildren,sizes:normalizeSizes(nextSizes,nextChildren.length)},usedNewBranch:!1,inserted:!0}}for(let i=0;i<node.children.length;i+=1){let child=node.children[i];if(!child)continue;let res=insertSplitLeaf(child,sourceGroupId,orientation,newLeaf,newBranchId);if(res.inserted){let nextChildren=node.children.slice();return nextChildren[i]=res.node,{node:{...node,children:nextChildren},usedNewBranch:res.usedNewBranch,inserted:!0}}}return{node,usedNewBranch:!1,inserted:!1}}function splitGroup(state,sourceGroupId,orientation,filePath){if(listGroupLeaves(state.root).length>=8)return state;let sourceLeaf=findGroupLeaf(state.root,sourceGroupId);if(!sourceLeaf)return state;let targetPath=filePath??sourceLeaf.activePath;if(!targetPath)return state;let newGroupId=`group-${state.nextGroupSeq}`,newBranchId=`branch-${state.nextBranchSeq}`,newLeaf={kind:"leaf",id:newGroupId,tabs:[targetPath],activePath:targetPath},result=insertSplitLeaf(state.root,sourceGroupId,orientation,newLeaf,newBranchId);if(!result.inserted)return state;let nextBuffers=ensureBuffer(state.buffers,targetPath),nextRecentlyClosed=removePathFromRecentlyClosed2(state.recentlyClosed,targetPath);return{...state,root:result.node,activeGroupId:newGroupId,buffers:nextBuffers,...nextRecentlyClosed?{recentlyClosed:nextRecentlyClosed}:{recentlyClosed:void 0},nextGroupSeq:state.nextGroupSeq+1,nextBranchSeq:result.usedNewBranch?state.nextBranchSeq+1:state.nextBranchSeq}}function closeGroup(state,groupId){let prevLeaves=listGroupLeaves(state.root);if(prevLeaves.length<=1)return state;let nextRoot=removeLeafAndCollapse(state.root,groupId);if(!nextRoot)return state;let nextActiveGroupId=resolveValidActiveGroupId(nextRoot,state.activeGroupId,prevLeaves,groupId);return{...state,root:nextRoot,activeGroupId:nextActiveGroupId,buffers:pruneUnusedBuffers(nextRoot,state.buffers)}}function closeTabInGroup(state,groupId,filePath,cursor){let leaf=findGroupLeaf(state.root,groupId);if(!leaf)return state;let idx=leaf.tabs.indexOf(filePath);if(idx<0)return state;let prevLeaves=listGroupLeaves(state.root),nextTabs=leaf.tabs.filter(p=>p!==filePath),nextActivePath=leaf.activePath;leaf.activePath===filePath&&(nextActivePath=nextTabs[idx]??nextTabs[idx-1]??null);let nextRoot=updateLeafById(state.root,groupId,current=>{let nextReveal=current.revealByPath;if(nextReveal&&filePath in nextReveal){let copy={...nextReveal};delete copy[filePath],nextReveal=Object.keys(copy).length>0?copy:void 0}return{...current,tabs:nextTabs,activePath:nextActivePath,...nextReveal?{revealByPath:nextReveal}:{revealByPath:void 0}}});nextRoot=collapseEmptySplitLeaves(nextRoot);let nextActiveGroupId=resolveValidActiveGroupId(nextRoot,state.activeGroupId,prevLeaves,groupId),buf=state.buffers[filePath],closedEntry=!isTransientExternalTabPath(filePath)&&buf?.externalChange!=="deleted"?{path:filePath,...cursor&&cursor.line>0?{line:Math.trunc(cursor.line)}:{},...cursor&&cursor.line>0&&cursor.column>0?{column:Math.trunc(cursor.column)}:{}}:null,nextRecentlyClosed=closedEntry?appendRecentlyClosed2(state.recentlyClosed,[closedEntry]):state.recentlyClosed;return{...state,root:nextRoot,activeGroupId:nextActiveGroupId,buffers:pruneUnusedBuffers(nextRoot,state.buffers),...nextRecentlyClosed?{recentlyClosed:nextRecentlyClosed}:{recentlyClosed:void 0}}}function closeOtherTabsInGroup(state,groupId,keepPath){let leaf=findGroupLeaf(state.root,groupId);if(!leaf)return state;let closed=[],nextTabs=leaf.tabs.filter(p=>p===keepPath||state.buffers[p]?.isDirty?!0:(isTransientExternalTabPath(p)||closed.push({path:p}),!1));if(nextTabs.length===leaf.tabs.length)return state;let nextActivePath=nextTabs.includes(keepPath)?keepPath:nextTabs[nextTabs.length-1]??null,nextRoot=updateLeafById(state.root,groupId,current=>({...current,tabs:nextTabs,activePath:nextActivePath})),nextRecentlyClosed=appendRecentlyClosed2(state.recentlyClosed,closed);return{...state,root:nextRoot,buffers:pruneUnusedBuffers(nextRoot,state.buffers),...nextRecentlyClosed?{recentlyClosed:nextRecentlyClosed}:{recentlyClosed:void 0}}}function closeTabsToRightInGroup(state,groupId,anchorPath){let leaf=findGroupLeaf(state.root,groupId);if(!leaf)return state;let anchorIdx=leaf.tabs.indexOf(anchorPath);if(anchorIdx<0||anchorIdx>=leaf.tabs.length-1)return state;let closed=[],nextTabs=leaf.tabs.filter((p,idx)=>idx<=anchorIdx||state.buffers[p]?.isDirty?!0:(isTransientExternalTabPath(p)||closed.push({path:p}),!1));if(nextTabs.length===leaf.tabs.length)return state;let nextActivePath=leaf.activePath&&nextTabs.includes(leaf.activePath)?leaf.activePath:anchorPath,nextRoot=updateLeafById(state.root,groupId,current=>({...current,tabs:nextTabs,activePath:nextActivePath})),nextRecentlyClosed=appendRecentlyClosed2(state.recentlyClosed,closed);return{...state,root:nextRoot,buffers:pruneUnusedBuffers(nextRoot,state.buffers),...nextRecentlyClosed?{recentlyClosed:nextRecentlyClosed}:{recentlyClosed:void 0}}}function closeCleanTabsInGroup(state,groupId){let leaf=findGroupLeaf(state.root,groupId);if(!leaf)return state;let prevLeaves=listGroupLeaves(state.root),closed=[],nextTabs=leaf.tabs.filter(p=>state.buffers[p]?.isDirty?!0:(isTransientExternalTabPath(p)||closed.push({path:p}),!1));if(nextTabs.length===leaf.tabs.length)return state;let nextActivePath=leaf.activePath&&nextTabs.includes(leaf.activePath)?leaf.activePath:nextTabs[nextTabs.length-1]??null,nextRoot=updateLeafById(state.root,groupId,current=>({...current,tabs:nextTabs,activePath:nextActivePath}));nextRoot=collapseEmptySplitLeaves(nextRoot);let nextActiveGroupId=resolveValidActiveGroupId(nextRoot,state.activeGroupId,prevLeaves,groupId),nextRecentlyClosed=appendRecentlyClosed2(state.recentlyClosed,closed);return{...state,root:nextRoot,activeGroupId:nextActiveGroupId,buffers:pruneUnusedBuffers(nextRoot,state.buffers),...nextRecentlyClosed?{recentlyClosed:nextRecentlyClosed}:{recentlyClosed:void 0}}}function moveTabBetweenGroups(state,fromGroupId,toGroupId,filePath,targetIndex){let fromLeaf=findGroupLeaf(state.root,fromGroupId),toLeaf=findGroupLeaf(state.root,toGroupId);if(!fromLeaf||!toLeaf||!fromLeaf.tabs.includes(filePath))return state;if(fromGroupId===toGroupId){let currentIdx=fromLeaf.tabs.indexOf(filePath),without=fromLeaf.tabs.filter(p=>p!==filePath),adjustedIndex=targetIndex===void 0?without.length:currentIdx>=0&&currentIdx<targetIndex?targetIndex-1:targetIndex,boundedIdx2=Math.max(0,Math.min(without.length,adjustedIndex));if(boundedIdx2===currentIdx)return state;without.splice(boundedIdx2,0,filePath);let nextRoot2=updateLeafById(state.root,fromGroupId,leaf=>({...leaf,tabs:without,activePath:filePath}));return{...state,root:nextRoot2,activeGroupId:fromGroupId}}let prevLeaves=listGroupLeaves(state.root),fromIdx=fromLeaf.tabs.indexOf(filePath),nextFromTabs=fromLeaf.tabs.filter(p=>p!==filePath),nextFromActive=fromLeaf.activePath===filePath?nextFromTabs[fromIdx]??nextFromTabs[fromIdx-1]??null:fromLeaf.activePath,toWithout=toLeaf.tabs.filter(p=>p!==filePath),boundedIdx=targetIndex===void 0?toWithout.length:Math.max(0,Math.min(toWithout.length,targetIndex));toWithout.splice(boundedIdx,0,filePath);let nextRoot=updateLeafById(state.root,fromGroupId,leaf=>({...leaf,tabs:nextFromTabs,activePath:nextFromActive}));nextRoot=updateLeafById(nextRoot,toGroupId,leaf=>({...leaf,tabs:toWithout,activePath:filePath})),nextRoot=collapseEmptySplitLeaves(nextRoot);let nextActiveGroupId=resolveValidActiveGroupId(nextRoot,toGroupId,prevLeaves,fromGroupId);return{...state,root:nextRoot,activeGroupId:nextActiveGroupId,buffers:pruneUnusedBuffers(nextRoot,state.buffers)}}function updateBranchSizes(node,branchId,sizes){if(node.kind==="leaf")return node;if(node.id===branchId)return{...node,sizes:normalizeSizes(sizes,node.children.length)};let changed=!1,nextChildren=node.children.map(child=>{let updated=updateBranchSizes(child,branchId,sizes);return updated!==child&&(changed=!0),updated});return changed?{...node,children:nextChildren}:node}function resizeBranch(state,branchId,sizes){let nextRoot=updateBranchSizes(state.root,branchId,sizes);return nextRoot===state.root?state:{...state,root:nextRoot}}function reopenLastClosedTabInActiveGroup(state){let stack=state.recentlyClosed;if(!stack||stack.length===0)return{state,reopenedPath:null};let activeGroup=getActiveGroup(state),activeOpenSet=new Set(activeGroup.tabs),remaining=stack.slice();for(;remaining.length>0;){let entry=remaining.pop();if(!entry||activeOpenSet.has(entry.path))continue;let baseState={...state,recentlyClosed:remaining.length>0?remaining:void 0};return{state:openFileInGroup(baseState,entry.path,{groupId:activeGroup.id,revealLine:entry.line,revealColumn:entry.column}),reopenedPath:entry.path}}return{state:{...state,recentlyClosed:void 0},reopenedPath:null}}function cycleTabInActiveGroup(state,direction){let activeGroup=getActiveGroup(state);if(activeGroup.tabs.length<=1)return state;let activeIdx=activeGroup.activePath?activeGroup.tabs.indexOf(activeGroup.activePath):-1,nextIdx=activeIdx<0?direction==="next"?0:activeGroup.tabs.length-1:(activeIdx+(direction==="next"?1:-1)+activeGroup.tabs.length)%activeGroup.tabs.length,target=activeGroup.tabs[nextIdx];return!target||target===activeGroup.activePath?state:openFileInGroup(state,target,{groupId:activeGroup.id})}function activateTabByIndexInActiveGroup(state,oneBasedIndex){if(!Number.isInteger(oneBasedIndex)||oneBasedIndex<1)return state;let activeGroup=getActiveGroup(state),target=activeGroup.tabs[oneBasedIndex-1];return!target||target===activeGroup.activePath?state:openFileInGroup(state,target,{groupId:activeGroup.id})}function markBufferLoaded(state,filePath,content,options){let existing=state.buffers[filePath];if(!existing||existing.binary)return state;let nextDraft=options?.forceReload||!existing.isDirty?content:existing.draftContent,nextDirty=nextDraft!==content;return{...state,buffers:{...state.buffers,[filePath]:{...existing,savedContent:content,draftContent:nextDraft,mtimeMs:options?.mtimeMs??existing.mtimeMs,fileSize:options?.fileSize??existing.fileSize,loaded:!0,isDirty:nextDirty,externalChange:void 0}}}}function updateBufferStat(state,filePath,options){let existing=state.buffers[filePath];return!existing||existing.binary?state:{...state,buffers:{...state.buffers,[filePath]:{...existing,mtimeMs:options.mtimeMs??existing.mtimeMs,fileSize:options.fileSize??existing.fileSize}}}}function updateBufferDraft(state,filePath,nextDraft){let existing=state.buffers[filePath];return!existing||existing.binary||existing.draftContent===nextDraft?state:{...state,buffers:{...state.buffers,[filePath]:{...existing,draftContent:nextDraft,isDirty:nextDraft!==existing.savedContent}}}}function markBufferSaved(state,filePath,savedContent,options){let existing=state.buffers[filePath];return!existing||existing.binary?state:{...state,buffers:{...state.buffers,[filePath]:{...existing,savedContent,draftContent:savedContent,mtimeMs:options?.mtimeMs??existing.mtimeMs,fileSize:options?.fileSize??existing.fileSize,loaded:!0,isDirty:!1,externalChange:void 0}}}}function markBufferExternalChange(state,filePath,kind){let existing=state.buffers[filePath];return!existing||existing.externalChange===kind?state:{...state,buffers:{...state.buffers,[filePath]:{...existing,externalChange:kind}}}}function clearBufferExternalChange(state,filePath){let existing=state.buffers[filePath];return!existing||existing.externalChange===void 0?state:{...state,buffers:{...state.buffers,[filePath]:{...existing,externalChange:void 0}}}}function findDirtyBuffersByPrefix(state,targetPath){return Object.values(state.buffers).filter(buf=>buf.isDirty&&matchesPathOrPrefix2(buf.path,targetPath))}function renamePathAcrossGroups(state,fromPath,toPath){let normFrom=normalizePathSlashes(fromPath),normTo=normalizePathSlashes(toPath);if(!normFrom||!normTo||normFrom===normTo)return state;let prefix=`${normFrom}/`,remap=p=>{let norm=normalizePathSlashes(p);return norm===normFrom?normTo:norm.startsWith(prefix)?`${normTo}/${norm.slice(prefix.length)}`:p},changed=!1,nextRoot=mapLeaves(state.root,leaf=>{let leafChanged=!1,seen=new Set,nextTabs=[];for(let p of leaf.tabs){let nextPath=remap(p);nextPath!==p&&(leafChanged=!0),seen.has(nextPath)||(seen.add(nextPath),nextTabs.push(nextPath))}let nextActive=leaf.activePath?remap(leaf.activePath):null;return nextActive!==leaf.activePath&&(leafChanged=!0),leafChanged?(changed=!0,{...leaf,tabs:nextTabs,activePath:nextActive}):leaf}),nextBuffers={};for(let[key,buf]of Object.entries(state.buffers)){let nextKey=remap(key);nextKey!==key&&(changed=!0),nextBuffers[nextKey]||(nextBuffers[nextKey]=nextKey===key?buf:{...buf,path:nextKey})}let nextRecentlyClosed=state.recentlyClosed;if(state.recentlyClosed&&state.recentlyClosed.length>0){let remappedClosed=[];for(let item of state.recentlyClosed){let nextPath=remap(item.path);nextPath!==item.path&&(changed=!0);let prevIdx=remappedClosed.findIndex(existing=>existing.path===nextPath);prevIdx>=0&&remappedClosed.splice(prevIdx,1),remappedClosed.push(nextPath===item.path?item:{...item,path:nextPath})}nextRecentlyClosed=remappedClosed}return changed?{...state,root:nextRoot,buffers:nextBuffers,...nextRecentlyClosed?{recentlyClosed:nextRecentlyClosed}:{recentlyClosed:void 0}}:state}function closePathsByPrefixAcrossGroups(state,targetPath){let normTarget=normalizePathSlashes(targetPath);if(!normTarget)return state;let prevLeaves=listGroupLeaves(state.root),changed=!1,nextRoot=mapLeaves(state.root,leaf=>{let firstClosedIdx=leaf.tabs.findIndex(p=>matchesPathOrPrefix2(p,normTarget));if(firstClosedIdx<0)return leaf;changed=!0;let nextTabs=leaf.tabs.filter(p=>!matchesPathOrPrefix2(p,normTarget)),nextActive=leaf.activePath;return nextActive&&matchesPathOrPrefix2(nextActive,normTarget)&&(nextActive=nextTabs[firstClosedIdx]??nextTabs[firstClosedIdx-1]??null),{...leaf,tabs:nextTabs,activePath:nextActive}}),nextRecentlyClosed=state.recentlyClosed?state.recentlyClosed.filter(item=>!matchesPathOrPrefix2(item.path,normTarget)):void 0,closedPruned=!!state.recentlyClosed&&nextRecentlyClosed!==void 0&&nextRecentlyClosed.length!==state.recentlyClosed?.length;if(!changed&&!closedPruned)return state;nextRoot=collapseEmptySplitLeaves(nextRoot);let nextActiveGroupId=resolveValidActiveGroupId(nextRoot,state.activeGroupId,prevLeaves);return{...state,root:nextRoot,activeGroupId:nextActiveGroupId,buffers:pruneUnusedBuffers(nextRoot,state.buffers),...nextRecentlyClosed&&nextRecentlyClosed.length>0?{recentlyClosed:nextRecentlyClosed}:{recentlyClosed:void 0}}}function serializeNode(node){if(node.kind==="leaf"){let tabs=node.tabs.filter(p=>!isTransientExternalTabPath(p)).slice(0,24),activePath=node.activePath&&tabs.includes(node.activePath)?node.activePath:tabs[tabs.length-1]??null;return{kind:"leaf",id:node.id,tabs,activePath}}return{kind:"branch",id:node.id,orientation:node.orientation,sizes:normalizeSizes(node.sizes,node.children.length),children:node.children.map(serializeNode)}}function serializeEditorGroups(state){return{version:2,root:serializeNode(state.root),activeGroupId:state.activeGroupId}}function editorGroupsPersistenceKey(state){return JSON.stringify(serializeEditorGroups(state))}function parsePersistedNode(raw){if(!raw||typeof raw!="object")return null;let obj=raw;if(obj.kind==="leaf"){let id=typeof obj.id=="string"&&obj.id.trim()?obj.id.trim():DEFAULT_GROUP_ID,rawTabs=Array.isArray(obj.tabs)?obj.tabs:[],tabs=[],seen=new Set;for(let item of rawTabs){if(typeof item!="string")continue;let trimmed=item.trim();if(!(!trimmed||isTransientExternalTabPath(trimmed)||seen.has(trimmed))&&(seen.add(trimmed),tabs.push(trimmed),tabs.length>=24))break}let rawActive=typeof obj.activePath=="string"?obj.activePath.trim():"",activePath=rawActive&&tabs.includes(rawActive)?rawActive:tabs[tabs.length-1]??null;return{kind:"leaf",id,tabs,activePath}}if(obj.kind==="branch"){let orientation=obj.orientation==="vertical"?"vertical":"horizontal",id=typeof obj.id=="string"&&obj.id.trim()?obj.id.trim():"branch-1",rawChildren=Array.isArray(obj.children)?obj.children:[],children=[];for(let child of rawChildren){let parsed=parsePersistedNode(child);parsed&&children.push(parsed)}if(children.length===0)return null;if(children.length===1)return children[0]??null;let rawSizes=Array.isArray(obj.sizes)?obj.sizes.filter(n=>typeof n=="number"&&Number.isFinite(n)):[];return{kind:"branch",id,orientation,sizes:normalizeSizes(rawSizes,children.length),children}}return null}function parsePersistedEditorGroups(raw){if(!raw||typeof raw!="object")return null;let obj=raw;if(obj.version===2){let parsedRoot=parsePersistedNode(obj.root);if(!parsedRoot)return null;let leaves=listGroupLeaves(parsedRoot),rawActiveGroupId=typeof obj.activeGroupId=="string"?obj.activeGroupId.trim():"",activeGroupId=rawActiveGroupId&&leaves.some(l=>l.id===rawActiveGroupId)?rawActiveGroupId:leaves[0]?.id??DEFAULT_GROUP_ID;return{version:2,root:parsedRoot,activeGroupId}}let legacy=parsePersistedEditorTabs(raw);return legacy?{version:2,root:{kind:"leaf",id:DEFAULT_GROUP_ID,tabs:legacy.paths,activePath:legacy.activePath},activeGroupId:DEFAULT_GROUP_ID}:null}function maxNumericSuffix(ids,prefix){let max=0;for(let id of ids)if(id.startsWith(prefix)){let n=Number.parseInt(id.slice(prefix.length),10);Number.isFinite(n)&&n>max&&(max=n)}return max}function collectBranchIds(node,out=[]){if(node.kind==="branch"){out.push(node.id);for(let child of node.children)collectBranchIds(child,out)}return out}function hydrateEditorGroups(current,persisted){if(getAllOpenPaths(current).length>0)return current;let leaves=listGroupLeaves(persisted.root),buffers={};for(let leaf of leaves)for(let p of leaf.tabs)buffers[p]||(buffers[p]=createEmptyBuffer(p));let maxGroup=maxNumericSuffix(leaves.map(l=>l.id),"group-"),maxBranch=maxNumericSuffix(collectBranchIds(persisted.root),"branch-");return{root:persisted.root,activeGroupId:resolveValidActiveGroupId(persisted.root,persisted.activeGroupId),buffers,nextGroupSeq:Math.max(2,maxGroup+1),nextBranchSeq:Math.max(1,maxBranch+1)}}var UTF8_ENCODER=new TextEncoder;function resolveUtf8ByteSize(text,reportedByteSize){return typeof reportedByteSize=="number"&&Number.isFinite(reportedByteSize)&&reportedByteSize>=0?reportedByteSize:UTF8_ENCODER.encode(text).byteLength}async function loadTabFileFast(sdk,request){let{filePath,projectId}=request,directReadFn=sdk.workbench?.files?.readContent;if(typeof directReadFn=="function")try{let res=await directReadFn({path:filePath,projectId});if(res.ok){if(!res.data)return{ok:!1,message:"Empty file response"};let text=String(res.data.text??"");return{ok:!0,text,fileSize:resolveUtf8ByteSize(text,res.data.byteSize),mtimeMs:typeof res.data.mtimeMs=="number"&&Number.isFinite(res.data.mtimeMs)?res.data.mtimeMs:void 0,readOnly:!!res.data.readOnly,source:"direct"}}return{ok:!1,reason:res.reason,message:res.message||"Failed to read file"}}catch(err){return{ok:!1,message:err instanceof Error?err.message:String(err)}}try{let[st,readRes]=await Promise.all([sdk.worker.call("fs.stat",{path:filePath},{projectId}).catch(()=>null),sdk.worker.call("fs.readFile",{path:filePath},{projectId})]),text=String(readRes?.content??""),mtimeMs=typeof st?.mtimeMs=="number"&&Number.isFinite(st.mtimeMs)?st.mtimeMs:void 0,fileSize=st?.size!==void 0&&Number.isFinite(Number(st.size))?Math.max(0,Number(st.size)):resolveUtf8ByteSize(text,void 0);return{ok:!0,text,fileSize,mtimeMs,readOnly:!1,source:"worker"}}catch(err){return{ok:!1,message:err instanceof Error?err.message:String(err)}}}import{Fragment as Fragment7,jsx as jsx18,jsxs as jsxs15}from"react/jsx-runtime";function isDependencyReadOnlyPath2(filePath){return filePath.startsWith("@external/")?!0:/(?:^|\/)(?:node_modules|dist|\.cache)(?:\/|$)/u.test(filePath.replace(/\\/gu,"/"))}function SplitLeafPane({group,groupsState,isActiveGroup,isSplit,projectId,sdk,editorTabs,CodeEditor,CodeViewer,diagnosticsByFile,lspDiagnostics,pinnedPaths,wrapLines,onToggleWrap,onTogglePin,onRevealInExplorer,onRevealInFileManager,onCopyRelativePath,onCopyName,onRequestCloseTab,onSplitGroup,onCloseGroup,onSaveTab,onMoveTab,onOpenLocation,onCursorChange,onSelectionChange,onFindReferences,onMarkersChange,onVimCommand,editorActionRequest}){let{t}=usePluginI18n(),[loading,setLoading]=useState9(!1),[saving,setSaving]=useState9(!1),[loadError,setLoadError]=useState9(""),loadGenRef=useRef9(0),tabEntries=useMemo7(()=>getGroupTabEntries(groupsState,group),[groupsState,group]),activePath=group.activePath??"",activeBuffer=activePath?groupsState.buffers[activePath]:void 0,content=activeBuffer?.draftContent??"",isDirty=activeBuffer?.isDirty??!1,isLoaded=activeBuffer?.loaded??!1,binaryViewer=sdk.ui.getFileViewers?.(activePath).find(v=>v.binary),skipTextLoad=!!(binaryViewer||activeBuffer?.binary),isReadOnly=!!(activePath&&(isDependencyReadOnlyPath2(activePath)||activeBuffer?.binary?.readOnly)),revealTarget=activePath?group.revealByPath?.[activePath]:void 0,fileLspDiagnostics=useMemo7(()=>activePath?lspDiagnostics.filter(d=>d.path===activePath):[],[activePath,lspDiagnostics]);useEffect9(()=>{if(!activePath||isLoaded||skipTextLoad){setLoadError(""),setLoading(!1);return}let gen=loadGenRef.current+1;return loadGenRef.current=gen,setLoading(!0),setLoadError(""),(async()=>{try{let res=await loadTabFileFast(sdk,{filePath:activePath,projectId});if(loadGenRef.current!==gen)return;res.ok?editorTabs.markLoaded(activePath,res.text,{mtimeMs:res.mtimeMs,fileSize:res.fileSize,forceReload:!1}):res.reason!=="aborted"&&setLoadError(res.message)}catch(err){if(loadGenRef.current!==gen)return;setLoadError(err instanceof Error?err.message:String(err))}finally{loadGenRef.current===gen&&setLoading(!1)}})(),()=>{loadGenRef.current+=1}},[activePath,editorTabs,isLoaded,projectId,sdk,skipTextLoad]);let activeBufferMtimeMs=activeBuffer?.mtimeMs,handleSave=useCallback5(async nextContent=>{if(!(!activePath||isReadOnly||saving)){setSaving(!0);try{if(onSaveTab){if(!await onSaveTab(activePath,nextContent))throw new Error(`Failed to save ${activePath}`);return}let res=await sdk.worker.call("fs.writeFile",{path:activePath,content:nextContent,...activeBufferMtimeMs!==void 0?{expectedMtimeMs:activeBufferMtimeMs}:{}},{projectId});editorTabs.markSaved(activePath,nextContent,{mtimeMs:typeof res?.mtimeMs=="number"?res.mtimeMs:void 0,fileSize:typeof res?.size=="number"?res.size:nextContent.length})}catch(err){throw onSaveTab||sdk.ui.toast({message:err instanceof Error?err.message:String(err),tone:"warning",durationMs:3200}),err}finally{setSaving(!1)}}},[activeBufferMtimeMs,activePath,editorTabs,isReadOnly,onSaveTab,projectId,saving,sdk]),handleFocusPane=useCallback5(()=>{editorTabs.focusGroup(group.id)},[editorTabs,group.id]),handlePasteImage=useCallback5(async file=>{if(!projectId||!activePath||isReadOnly)return null;let target=buildPastedImageTarget(activePath,file.mimeType,file.name);if(!target)return null;try{return await sdk.worker.call("fs.writeBinaryFile",{path:target.workspacePath,contentBase64:file.dataBase64},{projectId}),sdk.ui.toast({message:target.workspacePath,tone:"success",durationMs:2200}),{markdownPath:target.markdownPath,alt:target.alt}}catch(err){return sdk.ui.toast({message:err instanceof Error?err.message:String(err),tone:"error",durationMs:3200}),null}},[activePath,isReadOnly,projectId,sdk]);return jsxs15("div",{role:"group",className:"ce-split-pane","data-group-id":group.id,"data-active-group":isActiveGroup?"true":"false",onMouseDown:handleFocusPane,children:[jsx18(EditorTabBar,{groupId:group.id,isSplit,isActiveGroup,tabs:tabEntries,activePath:group.activePath,diagnosticsByFile,pinnedPaths,onSelectTab:filePath=>editorTabs.openTabInGroup(group.id,filePath),onRequestCloseTab:filePath=>onRequestCloseTab(group.id,filePath),onCloseOtherTabs:keepPath=>editorTabs.closeOtherTabsInGroup(group.id,keepPath),onCloseTabsToRight:anchorPath=>editorTabs.closeTabsToRightInGroup(group.id,anchorPath),onCloseCleanTabs:()=>editorTabs.closeCleanTabsInGroup(group.id),onTogglePin,onRevealInExplorer,onRevealInFileManager,onCopyRelativePath,onCopyName,onSplitRight:filePath=>onSplitGroup(group.id,"horizontal",filePath),onSplitDown:filePath=>onSplitGroup(group.id,"vertical",filePath),onCloseGroup:isSplit?()=>onCloseGroup(group.id):void 0,onMoveTab:(fromGroupId,filePath,targetIndex)=>onMoveTab(fromGroupId,group.id,filePath,targetIndex)}),activePath?jsxs15(Fragment7,{children:[jsxs15("div",{className:"ce-split-pane-header",children:[jsx18(HostTooltip,{content:activePath,children:jsx18("span",{className:"ce-split-pane-path",children:activePath})}),jsxs15("div",{className:"ce-split-pane-actions",children:[isReadOnly?null:jsx18(HostTooltip,{content:t(isDirty?"editor.saveDirtyTitle":"editor.saveCleanTitle"),children:jsx18("button",{type:"button",className:isDirty?"ce-btn ce-btn-primary ce-split-save-btn":"ce-icon-btn",disabled:!isDirty||saving,onClick:()=>{handleSave(content).catch(()=>{})},children:isDirty?jsxs15(Fragment7,{children:[jsx18(Save,{size:12,"aria-hidden":"true"}),jsx18("span",{children:t(saving?"editor.saving":"editor.save")})]}):jsx18(Check,{size:12,"aria-hidden":"true"})})}),jsx18(HostTooltip,{content:t("editor.wrapTitle"),children:jsx18("button",{type:"button",className:"ce-icon-btn","aria-pressed":wrapLines,onClick:onToggleWrap,children:jsx18(TextWrap,{size:12,"aria-hidden":"true"})})})]})]}),jsxs15("div",{className:"ce-editor-shell",children:[onSaveTab&&jsx18(BinaryViewerTabs,{projectId,sdk,tabs:editorTabs,activePath,activeViewer:binaryViewer,saveTab:onSaveTab,reloadNonce:0}),binaryViewer?null:activeBuffer?.binary?jsx18("div",{role:"status",children:t(activeBuffer.isDirty?"editor.binaryDisabledDraft":"editor.binaryUnsupportedTitle")}):loadError?jsx18("div",{className:"ce-error-box",children:loadError}):CodeEditor?jsx18(CodeEditor,{value:content,filePath:activePath,projectId,readOnly:loading||isReadOnly,wrapLines,minimap:!1,height:"100%",keepCurrentModel:!0,viewStateKey:`${group.id}::${activePath}`,contentReady:isLoaded,revealTarget,revealLine:revealTarget?.line,revealColumn:revealTarget?.column,revealSeq:revealTarget?.requestId,editorActionRequest:isActiveGroup?editorActionRequest:void 0,diagnostics:fileLspDiagnostics,onFocus:handleFocusPane,onChange:nextValue=>editorTabs.updateDraft(activePath,nextValue),onSave:nextValue=>handleSave(nextValue),onOpenLocation,onCursorChange:isActiveGroup?onCursorChange:void 0,onSelectionChange:isActiveGroup?onSelectionChange:void 0,onFindReferences,onMarkersChange:onMarkersChange?markers=>onMarkersChange(activePath,markers):void 0,onPasteImage:inferLanguage(activePath)==="markdown"&&!isReadOnly?handlePasteImage:void 0,onVimCommand:isActiveGroup?onVimCommand:void 0}):jsx18(CodeViewer,{code:content,language:inferLanguage(activePath),filePath:activePath,showLineNumbers:!0,wrapLines,maxHeightClassName:"max-h-full"})]})]}):jsx18("div",{className:"ce-empty-state",children:jsx18("span",{children:t("editor.splitEmptyPane")})})]})}import{jsx as jsx19,jsxs as jsxs16}from"react/jsx-runtime";function SplitEditorLayout(props){let{projectId,vimCheatsheet,sdk,actions,editorTabs,CodeEditor,CodeViewer,SplitPane,lspDiagnostics,fileDiagnostics,diagSummary,activeGroupId,pinned,wrapLines,editorActionRequest,isDirty,cursor,lspProgress,pendingClosePath,pendingCloseGroupId,closeConfirmRef,sdkRef,editorTabsRef,handleSaveAllDirtyTabsRef,setPendingClosePath,setWrapLines,setSelection,setVimCheatsheetOpen,togglePin,handleRequestCloseTabInSplit,saveTabContent,executeHistoryNavigation,handleOpenLocation,handleFindReferences,focusBottomPanel,setCursor,t}=props;return jsxs16("div",{className:"ce-surface ce-surface--editor ce-surface--split","data-plugin-id":PLUGIN_ID,children:[pendingClosePath?jsxs16("div",{ref:closeConfirmRef,tabIndex:-1,className:"ce-banner ce-banner--warning",role:"alertdialog","aria-label":t("editor.unsavedPrompt",{name:basename(pendingClosePath)}),children:[jsx19("span",{children:t("editor.unsavedPrompt",{name:basename(pendingClosePath)})}),jsxs16("div",{className:"ce-banner-actions",children:[jsx19("button",{type:"button",className:"ce-btn ce-btn-primary",onClick:()=>{(async()=>{let target=pendingClosePath,targetGroupId=pendingCloseGroupId??activeGroupId;setPendingClosePath(null);let buf=editorTabs.groupsState.buffers[target];buf&&await saveTabContent(target,buf.draftContent,!1)&&!editorTabs.getBuffer(target)?.isDirty&&editorTabs.closeTabInGroup(targetGroupId,target)})()},children:t("editor.saveAndClose")}),jsx19("button",{type:"button",className:"ce-btn ce-btn-danger",onClick:()=>{let target=pendingClosePath,targetGroupId=pendingCloseGroupId??activeGroupId;setPendingClosePath(null),editorTabs.closeTabInGroup(targetGroupId,target)},children:t("editor.discardAndClose")}),jsx19("button",{type:"button",className:"ce-btn",onClick:()=>setPendingClosePath(null),children:t("explorer.cancel")})]})]}):null,jsx19(EditorGroupGrid,{root:editorTabs.groupsState.root,activeGroupId,SplitPane,onResizeBranch:(branchId,sizes)=>editorTabs.resizeBranch(branchId,sizes),renderLeaf:(leaf,{isActiveGroup,isSplit:leafIsSplit})=>jsx19(SplitLeafPane,{group:leaf,groupsState:editorTabs.groupsState,isActiveGroup,isSplit:leafIsSplit,projectId,sdk,editorTabs,CodeEditor,CodeViewer,diagnosticsByFile:diagSummary.byFile,lspDiagnostics,pinnedPaths:pinned,wrapLines,onToggleWrap:()=>setWrapLines(v=>!v),onTogglePin:togglePin,onRevealInExplorer:p=>actions.revealPathInExplorer(p),onRevealInFileManager:p=>{sdk.worker.call("fs.reveal",{path:p},{projectId}).catch(err=>{let message=err instanceof Error?err.message:t("explorer.toastRevealFailed");console.warn("[code-explorer-ide] fs.reveal failed",err),sdk.ui.toast({message,tone:"error",durationMs:2400})})},onCopyRelativePath:p=>{copyPathWithToast(()=>copyText(p).then(()=>!0,()=>!1),()=>sdk.ui.toast({message:t("explorer.menuCopiedRelativePath"),tone:"info",durationMs:1600}))},onCopyName:p=>{copyPathWithToast(()=>copyText(basename(p)).then(()=>!0,()=>!1),()=>sdk.ui.toast({message:t("explorer.toastCopied",{name:basename(p)}),tone:"info",durationMs:1600}))},onRequestCloseTab:handleRequestCloseTabInSplit,onSplitGroup:(groupId,orientation,targetPath)=>editorTabs.splitGroup(groupId,orientation,targetPath),onCloseGroup:groupId=>editorTabs.closeGroup(groupId),onSaveTab:(targetPath,nextContent)=>saveTabContent(targetPath,nextContent,!1),onMoveTab:(fromGroupId,toGroupId,targetPath,targetIndex)=>editorTabs.moveTabBetweenGroups(fromGroupId,toGroupId,targetPath,targetIndex),onOpenLocation:handleOpenLocation,onCursorChange:setCursor,onSelectionChange:setSelection,onFindReferences:req=>{handleFindReferences(req)},onMarkersChange:(targetPath,markers)=>{actions.reportEditorDiagnostics(projectId,targetPath,markers)},onVimCommand:command=>{let tabs=editorTabsRef.current;tabs.groupsState.activeGroupId===leaf.id&&dispatchEditorVimCommand(command,{sdkRef,editorTabsRef,handleSaveAllDirtyTabsRef,executeHistoryNavigation,closeTab:()=>{let targetPath=tabs.state.activePath;targetPath&&targetPath===leaf.activePath&&handleRequestCloseTabInSplit(leaf.id,targetPath)},openVimCheatsheet:()=>setVimCheatsheetOpen(!0)})},editorActionRequest:isActiveGroup?editorActionRequest:void 0},leaf.id)}),jsxs16("div",{className:"ce-meta-row",children:[jsxs16("div",{className:"ce-meta-group",children:[jsx19(HostTooltip,{content:t("editor.openProblemsPanel",{count:fileDiagnostics.length}),children:jsxs16("button",{type:"button",className:"ce-meta-trigger",onClick:()=>focusBottomPanel("problems"),children:[jsx19(CircleExclamationPoint,{size:11,className:diagSummary.totalErrors>0?"ce-problems-icon--error":void 0,"aria-hidden":"true"}),jsx19("span",{className:diagSummary.totalErrors>0?"ce-diag-count--error":void 0,children:diagSummary.totalErrors}),jsx19(TriangleExclamationPoint,{size:11,className:diagSummary.totalWarnings>0?"ce-problems-icon--warning":void 0,"aria-hidden":"true"}),jsx19("span",{className:diagSummary.totalWarnings>0?"ce-diag-count--warning":void 0,children:diagSummary.totalWarnings})]})}),jsx19("span",{children:t("editor.cursorPosition",{line:cursor.line,column:cursor.column})})]}),jsxs16("div",{className:"ce-meta-group",children:[jsx19(LspProgressPill,{items:lspProgress.items,showReady:lspProgress.showReady,t}),jsx19("span",{className:isDirty?"ce-meta-sync--dirty":"ce-meta-sync",children:t(isDirty?"editor.unsavedStatus":"editor.syncedStatus")})]})]}),vimCheatsheet]})}import{useEffect as useEffect10,useRef as useRef10}from"react";function useActiveTabLoader(opts){let{projectId,sdk,editorTabs,filePath,reloadNonce,isMediaPreviewActive,isCustomViewerActive,isLoaded,isDirty,fileMeta,rawMediaUrl,loadGenRef,lastReloadNonceRef,savingRef,savingAllRef,savedInCurrentLoadRef,pendingHistoryNavRef,handleDeletedHistoryTargetRef,setStreaming,setStatPending,setSaving,setError,setMediaLoading,setMediaError,setMediaOversized,setReadOnlyPaths,setConflictsByPath,t}=opts,isLoadedRef=useRef10(isLoaded);isLoadedRef.current=isLoaded,useEffect10(()=>{let isExplicitReload=reloadNonce!==lastReloadNonceRef.current;if(lastReloadNonceRef.current=reloadNonce,!filePath||opts.binaryViewer){setStreaming(!1),setStatPending(!1),setError(""),setMediaLoading(!1),setMediaError(""),setMediaOversized(!1);return}if(isMediaPreviewActive||isCustomViewerActive&&fileMeta.isMedia&&!fileMeta.supportsSourceToggle){if(setStreaming(!1),setStatPending(!1),setError(""),setMediaError(""),setMediaOversized(!1),fileMeta.supportsSourceToggle&&isDirty){setMediaLoading(!1);return}if(!rawMediaUrl){setMediaLoading(!1),setMediaError(t("editor.mediaLoadFailed"));return}loadGenRef.current+=1;let currentGen2=loadGenRef.current,abortController=new AbortController;return setMediaLoading(!0),fetch(rawMediaUrl,{method:"HEAD",signal:abortController.signal}).then(headRes=>{if(abortController.signal.aborted||loadGenRef.current!==currentGen2)return;if(headRes.status===413){fileMeta.exemptFromSizeLimit||setMediaOversized(!0),setMediaLoading(!1);return}if(!headRes.ok){setMediaError(`HTTP ${headRes.status}${headRes.statusText?` ${headRes.statusText}`:""}`),setMediaLoading(!1);return}let lenHeader=headRes.headers.get("content-length"),parsedSize=lenHeader?Number.parseInt(lenHeader,10):NaN,lastModified=headRes.headers.get("last-modified"),parsedMtime=lastModified?Date.parse(lastModified):NaN;if(Number.isFinite(parsedSize)&&parsedSize>=0&&(editorTabs.updateStat(filePath,{fileSize:parsedSize,mtimeMs:Number.isFinite(parsedMtime)?parsedMtime:void 0}),!fileMeta.exemptFromSizeLimit&&isOversizedMediaFile(parsedSize))){setMediaOversized(!0),setMediaLoading(!1);return}headRes.headers.get("x-atelier-read-only")==="1"&&setReadOnlyPaths(prev=>{if(prev.has(filePath))return prev;let next=new Set(prev);return next.add(filePath),next}),setMediaLoading(!1)}).catch(err=>{abortController.signal.aborted||loadGenRef.current!==currentGen2||(setMediaError(err instanceof Error?err.message:String(err)),setMediaLoading(!1))}),()=>{abortController.abort()}}if(setMediaLoading(!1),setMediaError(""),setMediaOversized(!1),isLoadedRef.current&&!isExplicitReload){setStreaming(!1),setStatPending(!1),setError("");return}loadGenRef.current+=1;let currentGen=loadGenRef.current;savedInCurrentLoadRef.current=!1,savingAllRef.current||(savingRef.current=!1,setSaving(!1));let alive=!0,subscription=null,chunks=[];setConflictsByPath(prev=>{if(!(filePath in prev))return prev;let next={...prev};return delete next[filePath],next}),setError(""),setStreaming(!0),setStatPending(!0);let directReadFn=sdk.workbench?.files?.readContent;return(async()=>{if(typeof directReadFn=="function"){let res=await loadTabFileFast(sdk,{filePath,projectId});if(!alive||loadGenRef.current!==currentGen)return;if(res.ok){pendingHistoryNavRef.current?.path===filePath&&(pendingHistoryNavRef.current=null),editorTabs.markLoaded(filePath,res.text,savedInCurrentLoadRef.current?{forceReload:!0}:{forceReload:!0,fileSize:res.fileSize,mtimeMs:res.mtimeMs}),res.readOnly&&setReadOnlyPaths(prev=>{if(prev.has(filePath))return prev;let next=new Set(prev);return next.add(filePath),next}),setStreaming(!1),setStatPending(!1);return}if(res.reason==="aborted")return;let errMsg=res.message||"Failed to read file";if(pendingHistoryNavRef.current?.path===filePath&&isNotFoundFileError(errMsg,res.reason)){let pending=pendingHistoryNavRef.current;pendingHistoryNavRef.current=null,setStreaming(!1),setStatPending(!1),handleDeletedHistoryTargetRef.current?.(pending);return}setStreaming(!1),setStatPending(!1),setError(errMsg);return}sdk.worker.call("fs.stat",{path:filePath},{projectId}).then(st=>{!alive||loadGenRef.current!==currentGen||savedInCurrentLoadRef.current||editorTabs.updateStat(filePath,{fileSize:st?.size!==void 0?Number(st.size)||0:void 0,mtimeMs:typeof st?.mtimeMs=="number"&&Number.isFinite(st.mtimeMs)?st.mtimeMs:void 0})}).catch(()=>{}).finally(()=>{alive&&loadGenRef.current===currentGen&&setStatPending(!1)});try{let sub=await sdk.worker.openStream("stream.readFileChunks",{path:filePath},{onChunk:chunk=>{alive&&chunks.push(String(chunk))},onEnd:()=>{alive&&(editorTabs.markLoaded(filePath,chunks.join(""),{forceReload:!0}),setStreaming(!1))},onError:err=>{alive&&(setStreaming(!1),setError(err?.message||"Stream error"))}},{projectId});if(!alive){sub?.cancel();return}subscription=sub}catch{if(!alive)return;try{let fallback=await sdk.worker.call("fs.readFile",{path:filePath},{projectId});alive&&(editorTabs.markLoaded(filePath,String(fallback?.content??""),{forceReload:!0}),setStreaming(!1))}catch(err){if(alive){let errMsg=err instanceof Error?err.message:String(err);if(pendingHistoryNavRef.current?.path===filePath&&isNotFoundFileError(errMsg)){let pending=pendingHistoryNavRef.current;pendingHistoryNavRef.current=null,setStreaming(!1),handleDeletedHistoryTargetRef.current?.(pending);return}setStreaming(!1),setError(errMsg)}}}})(),()=>{alive=!1,subscription?.cancel()}},[filePath,opts.binaryViewer,isMediaPreviewActive,isCustomViewerActive,fileMeta.isMedia,fileMeta.supportsSourceToggle,rawMediaUrl,reloadNonce,projectId,sdk])}import{useCallback as useCallback6,useEffect as useEffect11,useRef as useRef11,useState as useState10}from"react";function formatCodeReferenceForChat(input){let cleanPath=input.path.trim().replace(/^\/+/u,""),start=Math.max(1,Math.trunc(input.startLine||1)),rawEnd=input.endLine!==void 0?Math.max(start,Math.trunc(input.endLine)):start,header=`\`@${rawEnd>start?`${cleanPath}:L${start}-L${rawEnd}`:`${cleanPath}:L${start}`}\``,rawSnippet=(input.snippet??"").replace(/\r\n/gu,`
`).trimEnd();if(!rawSnippet.trim())return header;let cap=Math.max(200,input.maxSnippetChars??2400),body=rawSnippet.length>cap?`${rawSnippet.slice(0,cap)}
// ... (truncated)`:rawSnippet,lang=(input.language||"").trim().toLowerCase().replace(/[^a-z0-9_+-]/gu,""),fence=body.includes("```")?"~~~~":"```";return`${header}
${fence}${lang}
${body}
${fence}`}var AST_RULE_LANGUAGES=["typescript","tsx","javascript","jsx","css","html"],KEBAB_RULE_ID_RE=/^[a-z0-9]+(?:-[a-z0-9]+)*$/u;function createEmptyRuleBuilderDraft(){return{id:"",language:"typescript",severity:"warning",message:"",beforeCode:"",afterCode:"",removeMatch:!1,validExamplesText:"",invalidExamplesText:""}}function buildInitialInlineDiffPreview(diagnostic,documentVersion,statusMessage){let startLine=Math.max(1,diagnostic.line),startCol=Math.max(1,diagnostic.column),endLine=Math.max(startLine,diagnostic.endLine??startLine),endCol=Math.max(endLine===startLine?startCol+1:1,diagnostic.endColumn??startCol+1);return{range:{line:startLine,column:startCol,endLine,endColumn:endCol},previewBefore:"",previewAfter:"",edits:[],documentVersion,refineRound:0,conflict:!1,steps:[],...statusMessage?{statusMessage}:{}}}function upsertStep(steps,nextStep){let idx=steps.findIndex(s=>s.id===nextStep.id);if(idx===-1)return[...steps,nextStep];let copy=[...steps];return copy[idx]=nextStep,copy}function buildInlineDiffPreviewFromEvent(prev,event,diagnostic,currentDocumentVersion){let base=prev??buildInitialInlineDiffPreview(diagnostic,currentDocumentVersion);switch(event.type){case"status":return{...base,statusMessage:event.message};case"step":return{...base,steps:upsertStep(base.steps,event.step)};case"proposal":{let firstEdit=event.edits[0];return{...base,range:firstEdit?.range??base.range,previewBefore:event.previewBefore,previewAfter:event.previewAfter,edits:event.edits,documentVersion:event.documentVersion,refineRound:event.refineRound,conflict:event.documentVersion!==currentDocumentVersion,steps:event.steps,statusMessage:void 0}}case"degraded":{let firstCandidate=event.candidateEdits?.[0],suffix=event.remainingErrors.length>0?` (${event.remainingErrors[0]})`:"";return{...base,range:firstCandidate?.range??base.range,edits:event.candidateEdits??base.edits,statusMessage:`${event.message}${suffix}`}}case"error":return{...base,statusMessage:`${event.code}: ${event.message}`};case"done":return base;default:return base}}function mergeRulesWithPreferences(rules,preferences){let prefByRuleId=new Map;for(let pref of preferences)prefByRuleId.set(pref.ruleId,pref);return rules.map(rule=>{let pref=prefByRuleId.get(rule.id)??prefByRuleId.get(rule.canonicalId);return{rule,enabled:pref?pref.enabled:!0,localNote:pref?pref.localNote:"",hasLocalPreference:!!pref,...pref?.updatedAt?{updatedAt:pref.updatedAt}:{}}})}var AST_RULE_MAX_EXAMPLES=5;function splitExamples(raw){return raw.split(/\r?\n-{3,}\r?\n|\r?\n\s*\r?\n/u).map(block=>block.trim()).filter(Boolean).slice(0,AST_RULE_MAX_EXAMPLES)}function validateAstRuleBuilderInput(draft){let id=draft.id.trim(),message=draft.message.trim(),beforeCode=draft.beforeCode.trim(),afterCode=draft.afterCode.trim();return KEBAB_RULE_ID_RE.test(id)?message?beforeCode?{ok:!0,payload:{id,language:draft.language,severity:draft.severity,message,beforeCode,...draft.removeMatch?{removeMatch:!0}:afterCode?{afterCode}:{},validExamples:splitExamples(draft.validExamplesText),invalidExamples:splitExamples(draft.invalidExamplesText)}}:{ok:!1,error:"beforeCodeRequired"}:{ok:!1,error:"requiredFields"}:{ok:!1,error:"invalidId"}}function formatEscalatedFixQuote(filePath,diagnostic,preview){let snippet=preview?.previewBefore?.trim()||void 0,codeBlock=formatCodeReferenceForChat({path:filePath,startLine:diagnostic.line,endLine:diagnostic.endLine??diagnostic.line,snippet}),sourceLabel=[diagnostic.source,diagnostic.code].filter(Boolean).join(" "),header=sourceLabel?`[${sourceLabel}] ${diagnostic.message}`:diagnostic.message,proposed=preview?.previewAfter?.trim()?`
Proposed patch:
\`\`\`
${preview.previewAfter.trim()}
\`\`\``:"";return`${header}
${codeBlock}${proposed}`}var AST_RULES_BLAST_RADIUS_THRESHOLD=50,cachedCsrfToken=null,csrfTokenPromise=null;async function fetchCsrfToken(forceRefresh=!1){if(!forceRefresh&&cachedCsrfToken)return cachedCsrfToken;if(!forceRefresh&&csrfTokenPromise)return csrfTokenPromise;let request=fetch("/api/bootstrap",{method:"GET",headers:{Accept:"application/json"}}).then(async res=>{if(!res.ok)return null;let payload=await res.json();return typeof payload?.csrfToken=="string"&&payload.csrfToken.trim()?(cachedCsrfToken=payload.csrfToken.trim(),cachedCsrfToken):null}).catch(()=>null).finally(()=>{csrfTokenPromise===request&&(csrfTokenPromise=null)});return csrfTokenPromise=request,request}async function parseErrorResponse(response,fallbackMessage){try{let body=await response.json();if(typeof body?.error=="string"&&body.error.trim())return{code:typeof body.code=="string"?body.code:void 0,message:body.error.trim()};if(body?.error&&typeof body.error=="object"){let nestedCode=typeof body.error.code=="string"?body.error.code:void 0,nestedMsg=typeof body.error.message=="string"&&body.error.message.trim()?body.error.message.trim():"";if(nestedMsg)return{code:nestedCode,message:nestedMsg};if(nestedCode)return{code:nestedCode,message:`${fallbackMessage} (${nestedCode})`}}if(typeof body?.message=="string"&&body.message.trim())return{code:typeof body.code=="string"?body.code:void 0,message:body.message.trim()}}catch{}return{message:`${fallbackMessage} (${response.status})`}}async function fetchMutatingWithCsrf(url,init,fallbackMessage){let send=async token=>fetch(url,{...init,headers:{...init.headers??{},...token?{"X-Atelier-Token":token}:{}}}),currentToken=await fetchCsrfToken(!1),response=await send(currentToken);if(response.status===403){let cloned=response.clone();if((await parseErrorResponse(cloned,fallbackMessage)).code==="TOKEN_REQUIRED"){let refreshedToken=await fetchCsrfToken(!0);refreshedToken&&refreshedToken!==currentToken&&(response=await send(refreshedToken))}}return response}function parseSseFrames(rawBuffer){let normalized=rawBuffer.replace(/\r\n/gu,`
`),events=[],cursor=0;for(;cursor<normalized.length;){let boundary=normalized.indexOf(`

`,cursor);if(boundary===-1)break;let frame=normalized.slice(cursor,boundary);cursor=boundary+2;let dataLines=[];for(let line of frame.split(`
`))line.startsWith("data:")&&dataLines.push(line.slice(5).trimStart());if(dataLines.length===0)continue;let payloadText=dataLines.join(`
`).trim();if(payloadText)try{let parsed=JSON.parse(payloadText);parsed&&typeof parsed=="object"&&typeof parsed.type=="string"&&events.push(parsed)}catch{}}return{events,rest:normalized.slice(cursor)}}async function readJsonOrThrow(response,fallbackMessage){if(!response.ok){let parsed=await parseErrorResponse(response,fallbackMessage);throw new Error(parsed.message)}return await response.json()}async function fetchAstRulesCatalog(projectId,signal){let response=await fetch(`/api/projects/${encodeURIComponent(projectId)}/ast-rules`,{method:"GET",headers:{Accept:"application/json"},signal});return readJsonOrThrow(response,"Failed to load AST rules catalog")}async function fetchAstRulePreferences(projectId,signal){let response=await fetch(`/api/projects/${encodeURIComponent(projectId)}/ast-rules/preferences`,{method:"GET",headers:{Accept:"application/json"},signal});return readJsonOrThrow(response,"Failed to load AST rule preferences")}async function upsertAstRulePreference(projectId,ruleId,body,signal){let response=await fetchMutatingWithCsrf(`/api/projects/${encodeURIComponent(projectId)}/ast-rules/preferences/${encodeURIComponent(ruleId)}`,{method:"PUT",headers:{"Content-Type":"application/json",Accept:"application/json"},body:JSON.stringify(body),signal},"Failed to save AST rule preference");return readJsonOrThrow(response,"Failed to save AST rule preference")}async function previewAstRule(projectId,body,signal){let response=await fetchMutatingWithCsrf(`/api/projects/${encodeURIComponent(projectId)}/ast-rules/preview-rule`,{method:"POST",headers:{"Content-Type":"application/json",Accept:"application/json"},body:JSON.stringify(body),signal},"Failed to preview AST rule");return readJsonOrThrow(response,"Failed to preview AST rule")}async function streamAstInlineFix(params){let{projectId,request,signal,onEvent}=params,response=await fetchMutatingWithCsrf(`/api/projects/${encodeURIComponent(projectId)}/ast-fix`,{method:"POST",headers:{"Content-Type":"application/json",Accept:"text/event-stream"},body:JSON.stringify(request),signal},"Inline AI fix request failed");if(!response.ok){let parsed=await parseErrorResponse(response,"Inline AI fix request failed");throw new Error(parsed.message)}if(!response.body){let text=await response.text(),{events}=parseSseFrames(`${text}

`);for(let event of events)onEvent(event);return}let reader=response.body.getReader(),decoder=new TextDecoder("utf-8"),buffer="";try{for(;;){let{value,done}=await reader.read();if(done)break;buffer+=decoder.decode(value,{stream:!0});let parsed=parseSseFrames(buffer);buffer=parsed.rest;for(let event of parsed.events)onEvent(event)}if(buffer+=decoder.decode(),buffer.trim()){let trailing=parseSseFrames(`${buffer}

`);for(let event of trailing.events)onEvent(event)}}finally{reader.releaseLock()}}async function searchAstWorkspace(projectId,body,signal){let response=await fetchMutatingWithCsrf(`/api/projects/${encodeURIComponent(projectId)}/ast-rules/search`,{method:"POST",headers:{"Content-Type":"application/json",Accept:"application/json"},body:JSON.stringify(body),signal},"Failed to run AST workspace search");return readJsonOrThrow(response,"Failed to run AST workspace search")}async function replaceAstWorkspace(projectId,body,signal){let response=await fetchMutatingWithCsrf(`/api/projects/${encodeURIComponent(projectId)}/ast-rules/replace`,{method:"POST",headers:{"Content-Type":"application/json",Accept:"application/json"},body:JSON.stringify(body),signal},"Failed to run AST workspace replace");return readJsonOrThrow(response,"Failed to run AST workspace replace")}function lineColToOffset(text,line,character){let targetLine=Math.max(1,Math.trunc(line)),targetCol=Math.max(1,Math.trunc(character)),currentLine=1,offset=0;for(;currentLine<targetLine&&offset<text.length;){let nl2=text.indexOf(`
`,offset);if(nl2===-1)return text.length;offset=nl2+1,currentLine+=1}let nl=text.indexOf(`
`,offset),rawLineEnd=nl===-1?text.length:nl,lineEnd=rawLineEnd>offset&&text[rawLineEnd-1]==="\r"?rawLineEnd-1:rawLineEnd;return Math.min(lineEnd,offset+(targetCol-1))}function applyLspTextEdits(content,edits){let withOffsets=edits.map(edit=>({start:lineColToOffset(content,edit.range.line,edit.range.column),end:lineColToOffset(content,edit.range.endLine,edit.range.endColumn),newText:edit.newText})).sort((a,b)=>b.start-a.start||b.end-a.end),next=content;for(let edit of withOffsets){let start=Math.max(0,Math.min(next.length,edit.start)),end=Math.max(start,Math.min(next.length,edit.end));next=`${next.slice(0,start)}${edit.newText}${next.slice(end)}`}return next}function useAstInlineFix({projectId,sdk,actions,filePath,content,onApplyContent,t}){let[inlineDiffPreview,setInlineDiffPreview]=useState10(null),activeContextRef=useRef11(null),abortRef=useRef11(null),contentRef=useRef11(content);contentRef.current=content;let filePathRef=useRef11(filePath);filePathRef.current=filePath;let docVersionsRef=useRef11(new Map),pendingTriggerRef=useRef11(null),getDocumentVersion=useCallback6((path,currentContent)=>{let existing=docVersionsRef.current.get(path);if(!existing)return docVersionsRef.current.set(path,{version:1,lastContent:currentContent}),1;if(existing.lastContent!==currentContent){let next=existing.version+1;return docVersionsRef.current.set(path,{version:next,lastContent:currentContent}),next}return existing.version},[]);useEffect11(()=>{filePath&&getDocumentVersion(filePath,content)},[content,filePath,getDocumentVersion]);let cancelActiveStream=useCallback6(()=>{abortRef.current&&(abortRef.current.abort(),abortRef.current=null)},[]);useEffect11(()=>()=>cancelActiveStream(),[cancelActiveStream]);let runStream=useCallback6(async(targetPath,diagnostic,options)=>{if(!projectId)return;cancelActiveStream();let controller=new AbortController;if(abortRef.current=controller,targetPath!==filePathRef.current||contentRef.current.length===0){pendingTriggerRef.current={filePath:targetPath,diagnostic};return}let currentText=contentRef.current,documentVersion=getDocumentVersion(targetPath,currentText);activeContextRef.current={filePath:targetPath,diagnostic},setInlineDiffPreview(prev=>options.refineRound===1&&prev?{...prev,statusMessage:t("astRules.fixRefining")}:buildInitialInlineDiffPreview(diagnostic,documentVersion,t("astRules.fixStarting")));try{await streamAstInlineFix({projectId,signal:controller.signal,request:{filePath:targetPath,documentVersion,content:currentText,diagnostic,refineRound:options.refineRound,...options.refineInstruction?{refineInstruction:options.refineInstruction}:{},...options.previousProposal?{previousProposal:options.previousProposal}:{}},onEvent:event=>{if(controller.signal.aborted)return;let latestText=targetPath===filePathRef.current?contentRef.current:currentText,latestVersion=getDocumentVersion(targetPath,latestText);setInlineDiffPreview(prev=>buildInlineDiffPreviewFromEvent(prev,event,diagnostic,latestVersion))}})}catch(err){if(controller.signal.aborted)return;let message=err instanceof Error?err.message:t("astRules.fixFailed");setInlineDiffPreview(prev=>({...prev??buildInitialInlineDiffPreview(diagnostic,documentVersion),statusMessage:message}))}finally{abortRef.current===controller&&(abortRef.current=null)}},[cancelActiveStream,getDocumentVersion,projectId,t]);useEffect11(()=>actions.subscribeAiInlineFix(req=>{if(!(projectId&&req.projectId&&req.projectId!==projectId)){if(req.filePath!==filePathRef.current||contentRef.current.length===0){pendingTriggerRef.current={filePath:req.filePath,diagnostic:req.diagnostic};return}pendingTriggerRef.current=null,runStream(req.filePath,req.diagnostic,{refineRound:0})}}),[actions,projectId,runStream]),useEffect11(()=>{let pending=pendingTriggerRef.current;pending&&filePath===pending.filePath&&content.length>0&&(pendingTriggerRef.current=null,runStream(pending.filePath,pending.diagnostic,{refineRound:0}))},[content,filePath,runStream]),useEffect11(()=>{activeContextRef.current&&filePath&&activeContextRef.current.filePath!==filePath&&(cancelActiveStream(),activeContextRef.current=null,setInlineDiffPreview(null))},[cancelActiveStream,filePath]);let onAcceptInlineDiff=useCallback6(()=>{let ctx=activeContextRef.current;if(!ctx||!inlineDiffPreview||inlineDiffPreview.edits.length===0||inlineDiffPreview.conflict||ctx.filePath!==filePathRef.current||getDocumentVersion(ctx.filePath,contentRef.current)!==inlineDiffPreview.documentVersion)return;let nextContent=applyLspTextEdits(contentRef.current,inlineDiffPreview.edits);onApplyContent(ctx.filePath,nextContent),cancelActiveStream(),activeContextRef.current=null,setInlineDiffPreview(null)},[cancelActiveStream,getDocumentVersion,inlineDiffPreview,onApplyContent]),onRejectInlineDiff=useCallback6(()=>{cancelActiveStream(),activeContextRef.current=null,setInlineDiffPreview(null)},[cancelActiveStream]),onRefineInlineDiff=useCallback6(instruction=>{let ctx=activeContextRef.current,trimmed=instruction.trim();!ctx||!trimmed||!inlineDiffPreview||inlineDiffPreview.refineRound>=1||runStream(ctx.filePath,ctx.diagnostic,{refineRound:1,refineInstruction:trimmed,previousProposal:inlineDiffPreview.previewAfter})},[inlineDiffPreview,runStream]),onRegenerateInlineDiff=useCallback6(()=>{let ctx=activeContextRef.current;ctx&&runStream(ctx.filePath,ctx.diagnostic,{refineRound:0})},[runStream]),onEscalateInlineDiff=useCallback6(()=>{let ctx=activeContextRef.current;if(!ctx)return;let formatted=formatEscalatedFixQuote(ctx.filePath,ctx.diagnostic,inlineDiffPreview);sdk.workbench.chat.insertToComposer({text:formatted,contextPaths:[ctx.filePath],focus:!0}).then(res=>{sdk.ui.toast({message:res.ok?t("editor.quoteInserted"):res.message||t("editor.quoteFailed"),tone:res.ok?"success":"warning",durationMs:res.ok?2e3:2600})}).catch(()=>{sdk.ui.toast({message:t("editor.quoteFailed"),tone:"warning",durationMs:2600})})},[inlineDiffPreview,sdk,t]);return{inlineDiffPreview,onAcceptInlineDiff,onRejectInlineDiff,onRefineInlineDiff,onRegenerateInlineDiff,onEscalateInlineDiff}}import{useCallback as useCallback7,useEffect as useEffect12,useRef as useRef12,useState as useState11}from"react";function useEditorClipboardActions({sdk,activePath,filePath,selection,t}){let[copiedPath,setCopiedPath]=useState11(!1),copyTimerRef=useRef12(null);useEffect12(()=>()=>{copyTimerRef.current&&clearTimeout(copyTimerRef.current)},[]);let handleCopyPath=useCallback7(async()=>{if(!filePath)return!1;try{return await copyText(filePath),setCopiedPath(!0),copyTimerRef.current&&clearTimeout(copyTimerRef.current),copyTimerRef.current=setTimeout(()=>setCopiedPath(!1),1600),!0}catch{return!1}},[filePath]),handleQuoteToChat=useCallback7(async()=>{if(!activePath)return;let selectedSnippet=selection?.text?.replace(/\r\n?/gu,`
`).trimEnd()??"",insertRequest=selection&&selectedSnippet.trim()?{quote:{path:activePath,startLine:selection.startLine,endLine:selection.endLine,text:selectedSnippet,version:"worktree"},focus:!0}:{contextPaths:[activePath],focus:!0};try{let res=await sdk.workbench.chat.insertToComposer(insertRequest);sdk.ui.toast({message:res.ok?t("editor.quoteInserted"):res.message||t("editor.quoteFailed"),tone:res.ok?"success":"warning",durationMs:res.ok?2e3:2600})}catch{sdk.ui.toast({message:t("editor.quoteFailed"),tone:"warning",durationMs:2600})}},[activePath,sdk,selection,t]);return{copiedPath,handleCopyPath,handleQuoteToChat}}import{useCallback as useCallback8,useRef as useRef13,useState as useState12}from"react";function useEditorActionRequest(target,ready){let seq=useRef13(0),[pending,setPending]=useState12(null),triggerEditorAction=useCallback8(action=>{target&&(seq.current+=1,setPending({target,request:{action,seq:seq.current}}))},[target]);return pending&&pending.target!==target&&setPending(null),{triggerEditorAction,editorActionRequest:ready&&pending?.target===target?pending.request:void 0}}import{useCallback as useCallback9,useEffect as useEffect13,useState as useState13}from"react";function useEditorExtensions({sdk,projectId,activePath,locale,t,triggerEditorAction}){let[shortcutPrefs,setShortcutPrefs]=useState13(()=>sdk.workbench.getShortcutPreferences?.());useEffect13(()=>(setShortcutPrefs(sdk.workbench.getShortcutPreferences?.()),sdk.workbench.onDidChangeShortcutPreferences?.(next=>{setShortcutPrefs(next)})),[sdk]);let[editorExtSnapshot,setEditorExtSnapshot]=useState13(null),[languageOverrides,setLanguageOverrides]=useState13({}),[dynamicRules,setDynamicRules]=useState13([]),[fileAssociations,setFileAssociations]=useState13({});useEffect13(()=>{let extApi=sdk.workbench?.editorExtensions;if(!extApi){setEditorExtSnapshot(null),setDynamicRules([]);return}let active=!0,refresh=()=>{extApi.list({projectId:projectId??null}).then(res=>{if(!active||!res.ok)return;setEditorExtSnapshot(res.data);let nextRules=[];for(let item of res.data.items){if(!item.manifest.custom||!item.effectiveEnabled)continue;let spec=item.manifest.launchSpec,langId=item.manifest.languages[0];!langId||!spec||nextRules.push({languageId:langId,languageIdByExtension:spec.languageIdByExtension,extensions:spec.extensions??[],filenames:spec.filenames??[]})}setDynamicRules(nextRules),setFileAssociations(res.data.fileAssociations??{})}).catch(()=>{})};refresh();let unsub=extApi.onDidChange?.(()=>refresh(),{projectId:projectId??null});return()=>{active=!1,unsub?.()}},[projectId,sdk]);let handleFormatDocument=useCallback9(()=>{triggerEditorAction("format");let extApi=sdk.workbench?.editorExtensions;if(!activePath||!extApi)return;let extLang=resolveExtensionLanguageId(activePath);if(!extLang)return;let requestedPath=activePath;extApi.list({projectId:projectId??null}).then(res=>{if(!res.ok||activePath!==requestedPath)return;let matching=res.data.items.filter(item=>item.manifest.kind==="formatter"&&item.effectiveEnabled&&item.manifest.languages.includes(extLang));if(matching.length===0||matching.some(item=>item.installState==="installed"||item.installState==="workspace-local"))return;let missing=matching.find(item=>item.installState==="not-installed");if(!missing)return;let dict=PLUGIN_I18N_DICTIONARIES[locale],nameKey=missing.manifest.nameKey,displayName=Object.prototype.hasOwnProperty.call(dict,nameKey)?t(nameKey):nameKey;if(missing.manifest.installable){sdk.ui.toast({message:t("editor.formatMissingInstallable",{name:displayName}),tone:"warning",durationMs:4200});return}let cmd=resolvePlatformInstallHint(missing.manifest.installHints);cmd&&sdk.ui.toast({message:t("editor.formatMissingCli",{name:displayName,cmd}),tone:"warning",durationMs:4800})}).catch(()=>{})},[activePath,locale,projectId,sdk,t,triggerEditorAction]),handleSelectLanguage=useCallback9((overrideKey,nextLang)=>{overrideKey&&setLanguageOverrides(prev=>{let next={...prev};return nextLang?next[overrideKey]=nextLang:delete next[overrideKey],next})},[]),handleSetFileAssociation=useCallback9(async(overrideKey,pattern,nextLang)=>{let extApi=sdk.workbench?.editorExtensions;if(!extApi?.setFileAssociation)return;let res=await extApi.setFileAssociation({pattern,languageId:nextLang,scope:"global",projectId:projectId??null});res.ok&&(setFileAssociations(res.data),overrideKey&&setLanguageOverrides(prev=>{let next={...prev};return delete next[overrideKey],next}),sdk.ui.toast({message:nextLang?t("editor.languageAssociationSaved",{pattern,lang:nextLang}):t("editor.languageAssociationCleared",{pattern}),tone:"success",durationMs:2600}))},[projectId,sdk,t]);return{shortcutPrefs,editorExtSnapshot,languageOverrides,dynamicRules,fileAssociations,handleFormatDocument,handleSelectLanguage,handleSetFileAssociation}}import{useCallback as useCallback10,useEffect as useEffect14,useRef as useRef14}from"react";function useEditorNavigation(opts){let{projectId,sdk,actions,editorTabs,navHistory,referencesPanel,pendingClosePath,sdkRef,editorTabsRef,activeFilePathRef,cursorRef,pendingHistoryNavRef,handleDeletedHistoryTargetRef,handleRequestCloseTabRef,handleSaveAllDirtyTabsRef,refQueryGenRef,handleQuoteToChat,handleCopyPath,focusBottomPanel,setCursor,setWrapLines,t}=opts,{setReferencesState}=referencesPanel,handleOpenLocation=useCallback10((location,meta)=>{if(!location.path)return;let origin=meta?.origin??(activeFilePathRef.current?{path:activeFilePathRef.current,line:cursorRef.current.line,column:cursorRef.current.column}:null);origin&&navHistory.recordOrigin(origin,{path:location.path,line:location.line,column:location.column}),pendingHistoryNavRef.current=null,editorTabs.openTab(location.path,location.line,location.column,{endLine:location.endLine,endColumn:location.endColumn}),setCursor({line:location.line,column:location.column})},[activeFilePathRef,cursorRef,editorTabs,navHistory,pendingHistoryNavRef,setCursor]),handleNavigationJump=useCallback10((origin,target)=>{navHistory.recordOrigin(origin,target)},[navHistory]),executeHistoryNavigation=useCallback10((direction,continueContext)=>{let previousPath=continueContext?.previousPath??activeFilePathRef.current,remaining=continueContext?.remainingSteps??50,stepCurrent=!continueContext&&activeFilePathRef.current?{path:activeFilePathRef.current,line:cursorRef.current.line,column:cursorRef.current.column}:null;for(;remaining>0;){remaining-=1;let target=direction==="back"?navHistory.goBack(stepCurrent):navHistory.goForward(stepCurrent);if(stepCurrent=null,!target){previousPath&&navHistory.rollbackOrigin(direction,previousPath),continueContext?.previousPath&&getEditorTab(editorTabs.state,continueContext.previousPath)&&navHistory.runWithoutRecording(()=>{editorTabs.setActiveTab(continueContext.previousPath)});return}let existingTab=getEditorTab(editorTabs.state,target.path);if(existingTab?.externalChange==="deleted"&&!existingTab.isDirty){navHistory.prunePath(target.path),sdk.ui.toast({message:t("editor.navTargetDeleted",{name:basename(target.path)}),tone:"info",durationMs:2400});continue}navHistory.runWithoutRecording(()=>{pendingHistoryNavRef.current=existingTab?.loaded?null:{direction,path:target.path,previousPath,remainingSteps:remaining},editorTabs.openTab(target.path,target.line,target.column),setCursor({line:target.line,column:target.column})});return}},[activeFilePathRef,cursorRef,editorTabs,navHistory,pendingHistoryNavRef,sdk,setCursor,t]);handleDeletedHistoryTargetRef.current=pending=>{editorTabs.closeByPrefix(pending.path),navHistory.prunePath(pending.path),sdk.ui.toast({message:t("editor.navTargetDeleted",{name:basename(pending.path)}),tone:"info",durationMs:2400}),executeHistoryNavigation(pending.direction,{previousPath:pending.previousPath,remainingSteps:pending.remainingSteps})};let pendingClosePathRef=useRef14(pendingClosePath);pendingClosePathRef.current=pendingClosePath;let handleQuoteToChatRef=useRef14(handleQuoteToChat);handleQuoteToChatRef.current=handleQuoteToChat;let handleCopyPathRef=useRef14(handleCopyPath);handleCopyPathRef.current=handleCopyPath;let revealPathInExplorerRef=useRef14(actions.revealPathInExplorer);revealPathInExplorerRef.current=actions.revealPathInExplorer;let tRef=useRef14(t);tRef.current=t,useEffect14(()=>{let onKeyDown=event=>{if(!isWorkbenchVisibleInDom())return;let currentShortcutPrefs=sdkRef.current.workbench.getShortcutPreferences?.(),dir=matchHistoryNavigationShortcut(event,void 0,currentShortcutPrefs);if(dir){if(isNonEditorEditableTarget(event))return;event.preventDefault(),event.stopPropagation(),executeHistoryNavigation(dir);return}let tabAction=matchEditorTabShortcut(event,void 0,currentShortcutPrefs);if(tabAction&&!(pendingClosePathRef.current||isModalDialogOpenInDom())){if(tabAction.type==="save-all-tabs"){if(isNonEditorEditableTarget(event))return;event.preventDefault(),event.stopPropagation(),handleSaveAllDirtyTabsRef.current();return}if(tabAction.type==="quote-to-chat"){if(!activeFilePathRef.current||isNonEditorEditableTarget(event))return;event.preventDefault(),event.stopPropagation(),handleQuoteToChatRef.current();return}if(tabAction.type==="close-active-tab"){if(!activeFilePathRef.current||isNonEditorEditableTarget(event))return;event.preventDefault(),event.stopPropagation(),handleRequestCloseTabRef.current(activeFilePathRef.current);return}if(tabAction.type==="reopen-closed-tab"){if(isNonEditorEditableTarget(event)||!editorTabsRef.current.reopenLastClosedTab())return;event.preventDefault(),event.stopPropagation();return}if(tabAction.type==="cycle-tab"){if(isNonEditorEditableTarget(event)||editorTabsRef.current.state.tabs.length<=1)return;event.preventDefault(),event.stopPropagation(),editorTabsRef.current.cycleTab(tabAction.direction);return}if(tabAction.type==="activate-tab-index"){if(isNonEditorEditableTarget(event)||tabAction.index>editorTabsRef.current.state.tabs.length)return;event.preventDefault(),event.stopPropagation(),editorTabsRef.current.activateTabByIndex(tabAction.index);return}if(tabAction.type==="toggle-word-wrap"){if(!activeFilePathRef.current||isNonEditorEditableTarget(event))return;event.preventDefault(),event.stopPropagation(),setWrapLines(v=>!v);return}if(tabAction.type==="reveal-in-explorer"){if(!activeFilePathRef.current||isNonEditorEditableTarget(event))return;event.preventDefault(),event.stopPropagation(),revealPathInExplorerRef.current(activeFilePathRef.current);return}if(tabAction.type==="copy-relative-path"){if(!activeFilePathRef.current||isNonEditorEditableTarget(event))return;event.preventDefault(),event.stopPropagation(),copyPathWithToast(()=>handleCopyPathRef.current(),()=>{sdkRef.current.ui.toast({message:tRef.current("explorer.menuCopiedRelativePath"),tone:"info",durationMs:1600})})}}},onMouseDown=event=>{!isWorkbenchVisibleInDom()||!matchHistoryNavigationMouseButton(event.button)||event.preventDefault()},onMouseUp=event=>{if(!isWorkbenchVisibleInDom())return;let dir=matchHistoryNavigationMouseButton(event.button);dir&&(event.preventDefault(),event.stopPropagation(),executeHistoryNavigation(dir))};return window.addEventListener("keydown",onKeyDown,!0),window.addEventListener("mousedown",onMouseDown,!0),window.addEventListener("mouseup",onMouseUp,!0),()=>{window.removeEventListener("keydown",onKeyDown,!0),window.removeEventListener("mousedown",onMouseDown,!0),window.removeEventListener("mouseup",onMouseUp,!0)}},[activeFilePathRef,editorTabsRef,executeHistoryNavigation,handleRequestCloseTabRef,handleSaveAllDirtyTabsRef,sdkRef,setWrapLines]);let handleFindReferences=useCallback10(async request=>{let diagApi=sdk.workbench?.diagnostics;if(!diagApi||!projectId||!request.path)return;refQueryGenRef.current+=1;let queryGen=refQueryGenRef.current;focusBottomPanel("references"),setReferencesState({path:request.path,line:request.line,column:request.column,loading:!0,locations:[]});try{let res=await diagApi.getReferences({path:request.path,line:request.line,column:request.column,includeDeclaration:!0,projectId});if(refQueryGenRef.current!==queryGen)return;res.ok?setReferencesState({path:request.path,line:request.line,column:request.column,loading:!1,locations:res.data}):setReferencesState({path:request.path,line:request.line,column:request.column,loading:!1,error:res.message||"Language server unavailable for references.",locations:[]})}catch(err){if(refQueryGenRef.current!==queryGen)return;setReferencesState({path:request.path,line:request.line,column:request.column,loading:!1,error:err instanceof Error?err.message:"Failed to fetch references.",locations:[]})}},[focusBottomPanel,projectId,refQueryGenRef,sdk,setReferencesState]);return{handleOpenLocation,handleNavigationJump,executeHistoryNavigation,handleFindReferences}}import{useEffect as useEffect15}from"react";function useEditorParamSync({projectId,params,paramPath,paramHighlightLine,paramHighlightColumn,refreshSeq,editorTabs,navHistory,prevProjectIdRef,refQueryGenRef,lastSyncedParamRef,activeFilePathRef,cursorRef,pendingHistoryNavRef,resetTabViewerOverrides,setReadOnlyPaths,setPendingClosePath,setConflictsByPath,setError,setMediaError,setMediaLoading,setMediaOversized,setSelection,setStreaming,setStatPending}){useEffect15(()=>{let projectSwitched=prevProjectIdRef.current!==projectId;if(prevProjectIdRef.current=projectId,projectSwitched){refQueryGenRef.current+=1,lastSyncedParamRef.current="",pendingHistoryNavRef.current=null,setReadOnlyPaths(new Set),setPendingClosePath(null),setConflictsByPath({}),setError(""),setMediaError(""),setMediaLoading(!1),setMediaOversized(!1),resetTabViewerOverrides(),setSelection(null),setStreaming(!1),setStatPending(!1);return}let paramProjectId=typeof params?.projectId=="string"&&params.projectId.trim()?params.projectId.trim():null;if(paramProjectId&&projectId&&paramProjectId!==projectId||!paramPath)return;let syncKey=`${paramPath}:${paramHighlightLine}:${paramHighlightColumn}:${refreshSeq}`;if(lastSyncedParamRef.current===syncKey)return;lastSyncedParamRef.current=syncKey;let currentPath=activeFilePathRef.current;currentPath&&!navHistory.isRecordingSuppressed()&&navHistory.recordOrigin({path:currentPath,line:cursorRef.current.line,column:cursorRef.current.column},{path:paramPath,line:paramHighlightLine>0?paramHighlightLine:1,column:paramHighlightColumn>0?paramHighlightColumn:1}),pendingHistoryNavRef.current=null,editorTabs.openTab(paramPath,paramHighlightLine>0?paramHighlightLine:void 0,paramHighlightColumn>0?paramHighlightColumn:void 0)},[paramPath,paramHighlightLine,paramHighlightColumn,refreshSeq,projectId])}import{useCallback as useCallback11,useEffect as useEffect16,useMemo as useMemo8,useRef as useRef15,useState as useState14}from"react";function useEditorViewerState({sdk,projectId,filePath,reloadNonce,t}){let[tabViewerOverrides,setTabViewerOverrides]=useState14({}),[viewerRegistrySeq,setViewerRegistrySeq]=useState14(0),[openWithOpen,setOpenWithOpen]=useState14(!1),openWithRef=useRef15(null),openWithTriggerRef=useRef15(null);useEffect16(()=>{let unsub=sdk.ui.subscribeFileViewers?.(()=>{setViewerRegistrySeq(n=>n+1)});return()=>{unsub?.()}},[sdk]),useEffect16(()=>{if(!openWithOpen)return;let handlePointerDown=event=>{openWithRef.current&&!openWithRef.current.contains(event.target)&&setOpenWithOpen(!1)},handleKeyDown=event=>{event.key==="Escape"&&(setOpenWithOpen(!1),openWithTriggerRef.current?.focus())};return document.addEventListener("mousedown",handlePointerDown),document.addEventListener("keydown",handleKeyDown),()=>{document.removeEventListener("mousedown",handlePointerDown),document.removeEventListener("keydown",handleKeyDown)}},[openWithOpen]);let fileMeta=useMemo8(()=>classifyEditorFile(filePath),[filePath]),fileExt=useMemo8(()=>extractFileExtension(filePath),[filePath]),customViewers=useMemo8(()=>filePath?sdk.ui.getFileViewers?.(filePath)??[]:[],[filePath,sdk,viewerRegistrySeq]),availableViewers=useMemo8(()=>resolveAvailableViewers(filePath,customViewers),[filePath,customViewers]),preferredViewerId=useMemo8(()=>fileExt?sdk.ui.getPreferredFileViewer?.(fileExt)??null:null,[fileExt,sdk,viewerRegistrySeq]),activeViewerId=useMemo8(()=>resolveActiveViewerId({availableViewers,tabOverrideId:filePath?tabViewerOverrides[filePath]:null,preferredViewerId}),[availableViewers,filePath,tabViewerOverrides,preferredViewerId]),activeViewer=useMemo8(()=>availableViewers.find(viewer=>viewer.id===activeViewerId)??availableViewers[0],[availableViewers,activeViewerId]),isMediaPreviewActive=activeViewer?.kind==="media",isMarkdownPreviewActive=activeViewer?.kind==="markdown",isMarkdownSplitActive=activeViewer?.kind==="markdown-split",isCustomViewerActive=activeViewer?.kind==="custom",isCodeEditorActive=!activeViewer||activeViewer.kind==="code"||activeViewer.kind==="markdown-split",selectViewerForActiveTab=useCallback11(viewerId=>{filePath&&(setTabViewerOverrides(prev=>({...prev,[filePath]:viewerId})),setOpenWithOpen(!1))},[filePath]),getViewerDisplayLabel=useCallback11(viewer=>viewer.kind==="media"?t("editor.viewerMediaPreview"):viewer.kind==="markdown"?t("editor.viewerMarkdownPreview"):viewer.kind==="markdown-split"?t("editor.viewerMarkdownSplit"):viewer.kind==="code"?t("editor.viewerCodeEditor"):viewer.customLabel||viewer.id,[t]),rawMediaUrl=useMemo8(()=>{if(!filePath||!isMediaPreviewActive&&!isCustomViewerActive)return null;let fromSdk=sdk.workbench?.files?.getRawUrl?.({path:filePath,projectId,...reloadNonce>0?{cacheBust:reloadNonce}:{}});return fromSdk!==void 0?fromSdk:buildRawProjectFileUrl(projectId,filePath,reloadNonce)},[filePath,isMediaPreviewActive,isCustomViewerActive,projectId,reloadNonce,sdk]);useEffect16(()=>{if(!fileMeta.isMarkdown||!filePath)return;let handleKeyDown=event=>{if(!(event.metaKey||event.ctrlKey)||event.key.toLowerCase()!=="v")return;let target=event.target instanceof HTMLElement?event.target:null;target&&(target.tagName==="INPUT"||target.tagName==="TEXTAREA"||target.isContentEditable)&&!target.closest(".monaco-editor")||(event.shiftKey&&!event.altKey?(event.preventDefault(),selectViewerForActiveTab(resolveMarkdownToggleTarget(activeViewerId,"preview"))):event.altKey&&!event.shiftKey&&(event.preventDefault(),selectViewerForActiveTab(resolveMarkdownToggleTarget(activeViewerId,"split"))))};return window.addEventListener("keydown",handleKeyDown),()=>{window.removeEventListener("keydown",handleKeyDown)}},[activeViewerId,fileMeta.isMarkdown,filePath,selectViewerForActiveTab]);let resetTabViewerOverrides=useCallback11(()=>{setTabViewerOverrides({})},[]);return{fileMeta,fileExt,availableViewers,preferredViewerId,activeViewerId,activeViewer,isMediaPreviewActive,isMarkdownPreviewActive,isMarkdownSplitActive,isCustomViewerActive,isCodeEditorActive,openWithOpen,setOpenWithOpen,openWithRef,openWithTriggerRef,rawMediaUrl,selectViewerForActiveTab,getViewerDisplayLabel,resetTabViewerOverrides}}import{useCallback as useCallback12}from"react";function useTabSaveLifecycle(opts){let{projectId,sdk,editorTabs,filePath,streaming,statPending,readOnlyPaths,pendingClosePath,editorTabsRef,activeFilePathRef,cursorRef,loadGenRef,savingRef,savingAllRef,savedInCurrentLoadRef,prevProjectIdRef,setSaving,setConflictsByPath,setPendingClosePath,t}=opts,saveTabContent=useCallback12(async(targetPath,textToSave,forceOverwrite=!1,silent=!1)=>{let saveFn=sdk.workbench?.files?.saveContent,targetTab=getEditorTab(editorTabsRef.current.state,targetPath);if(!saveFn||!targetPath||savingRef.current||isDependencyReadOnlyPath(targetPath)||readOnlyPaths.has(targetPath)||targetPath===filePath&&(streaming||statPending))return!1;let saveGen=loadGenRef.current;savingRef.current=!0,setSaving(!0),setConflictsByPath(prev=>{if(!(targetPath in prev))return prev;let next={...prev};return delete next[targetPath],next});try{let binary=editorTabs.getBuffer(targetPath)?.binary,res=binary?await saveBinaryDraft(sdk,editorTabs,projectId,targetPath,t):await saveFn({path:targetPath,content:textToSave,...forceOverwrite||targetTab?.mtimeMs===void 0?{}:{expectedMtimeMs:targetTab.mtimeMs},projectId});return targetPath===filePath&&loadGenRef.current!==saveGen?!1:res.ok?(targetPath===filePath&&(savedInCurrentLoadRef.current=!0),binary||editorTabs.markSaved(targetPath,textToSave,{mtimeMs:res.data.mtimeMs,fileSize:res.data.bytesWritten}),silent||sdk.ui.toast({message:`Saved ${basename(targetPath)}`,tone:"info",durationMs:1800}),!0):res.reason==="conflict"?(setConflictsByPath(prev=>({...prev,[targetPath]:{path:targetPath,message:res.message||"File was modified on disk (for example by an Agent or external tool).",currentMtimeMs:"details"in res&&typeof res.details?.currentMtimeMs=="number"?res.details.currentMtimeMs:void 0}})),!1):(sdk.ui.toast({message:res.message||`Failed to save ${basename(targetPath)}`,tone:"error",durationMs:3200}),!1)}catch(err){return targetPath===filePath&&loadGenRef.current!==saveGen||sdk.ui.toast({message:err instanceof Error?err.message:"Failed to save file",tone:"error",durationMs:3200}),!1}finally{savingRef.current=!1,setSaving(!1)}},[editorTabs,editorTabsRef,filePath,loadGenRef,projectId,readOnlyPaths,savedInCurrentLoadRef,savingRef,sdk,setConflictsByPath,setSaving,statPending,streaming,t]),handleSave=useCallback12(async(textToSave,forceOverwrite=!1)=>{filePath&&await saveTabContent(filePath,textToSave,forceOverwrite)},[filePath,saveTabContent]),handleSaveAllDirtyTabs=useCallback12(async()=>{if(savingAllRef.current||savingRef.current)return;let dirtyPaths=editorTabsRef.current.state.tabs.filter(tab=>tab.isDirty&&!isDependencyReadOnlyPath(tab.path)&&!readOnlyPaths.has(tab.path)).map(tab=>tab.path);if(dirtyPaths.length===0){sdk.ui.toast({message:t("editor.noDirtyTabsToSave"),tone:"info",durationMs:1800});return}let startProjectId=projectId;savingAllRef.current=!0;let result;try{result=await runSaveAllDirtyTabs({dirtyPaths,startProjectId,getCurrentProjectId:()=>prevProjectIdRef.current,getLatestTab:targetPath=>getEditorTab(editorTabsRef.current.state,targetPath),isReadOnlyPath:targetPath=>isDependencyReadOnlyPath(targetPath)||readOnlyPaths.has(targetPath),saveTab:(targetPath,draftContent)=>saveTabContent(targetPath,draftContent,!1,!0)})}finally{savingAllRef.current=!1}result.abortedByProjectSwitch||(result.failedCount===0&&result.savedCount>0?sdk.ui.toast({message:t("editor.savedAllCount",{count:result.savedCount}),tone:"info",durationMs:2e3}):result.failedCount>0&&(result.firstFailedPath&&result.firstFailedPath!==activeFilePathRef.current&&editorTabsRef.current.setActiveTab(result.firstFailedPath),sdk.ui.toast({message:t("editor.savedAllPartial",{saved:result.savedCount,failed:result.failedCount}),tone:"warning",durationMs:3200})))},[activeFilePathRef,editorTabsRef,prevProjectIdRef,projectId,readOnlyPaths,saveTabContent,savingAllRef,savingRef,sdk,t]),handleRequestCloseTab=useCallback12(async targetPath=>{let before=editorTabs.getBuffer(targetPath);if(!before)return;let flush=before.binary?.flush,flushed=before.isDirty||!flush||await flush().catch(()=>!1),targetTab=editorTabs.getBuffer(targetPath);if(!(!targetTab||projectId!==sdk.context.getActiveProjectId()||targetTab.binary?.flush!==flush)){if(!flushed||targetTab.isDirty){setPendingClosePath(targetPath),targetPath!==filePath&&editorTabs.setActiveTab(targetPath);return}pendingClosePath===targetPath&&setPendingClosePath(null),editorTabs.closeTab(targetPath,targetPath===filePath?cursorRef.current:void 0)}},[cursorRef,editorTabs,filePath,pendingClosePath,projectId,sdk,setPendingClosePath]),handleSaveAndClose=useCallback12(async()=>{if(!pendingClosePath)return;let targetTab=getEditorTab(editorTabs.state,pendingClosePath);if(!targetTab){setPendingClosePath(null);return}await saveTabContent(pendingClosePath,targetTab.draftContent,!1)&&!editorTabs.getBuffer(pendingClosePath)?.isDirty&&(editorTabs.closeTab(pendingClosePath,pendingClosePath===filePath?cursorRef.current:void 0),setPendingClosePath(null))},[cursorRef,editorTabs,filePath,pendingClosePath,saveTabContent,setPendingClosePath]),handleDiscardAndClose=useCallback12(()=>{pendingClosePath&&(editorTabs.closeTab(pendingClosePath,pendingClosePath===filePath?cursorRef.current:void 0),setPendingClosePath(null))},[cursorRef,editorTabs,filePath,pendingClosePath,setPendingClosePath]);return{saveTabContent,handleSave,handleSaveAllDirtyTabs,handleRequestCloseTab,handleSaveAndClose,handleDiscardAndClose}}import{useEffect as useEffect17,useMemo as useMemo9,useRef as useRef16,useState as useState15}from"react";import{jsx as jsx20,jsxs as jsxs17}from"react/jsx-runtime";function VimCheatsheetModal({snapshot,onClose,onOpenVimExtensions}){let{locale,t}=usePluginI18n(),lang=locale==="zh"?"zh":"en",[query,setQuery]=useState15(""),[category,setCategory]=useState15("all"),[showDisabled,setShowDisabled]=useState15(!1),searchInputRef=useRef16(null);useEffect17(()=>{searchInputRef.current?.focus();let onKeyDown=ev=>{ev.key==="Escape"&&(ev.preventDefault(),ev.stopPropagation(),onClose())};return window.addEventListener("keydown",onKeyDown,!0),()=>window.removeEventListener("keydown",onKeyDown,!0)},[onClose]);let cheatsheet=useMemo9(()=>buildActiveVimCheatsheet(snapshot,{includeDisabled:showDisabled}),[snapshot,showDisabled]),filtered=useMemo9(()=>filterVimCheatsheetEntries(cheatsheet.entries,{category,query,locale:lang}),[cheatsheet.entries,category,query,lang]),grouped=useMemo9(()=>cheatsheet.categories.map(cat=>({category:cat,items:filtered.filter(item=>item.category===cat.id)})).filter(group=>group.items.length>0),[cheatsheet.categories,filtered]);return jsx20("div",{className:"ce-vim-sheet-backdrop",role:"dialog","aria-modal":"true","aria-label":t("vimCheatsheet.title"),onClick:ev=>{ev.target===ev.currentTarget&&onClose()},onKeyDown:ev=>{ev.key==="Escape"&&onClose()},children:jsxs17("div",{className:"ce-vim-sheet-modal",children:[jsxs17("div",{className:"ce-vim-sheet-header",children:[jsxs17("div",{className:"ce-vim-sheet-title-wrap",children:[jsx20(Keyboard,{size:15,"aria-hidden":"true"}),jsx20("h3",{className:"ce-vim-sheet-title",children:t("vimCheatsheet.title")}),jsx20("span",{className:"ce-vim-sheet-badge",children:t("vimCheatsheet.activeCount",{enabled:cheatsheet.enabledExtensionCount,total:cheatsheet.totalExtensionCount})})]}),jsxs17("div",{className:"ce-vim-sheet-header-actions",children:[onOpenVimExtensions&&jsx20("button",{type:"button",className:"ce-btn ce-btn-outline ce-vim-sheet-manage-btn",onClick:()=>{onClose(),onOpenVimExtensions()},children:t("vimCheatsheet.manageExtensions")}),jsx20(HostTooltip,{content:t("vimCheatsheet.close"),children:jsx20("button",{type:"button",className:"ce-icon-btn","aria-label":t("vimCheatsheet.close"),onClick:onClose,children:jsx20(X,{size:14,"aria-hidden":"true"})})})]})]}),jsxs17("div",{className:"ce-vim-sheet-toolbar",children:[jsxs17("div",{className:"ce-vim-sheet-search-wrap",children:[jsx20(Search,{size:13,className:"ce-vim-sheet-search-icon","aria-hidden":"true"}),jsx20("input",{ref:searchInputRef,type:"text",className:"ce-input ce-vim-sheet-search",value:query,onChange:ev=>setQuery(ev.target.value),placeholder:t("vimCheatsheet.searchPlaceholder"),"aria-label":t("vimCheatsheet.searchPlaceholder")})]}),jsxs17("label",{className:"ce-vim-sheet-toggle-disabled",children:[jsx20(HostCheckbox,{checked:showDisabled,onCheckedChange:setShowDisabled}),jsx20("span",{children:t("vimCheatsheet.showDisabled")})]})]}),jsxs17("div",{className:"ce-vim-sheet-tabs",role:"tablist","aria-label":t("vimCheatsheet.categoriesAria"),children:[jsx20("button",{type:"button",role:"tab","aria-selected":category==="all",className:"ce-ext-tab","data-active":category==="all",onClick:()=>setCategory("all"),children:t("vimCheatsheet.categoryAll")}),cheatsheet.categories.map(cat=>jsx20("button",{type:"button",role:"tab","aria-selected":category===cat.id,className:"ce-ext-tab","data-active":category===cat.id,onClick:()=>setCategory(cat.id),children:cat.label[lang]},cat.id))]}),jsx20("div",{className:"ce-vim-sheet-body",children:grouped.length===0?jsx20("div",{className:"ce-vim-sheet-empty",children:t("vimCheatsheet.empty")}):grouped.map(({category:cat,items})=>jsxs17("section",{className:"ce-vim-sheet-section",children:[jsx20("h4",{className:"ce-vim-sheet-section-title",children:cat.label[lang]}),jsx20("div",{className:"ce-vim-sheet-list",children:items.map(item=>jsxs17("div",{className:"ce-vim-sheet-row","data-disabled":!item.enabled,children:[jsx20("div",{className:"ce-vim-sheet-keys",children:item.keys.map(k=>jsx20("kbd",{className:"ce-vim-kbd",children:k},k))}),jsxs17("div",{className:"ce-vim-sheet-info",children:[jsxs17("div",{className:"ce-vim-sheet-row-top",children:[jsx20("span",{className:"ce-vim-sheet-row-title",children:item.title[lang]}),jsx20("span",{className:"ce-vim-sheet-mode","data-mode":item.mode.toLowerCase(),children:item.mode}),jsxs17("span",{className:"ce-vim-sheet-ext-tag",children:[item.extensionName[lang],item.enabled?"":` \xB7 ${t("vimCheatsheet.disabledTag")}`]})]}),jsx20("p",{className:"ce-vim-sheet-row-desc",children:item.description[lang]})]})]},item.id))})]},cat.id))})]})})}import{jsx as jsx21}from"react/jsx-runtime";function CodeViewerSurface({resourceKey,params,refreshSeq,projectId,sdk,actions}){let CodeEditor=sdk.ui.components.CodeEditor,CodeViewer=sdk.ui.components.CodeViewer,FilePreview=sdk.ui.components.FilePreview,SplitPane=sdk.ui.components.SplitPane,paramPath=String(params?.path||(resourceKey&&resourceKey!==CODE_EDITOR_RESOURCE_KEY?resourceKey:"")),paramHighlightLine=Number(params?.highlightLine)||0,paramHighlightColumn=Number(params?.highlightColumn)||1,editorTabs=actions.useEditorTabs(projectId),navHistory=actions.useNavigationHistory(projectId),{diagnostics,lspDiagnostics}=actions.useProjectDiagnostics(projectId),[pinned,togglePin]=actions.usePinnedFiles(projectId),[streaming,setStreaming]=useState16(!1),[statPending,setStatPending]=useState16(!1),[readOnlyPaths,setReadOnlyPaths]=useState16(()=>new Set),[saving,setSaving]=useState16(!1),[conflictsByPath,setConflictsByPath]=useState16({}),[pendingClosePath,setPendingClosePath]=useState16(null),[pendingCloseGroupId,setPendingCloseGroupId]=useState16(null),{locale,t}=usePluginI18n(),lspProgress=useLspProgressState(sdk,projectId),[wrapLines,setWrapLines]=useState16(!1),[vimCheatsheetOpen,setVimCheatsheetOpen]=useState16(!1),[selection,setSelection]=useState16(null),[reloadNonce,setReloadNonce]=useState16(0),[error,setError]=useState16(""),[mediaLoading,setMediaLoading]=useState16(!1),[mediaError,setMediaError]=useState16(""),[mediaOversized,setMediaOversized]=useState16(!1),[cursor,setCursor]=useState16({line:paramHighlightLine>0?paramHighlightLine:1,column:paramHighlightColumn}),cursorRef=useRef17(cursor);cursorRef.current=cursor;let activeFilePathRef=useRef17(""),pendingHistoryNavRef=useRef17(null),referencesPanel=actions.useReferencesPanel(projectId),setDrawerTab=referencesPanel.setActiveTab,referencesState=referencesPanel.referencesState,closeConfirmRef=useRef17(null),loadGenRef=useRef17(0),refQueryGenRef=useRef17(0),savingRef=useRef17(!1),savingAllRef=useRef17(!1),savedInCurrentLoadRef=useRef17(!1),lastReloadNonceRef=useRef17(0),prevProjectIdRef=useRef17(projectId),lastSyncedParamRef=useRef17(""),sdkRef=useRef17(sdk);sdkRef.current=sdk;let editorTabsRef=useRef17(editorTabs);editorTabsRef.current=editorTabs;let handleDeletedHistoryTargetRef=useRef17(null),focusBottomPanel=useCallback13(targetTab=>{setDrawerTab(targetTab),sdk.ui.focusSlot?.("ide-bottom-panel","problems")},[sdk,setDrawerTab]),activeTab=getEditorTab(editorTabs.state,editorTabs.state.activePath),filePath=activeTab?.path??"";activeFilePathRef.current=filePath;let viewer=useEditorViewerState({sdk,projectId,filePath,reloadNonce,t}),activeGroupId=editorTabs.groupsState.activeGroupId,split=isSplitLayout(editorTabs.groupsState),{editorActionRequest,triggerEditorAction}=useEditorActionRequest(!split&&viewer.isCodeEditorActive&&filePath&&!error?JSON.stringify([projectId,activeGroupId,filePath,viewer.activeViewerId,reloadNonce]):null,!!(activeTab?.loaded&&!streaming&&!statPending)),ext=useEditorExtensions({sdk,projectId,activePath:editorTabs.state.activePath,locale,t,triggerEditorAction}),{copiedPath,handleCopyPath,handleQuoteToChat}=useEditorClipboardActions({sdk,activePath:editorTabs.state.activePath,filePath,selection,t});useEditorParamSync({projectId,params,paramPath,paramHighlightLine,paramHighlightColumn,refreshSeq,editorTabs,navHistory,prevProjectIdRef,refQueryGenRef,lastSyncedParamRef,activeFilePathRef,cursorRef,pendingHistoryNavRef,resetTabViewerOverrides:viewer.resetTabViewerOverrides,setReadOnlyPaths,setPendingClosePath,setConflictsByPath,setError,setMediaError,setMediaLoading,setMediaOversized,setSelection,setStreaming,setStatPending}),useEffect18(()=>{pendingClosePath&&closeConfirmRef.current?.focus()},[pendingClosePath]),useEffect18(()=>{setSelection(null)},[filePath]);let content=activeTab?.draftContent??"",isDirty=activeTab?.isDirty??!1,mtimeMs=activeTab?.mtimeMs,fileSize=activeTab?.fileSize??0,isLoaded=activeTab?.loaded??!1,isPinned=!!(filePath&&pinned.includes(filePath)),activeConflict=filePath?conflictsByPath[filePath]??null:null,externalChange=activeConflict?void 0:activeTab?.externalChange,astInlineFix=useAstInlineFix({projectId,sdk,actions,filePath,content,onApplyContent:(targetPath,nextContent)=>editorTabs.updateDraft(targetPath,nextContent),t});useActiveTabLoader({projectId,sdk,editorTabs,filePath,activeTab,binaryViewer:!!viewer.activeViewer?.customViewer?.binary,paramPath,paramHighlightLine,paramHighlightColumn,refreshSeq,reloadNonce,isMediaPreviewActive:viewer.isMediaPreviewActive,isCustomViewerActive:viewer.isCustomViewerActive,isLoaded,isDirty,fileMeta:viewer.fileMeta,rawMediaUrl:viewer.rawMediaUrl,loadGenRef,lastReloadNonceRef,savingRef,savingAllRef,savedInCurrentLoadRef,pendingHistoryNavRef,handleDeletedHistoryTargetRef,setStreaming,setStatPending,setSaving,setError,setMediaLoading,setMediaError,setMediaOversized,setReadOnlyPaths,setConflictsByPath,t});let diagSummary=useMemo10(()=>aggregateDiagnosticsByTreePath(diagnostics),[diagnostics]),fileDiagnostics=useMemo10(()=>filePath?diagnostics.filter(item=>item.path===filePath):[],[diagnostics,filePath]),fileLspDiagnostics=useMemo10(()=>filePath?lspDiagnostics.filter(item=>item.path===filePath):[],[lspDiagnostics,filePath]),handleEditorMarkersChange=useCallback13(markers=>{filePath&&actions.reportEditorDiagnostics(projectId,filePath,markers)},[actions,filePath,projectId]),lineCount=useMemo10(()=>{if(!content)return 0;let count=1;for(let i=0;i<content.length;i+=1)content.charCodeAt(i)===10&&(count+=1);return count},[content]),lifecycle=useTabSaveLifecycle({projectId,sdk,editorTabs,filePath,streaming,statPending,readOnlyPaths,pendingClosePath,editorTabsRef,activeFilePathRef,cursorRef,loadGenRef,savingRef,savingAllRef,savedInCurrentLoadRef,prevProjectIdRef,setSaving,setError,setConflictsByPath,setPendingClosePath,t}),handleRequestCloseTabRef=useRef17(lifecycle.handleRequestCloseTab);handleRequestCloseTabRef.current=lifecycle.handleRequestCloseTab;let handleSaveAllDirtyTabsRef=useRef17(lifecycle.handleSaveAllDirtyTabs);handleSaveAllDirtyTabsRef.current=lifecycle.handleSaveAllDirtyTabs;let nav=useEditorNavigation({projectId,sdk,actions,editorTabs,navHistory,referencesPanel,pendingClosePath,sdkRef,editorTabsRef,activeFilePathRef,cursorRef,pendingHistoryNavRef,handleDeletedHistoryTargetRef,handleRequestCloseTabRef,handleSaveAllDirtyTabsRef,refQueryGenRef,handleQuoteToChat,handleCopyPath,focusBottomPanel,setCursor,setWrapLines,t}),isReadOnlyFile=!!(filePath&&(isDependencyReadOnlyPath(filePath)||readOnlyPaths.has(filePath))),canSave=!!(!isReadOnlyFile&&!editorTabs.groupsState.buffers[filePath]?.binary?.readOnly&&typeof sdk.workbench?.files?.saveContent=="function"&&CodeEditor&&filePath),canFindRefs=!!(sdk.workbench?.diagnostics&&projectId&&filePath&&!filePath.startsWith("@external/")),inferredLanguage=filePath?resolveMonacoLanguageId(filePath,void 0,{dynamicRules:ext.dynamicRules,fileAssociations:ext.fileAssociations}):inferLanguage(filePath),langOverrideKey=filePath?`${projectId??""}:${filePath}`:"",explicitLanguageOverride=langOverrideKey?ext.languageOverrides[langOverrideKey]:void 0,language=explicitLanguageOverride??inferredLanguage,dirtyInlineBytes=useMemo10(()=>{if(!viewer.isMediaPreviewActive||!viewer.fileMeta.supportsSourceToggle||!isDirty)return;let encoded=new TextEncoder().encode(content);return encoded.buffer.slice(encoded.byteOffset,encoded.byteOffset+encoded.byteLength)},[content,viewer.fileMeta.supportsSourceToggle,isDirty,viewer.isMediaPreviewActive]),pendingCloseTab=pendingClosePath?getEditorTab(editorTabs.state,pendingClosePath):void 0,pathSegments=useMemo10(()=>{if(filePath.startsWith("@external/")){let rest=filePath.slice(10).replace(/\\/gu,"/").split("/").filter(Boolean);return[t("editor.externalReadOnly"),...rest.length>4?["\u2026",...rest.slice(-4)]:rest]}return filePath.replace(/\\/gu,"/").split("/").filter(Boolean)},[filePath,t]),handleRequestCloseTabInSplit=useCallback13((groupId,targetPath)=>{let tabs=editorTabsRef.current,openGroupCount=listGroupLeaves(tabs.groupsState.root).filter(leaf=>leaf.tabs.includes(targetPath)).length;if(!tabs.groupsState.buffers[targetPath]?.isDirty||openGroupCount>1){tabs.closeTabInGroup(groupId,targetPath);return}tabs.focusGroup(groupId),tabs.openTabInGroup(groupId,targetPath),setPendingCloseGroupId(groupId),setPendingClosePath(targetPath)},[]),vimCheatsheet=vimCheatsheetOpen&&jsx21(VimCheatsheetModal,{snapshot:ext.editorExtSnapshot,onClose:()=>setVimCheatsheetOpen(!1),onOpenVimExtensions:()=>sdkRef.current.ui.focusSlot?.("ide-sidebar","extensions")});return split?jsx21(SplitEditorLayout,{vimCheatsheet,projectId,sdk,actions,editorTabs,CodeEditor,CodeViewer,SplitPane,lspDiagnostics,fileDiagnostics,diagSummary,activeGroupId,pinned,wrapLines,editorActionRequest,isDirty,cursor,lspProgress,pendingClosePath,pendingCloseGroupId,closeConfirmRef,sdkRef,editorTabsRef,handleSaveAllDirtyTabsRef,setPendingClosePath:next=>{next===null&&setPendingCloseGroupId(null),setPendingClosePath(next)},setWrapLines,setSelection,setVimCheatsheetOpen,togglePin,handleRequestCloseTabInSplit,saveTabContent:lifecycle.saveTabContent,executeHistoryNavigation:nav.executeHistoryNavigation,handleOpenLocation:nav.handleOpenLocation,handleFindReferences:nav.handleFindReferences,focusBottomPanel,setCursor,t}):jsx21(SinglePaneEditorShell,{activeGroupId,actions,filePath,content,navHistory,cursorRef,pendingHistoryNavRef,closeConfirmRef,pendingCloseTabPath:pendingCloseTab?.path??null,externalChange,diagnosticsByFile:diagSummary.byFile,vimCheatsheet,langOverrideKey,canSave,saving,handleFormatDocument:ext.handleFormatDocument,handleQuoteToChat,handleCopyPath,handleSaveAndClose:lifecycle.handleSaveAndClose,handleDiscardAndClose:lifecycle.handleDiscardAndClose,handleSaveAllDirtyTabs:lifecycle.handleSaveAllDirtyTabs,handleRequestCloseTab:path=>{lifecycle.handleRequestCloseTab(path)},handleSelectLanguage:ext.handleSelectLanguage,handleSetFileAssociation:ext.handleSetFileAssociation,triggerEditorAction,togglePin,focusBottomPanel,executeHistoryNavigation:nav.executeHistoryNavigation,setPendingClosePath,setOpenWithOpen:viewer.setOpenWithOpen,setWrapLines,setConflictsByPath,t,toolbar:{filePath,pathSegments,fileMeta:viewer.fileMeta,fileExt:viewer.fileExt,fileSize,language,streaming,statPending,isDirty,saving,isPinned,copiedPath,wrapLines,canSave,canFindRefs,hasCodeEditor:!!CodeEditor,isCodeEditorActive:viewer.isCodeEditorActive,isMediaPreviewActive:viewer.isMediaPreviewActive,isMarkdownPreviewActive:viewer.isMarkdownPreviewActive,isMarkdownSplitActive:viewer.isMarkdownSplitActive,availableViewers:viewer.availableViewers,activeViewerId:viewer.activeViewerId,preferredViewerId:viewer.preferredViewerId,openWithOpen:viewer.openWithOpen,openWithRef:viewer.openWithRef,openWithTriggerRef:viewer.openWithTriggerRef,selection,shortcutPrefs:ext.shortcutPrefs,canSetPreferredFileViewer:!!sdk.ui.setPreferredFileViewer,getViewerDisplayLabel:viewer.getViewerDisplayLabel},saveTab:lifecycle.saveTabContent,mainContent:{projectId,sdk,sdkRef,editorTabs,editorTabsRef,activeGroupId,activeFilePathRef,handleSaveAllDirtyTabsRef,handleRequestCloseTabRef,filePath,fileMeta:viewer.fileMeta,fileSize,content,language,explicitLanguageOverride,error,isDirty,isLoaded,streaming,statPending,isReadOnlyFile,wrapLines,reloadNonce,isMediaPreviewActive:viewer.isMediaPreviewActive,isMarkdownPreviewActive:viewer.isMarkdownPreviewActive,isMarkdownSplitActive:viewer.isMarkdownSplitActive,isCustomViewerActive:viewer.isCustomViewerActive,activeViewer:viewer.activeViewer,mediaOversized,mediaError,mediaLoading,rawMediaUrl:viewer.rawMediaUrl,dirtyInlineBytes,activeConflict,lspProgressActive:lspProgress.isActive,fileLspDiagnostics,revealTarget:activeTab?.revealTarget,revealLine:activeTab?.revealLine,revealColumn:activeTab?.revealColumn,revealSeq:activeTab?.revealSeq,editorActionRequest,CodeEditor,CodeViewer,FilePreview,SplitPane,setReloadNonce,setMediaError,setConflictsByPath,setCursor,setSelection,setVimCheatsheetOpen,selectViewerForActiveTab:viewer.selectViewerForActiveTab,handleSave:lifecycle.handleSave,handleOpenLocation:nav.handleOpenLocation,handleNavigationJump:nav.handleNavigationJump,handleFindReferences:(...args)=>{nav.handleFindReferences(...args)},handleEditorMarkersChange,executeHistoryNavigation:nav.executeHistoryNavigation,...astInlineFix,t},metaFooter:{filePath,fileMeta:viewer.fileMeta,fileSize,language,isLanguageOverridden:!!explicitLanguageOverride,isMediaPreviewActive:viewer.isMediaPreviewActive,isDirty,mtimeMs,cursor,lineCount,fileDiagnosticsCount:fileDiagnostics.length,totalErrors:diagSummary.totalErrors,totalWarnings:diagSummary.totalWarnings,referencesCount:referencesState?referencesState.locations.length:null,shortcutPrefs:ext.shortcutPrefs,editorExtSnapshot:ext.editorExtSnapshot,lspProgress,fileAssociations:ext.fileAssociations,dynamicRules:ext.dynamicRules}})}var GIT_RELEASE_PILOT_OPEN_DIFF_COMMAND="community.git-release-pilot:open-diff";async function executeOpenDiffDelegation(executeCommand,notify,filePath){let normalizedPath=typeof filePath=="string"?filePath.trim():"",args=normalizedPath?{path:normalizedPath}:{};if(!executeCommand)return notify({message:"Git Diff requires the Git Release Pilot plugin to be enabled.",tone:"info",durationMs:3200}),{ok:!1,reason:"unavailable"};try{let result=await executeCommand(GIT_RELEASE_PILOT_OPEN_DIFF_COMMAND,args);return result.ok?{ok:!0}:result.reason==="unavailable"?(notify({message:"Git Diff requires the Git Release Pilot plugin to be enabled.",tone:"info",durationMs:3200}),{ok:!1,reason:"unavailable"}):(notify({message:result.message||"Unable to open Git Diff.",tone:"error",durationMs:3200}),{ok:!1,reason:"error"})}catch(err){return notify({message:err instanceof Error?err.message:"Unable to open Git Diff.",tone:"error",durationMs:3200}),{ok:!1,reason:"error"}}}import{useCallback as useCallback18,useEffect as useEffect25,useMemo as useMemo14,useState as useState23}from"react";import{useCallback as useCallback14,useEffect as useEffect20,useMemo as useMemo12,useState as useState18}from"react";function parseList(raw){return raw.split(/[\s,]+/u).map(s=>s.trim()).filter(Boolean)}function parseArgs(raw){let result=[],current="",quote=null;for(let i=0;i<raw.length;i++){let ch=raw[i];if(quote){ch===quote?quote=null:current+=ch;continue}ch==='"'||ch==="'"?quote=ch:/\s/u.test(ch)?current.length>0&&(result.push(current),current=""):current+=ch}return current.length>0&&result.push(current),result}function normalizeExtensions(raw){return parseList(raw).map(ext=>ext.startsWith(".")?ext:`.${ext}`)}function buildInitialDraft(initial){return{id:initial?.id??"custom.",name:initial?.name??"",description:initial?.description??"",languageId:initial?.languageId??"",extensions:(initial?.extensions??[]).join(", "),filenames:(initial?.filenames??[]).join(", "),command:initial?.command??"",args:(initial?.args??[]).join(" "),rootMarkers:(initial?.rootMarkers??[".git"]).join(", "),requireRootMarker:initial?.requireRootMarker??!1,enabled:initial?.enabled??!0}}function extractPresetExtras(config,clone=!1){return config?{...config.languageIdByExtension?{languageIdByExtension:clone?{...config.languageIdByExtension}:config.languageIdByExtension}:{},...config.env?{env:clone?{...config.env}:config.env}:{},...config.initializationOptions?{initializationOptions:clone?{...config.initializationOptions}:config.initializationOptions}:{},...config.settings?{settings:clone?{...config.settings}:config.settings}:{},...config.initializeTimeoutMs?{initializeTimeoutMs:config.initializeTimeoutMs}:{}}:{}}function buildConfigFromDraft(draft,presetExtras,t){let id=draft.id.trim(),name=draft.name.trim(),languageId=draft.languageId.trim().toLowerCase(),command=draft.command.trim(),extensions=normalizeExtensions(draft.extensions),filenames=parseList(draft.filenames),args=parseArgs(draft.args),rootMarkers=parseList(draft.rootMarkers);return/^custom\.[a-z0-9][a-z0-9._-]{0,63}$/u.test(id)?!name||!languageId||!command?{error:t("customLsp.errRequiredFields")}:extensions.length===0&&filenames.length===0?{error:t("customLsp.errExtensionsRequired")}:{id,name,...draft.description.trim()?{description:draft.description.trim()}:{},enabled:draft.enabled,languageId,extensions,filenames,command,args,rootMarkers:rootMarkers.length>0?rootMarkers:[".git"],requireRootMarker:draft.requireRootMarker,...presetExtras}:{error:t("customLsp.errInvalidId")}}function buildFallbackJsonTemplate(draft){return JSON.stringify({id:draft.id.trim()||"custom.example",name:draft.name.trim()||"Example LSP",enabled:!0,languageId:draft.languageId.trim()||"example",extensions:normalizeExtensions(draft.extensions),filenames:parseList(draft.filenames),command:draft.command.trim()||"example-lsp",args:parseArgs(draft.args),rootMarkers:parseList(draft.rootMarkers),requireRootMarker:draft.requireRootMarker},null,2)}import{jsx as jsx22,jsxs as jsxs18}from"react/jsx-runtime";function CustomLspFormFields({draft,isEditing,setDraft,t}){return jsxs18("div",{className:"ce-modal-grid",children:[jsxs18("label",{className:"ce-modal-field",children:[jsx22("span",{className:"ce-modal-label",children:t("customLsp.fieldId")}),jsx22("input",{type:"text",className:"ce-input",value:draft.id,disabled:isEditing,spellCheck:!1,placeholder:"custom.terraform",onChange:ev=>setDraft(prev=>({...prev,id:ev.target.value}))})]}),jsxs18("label",{className:"ce-modal-field",children:[jsx22("span",{className:"ce-modal-label",children:t("customLsp.fieldName")}),jsx22("input",{type:"text",className:"ce-input",value:draft.name,placeholder:"Terraform Language Server",onChange:ev=>setDraft(prev=>({...prev,name:ev.target.value}))})]}),jsxs18("label",{className:"ce-modal-field",children:[jsx22("span",{className:"ce-modal-label",children:t("customLsp.fieldCommand")}),jsx22("input",{type:"text",className:"ce-input",value:draft.command,spellCheck:!1,placeholder:"terraform-ls",onChange:ev=>setDraft(prev=>({...prev,command:ev.target.value}))})]}),jsxs18("label",{className:"ce-modal-field",children:[jsx22("span",{className:"ce-modal-label",children:t("customLsp.fieldArgs")}),jsx22("input",{type:"text",className:"ce-input",value:draft.args,spellCheck:!1,placeholder:"serve",onChange:ev=>setDraft(prev=>({...prev,args:ev.target.value}))})]}),jsxs18("label",{className:"ce-modal-field",children:[jsx22("span",{className:"ce-modal-label",children:t("customLsp.fieldLanguageId")}),jsx22("input",{type:"text",className:"ce-input",value:draft.languageId,spellCheck:!1,placeholder:"terraform",onChange:ev=>setDraft(prev=>({...prev,languageId:ev.target.value}))})]}),jsxs18("label",{className:"ce-modal-field",children:[jsx22("span",{className:"ce-modal-label",children:t("customLsp.fieldExtensions")}),jsx22("input",{type:"text",className:"ce-input",value:draft.extensions,spellCheck:!1,placeholder:".tf, .tfvars",onChange:ev=>setDraft(prev=>({...prev,extensions:ev.target.value}))})]}),jsxs18("label",{className:"ce-modal-field",children:[jsx22("span",{className:"ce-modal-label",children:t("customLsp.fieldFilenames")}),jsx22("input",{type:"text",className:"ce-input",value:draft.filenames,spellCheck:!1,placeholder:"Justfile",onChange:ev=>setDraft(prev=>({...prev,filenames:ev.target.value}))})]}),jsxs18("label",{className:"ce-modal-field",children:[jsx22("span",{className:"ce-modal-label",children:t("customLsp.fieldRootMarkers")}),jsx22("input",{type:"text",className:"ce-input",value:draft.rootMarkers,spellCheck:!1,placeholder:".terraform, .git",onChange:ev=>setDraft(prev=>({...prev,rootMarkers:ev.target.value}))})]}),jsxs18("div",{className:"ce-modal-switch-row ce-modal-span-full",children:[jsx22("span",{className:"ce-modal-label",children:t("customLsp.fieldRequireRootMarker")}),jsx22("button",{type:"button",role:"switch","aria-checked":draft.requireRootMarker,className:"ce-ext-switch","data-checked":draft.requireRootMarker,onClick:()=>setDraft(prev=>({...prev,requireRootMarker:!prev.requireRootMarker})),children:jsx22("span",{className:"ce-ext-switch-thumb"})})]})]})}import{useEffect as useEffect19,useMemo as useMemo11,useRef as useRef18,useState as useState17}from"react";import{jsx as jsx23,jsxs as jsxs19}from"react/jsx-runtime";function PresetCombobox({open,onOpenChange,onApplyPreset,t}){let[presetQuery,setPresetQuery]=useState17(""),[presetHighlight,setPresetHighlight]=useState17(0),presetWrapRef=useRef18(null);useEffect19(()=>{if(!open)return;let onMouseDown=ev=>{let target=ev.target;target&&presetWrapRef.current&&!presetWrapRef.current.contains(target)&&onOpenChange(!1)};return document.addEventListener("mousedown",onMouseDown),()=>document.removeEventListener("mousedown",onMouseDown)},[onOpenChange,open]);let filteredPresets=useMemo11(()=>{let q=presetQuery.trim().toLowerCase();return q?CUSTOM_LSP_PRESETS.filter(p=>p.label.toLowerCase().includes(q)||p.config.name.toLowerCase().includes(q)||p.config.languageId.toLowerCase().includes(q)||p.config.command.toLowerCase().includes(q)||p.config.extensions.some(ext=>ext.toLowerCase().includes(q))):CUSTOM_LSP_PRESETS},[presetQuery]),handleSelect=preset=>{onApplyPreset(preset),onOpenChange(!1),setPresetQuery("")},handlePresetKeyDown=ev=>{if(!open&&(ev.key==="ArrowDown"||ev.key==="Enter")){ev.preventDefault(),onOpenChange(!0);return}if(open){if(ev.key==="ArrowDown")ev.preventDefault(),setPresetHighlight(prev=>filteredPresets.length===0?0:(prev+1)%filteredPresets.length);else if(ev.key==="ArrowUp")ev.preventDefault(),setPresetHighlight(prev=>filteredPresets.length===0?0:(prev-1+filteredPresets.length)%filteredPresets.length);else if(ev.key==="Enter"){ev.preventDefault();let target=filteredPresets[presetHighlight];target&&handleSelect(target)}}};return jsxs19("div",{className:"ce-preset-combobox",ref:presetWrapRef,children:[jsx23("input",{type:"text",role:"combobox","aria-expanded":open,"aria-controls":"ce-custom-lsp-presets-listbox","aria-label":t("customLsp.presetPlaceholder"),className:"ce-input ce-preset-input",placeholder:t("customLsp.presetPlaceholder"),value:presetQuery,spellCheck:!1,onFocus:()=>onOpenChange(!0),onChange:ev=>{setPresetQuery(ev.target.value),setPresetHighlight(0),onOpenChange(!0)},onKeyDown:handlePresetKeyDown}),open&&jsx23("div",{id:"ce-custom-lsp-presets-listbox",role:"listbox",className:"ce-preset-listbox",children:filteredPresets.length===0?jsx23("div",{className:"ce-preset-empty",children:t("customLsp.presetNoMatch")}):filteredPresets.map((preset,idx)=>jsxs19("button",{type:"button",role:"option","aria-selected":idx===presetHighlight,className:"ce-preset-option","data-active":idx===presetHighlight,onMouseEnter:()=>setPresetHighlight(idx),onClick:()=>handleSelect(preset),children:[jsx23("span",{className:"ce-preset-option-name",children:preset.label}),jsxs19("span",{className:"ce-preset-option-meta",children:[preset.config.command," \xB7 ",preset.config.extensions.join(" ")]})]},preset.presetId))})]})}import{jsx as jsx24,jsxs as jsxs20}from"react/jsx-runtime";function TestResultPanel({testResult,t}){return jsxs20("div",{className:"ce-modal-test-result","data-ok":testResult.ok,role:"status",children:[jsxs20("div",{className:"ce-modal-test-head",children:[jsx24("strong",{children:testResult.ok?t("customLsp.testSuccess"):t("customLsp.testFailed")}),jsxs20("span",{className:"ce-tabular-nums",children:[testResult.durationMs," ms"]})]}),testResult.ok&&testResult.capabilities&&jsxs20("div",{className:"ce-modal-test-caps",children:[testResult.serverInfo?.name?jsx24("span",{className:"ce-ext-badge",children:testResult.serverInfo.name}):null,testResult.capabilities.hover&&jsx24("span",{className:"ce-ext-badge",children:"Hover"}),testResult.capabilities.completion&&jsx24("span",{className:"ce-ext-badge",children:"Completion"}),testResult.capabilities.definition&&jsx24("span",{className:"ce-ext-badge",children:"Definition"}),testResult.capabilities.formatting&&jsx24("span",{className:"ce-ext-badge",children:"Formatting"})]}),!testResult.ok&&(testResult.error||testResult.stderr)&&jsxs20("pre",{className:"ce-modal-test-stderr",children:[testResult.error??"",testResult.stderr?`
${testResult.stderr}`:""]})]})}import{jsx as jsx25,jsxs as jsxs21}from"react/jsx-runtime";function CustomLspModal({initialServer,existingBuiltinLanguages,onSave,onTest,onClose}){let{t}=usePluginI18n(),isEditing=!!initialServer,[mode,setMode]=useState18("form"),[draft,setDraft]=useState18(()=>buildInitialDraft(initialServer)),[jsonText,setJsonText]=useState18(()=>initialServer?JSON.stringify(initialServer,null,2):""),[presetOpen,setPresetOpen]=useState18(!1),[saving,setSaving]=useState18(!1),[testing,setTesting]=useState18(!1),[formError,setFormError]=useState18(""),[testResult,setTestResult]=useState18(null),[presetExtras,setPresetExtras]=useState18(()=>extractPresetExtras(initialServer));useEffect20(()=>{let onKey=ev=>{ev.key==="Escape"&&(presetOpen?setPresetOpen(!1):onClose())};return window.addEventListener("keydown",onKey),()=>window.removeEventListener("keydown",onKey)},[onClose,presetOpen]);let buildConfigFromForm=useCallback14(()=>buildConfigFromDraft(draft,presetExtras,t),[draft,presetExtras,t]),buildActiveConfig=useCallback14(()=>{if(mode==="form")return buildConfigFromForm();try{let parsed=JSON.parse(jsonText);return!parsed||typeof parsed!="object"?{error:t("customLsp.errInvalidJson")}:parsed}catch{return{error:t("customLsp.errInvalidJson")}}},[buildConfigFromForm,jsonText,mode,t]),applyPreset=preset=>{let nextConfig={...preset.config,description:preset.config.description||preset.installHint};setPresetExtras(extractPresetExtras(nextConfig,!0)),setDraft(buildInitialDraft(nextConfig)),setJsonText(JSON.stringify(nextConfig,null,2)),setFormError(""),setTestResult(null)},handleModeSwitch=nextMode=>{if(nextMode!==mode){if(nextMode==="json"){let built=buildConfigFromForm();"error"in built?jsonText.trim()||setJsonText(buildFallbackJsonTemplate(draft)):setJsonText(JSON.stringify(built,null,2))}else try{let parsed=JSON.parse(jsonText);parsed&&typeof parsed=="object"&&(setDraft(buildInitialDraft(parsed)),setPresetExtras(extractPresetExtras(parsed,!0)))}catch{}setMode(nextMode),setFormError("")}},handleTest=async()=>{if(!onTest||testing)return;let built=buildActiveConfig();if("error"in built){setFormError(built.error);return}setFormError(""),setTesting(!0),setTestResult(null);try{let res=await onTest(built);setTestResult(res)}finally{setTesting(!1)}},handleSubmit=async()=>{if(saving)return;let built=buildActiveConfig();if("error"in built){setFormError(built.error);return}setFormError(""),setSaving(!0);try{let err=await onSave(built);err?setFormError(err):onClose()}finally{setSaving(!1)}},overlapsBuiltin=useMemo12(()=>{let lang=draft.languageId.trim().toLowerCase();return!!(lang&&existingBuiltinLanguages.has(lang))},[draft.languageId,existingBuiltinLanguages]);return jsx25("div",{className:"ce-modal-backdrop","data-plugin-id":PLUGIN_ID,role:"presentation",onMouseDown:ev=>{ev.target===ev.currentTarget&&onClose()},children:jsxs21("div",{className:"ce-modal-dialog",role:"dialog","aria-modal":"true","aria-label":t(isEditing?"customLsp.editTitle":"customLsp.addTitle"),children:[jsxs21("div",{className:"ce-modal-header",children:[jsx25("h3",{className:"ce-modal-title",children:t(isEditing?"customLsp.editTitle":"customLsp.addTitle")}),jsx25("button",{type:"button",className:"ce-icon-btn","aria-label":t("extensions.cancel"),onClick:onClose,children:"\xD7"})]}),jsxs21("div",{className:"ce-modal-toolbar",children:[jsxs21("div",{className:"ce-ext-scope-bar",role:"tablist","aria-label":t("customLsp.modeLabel"),children:[jsx25("button",{type:"button",role:"tab","aria-selected":mode==="form",tabIndex:mode==="form"?0:-1,className:"ce-ext-scope-btn","data-active":mode==="form",onClick:()=>handleModeSwitch("form"),children:t("customLsp.modeForm")}),jsx25("button",{type:"button",role:"tab","aria-selected":mode==="json",tabIndex:mode==="json"?0:-1,className:"ce-ext-scope-btn","data-active":mode==="json",onClick:()=>handleModeSwitch("json"),children:t("customLsp.modeJson")})]}),!isEditing&&jsx25(PresetCombobox,{open:presetOpen,onOpenChange:setPresetOpen,onApplyPreset:applyPreset,t})]}),jsxs21("div",{className:"ce-modal-body",children:[mode==="form"?jsx25(CustomLspFormFields,{draft,isEditing,setDraft,t}):jsx25(HostTextarea,{className:"ce-input ce-modal-json-area",rows:12,spellCheck:!1,"aria-label":t("customLsp.modeJson"),value:jsonText,onChange:ev=>setJsonText(ev.target.value)}),overlapsBuiltin&&jsx25("div",{className:"ce-modal-notice",role:"note",children:t("customLsp.builtinCoexistHint")}),formError&&jsx25("div",{className:"ce-ext-error-note",role:"alert",children:formError}),testResult&&jsx25(TestResultPanel,{testResult,t})]}),jsxs21("div",{className:"ce-modal-footer",children:[onTest&&jsx25("button",{type:"button",className:"ce-btn ce-btn-outline",disabled:testing||saving,onClick:()=>{handleTest()},children:t(testing?"customLsp.testing":"customLsp.testBtn")}),jsxs21("div",{className:"ce-modal-footer-right",children:[jsx25("button",{type:"button",className:"ce-btn ce-btn-outline",onClick:onClose,children:t("extensions.cancel")}),jsx25("button",{type:"button",className:"ce-btn ce-btn-primary",disabled:saving,onClick:()=>{handleSubmit()},children:t(saving?"customLsp.saving":"extensions.save")})]})]})]})})}import{useCallback as useCallback15,useEffect as useEffect21,useState as useState19}from"react";import{jsx as jsx26,jsxs as jsxs22}from"react/jsx-runtime";function LspLogsModal({serverId,serverName,fetchLogs,onClose}){let{t}=usePluginI18n(),[logs,setLogs]=useState19([]),[loading,setLoading]=useState19(!0),[copied,setCopied]=useState19(!1),load=useCallback15(async()=>{setLoading(!0);try{let next=await fetchLogs();setLogs(next)}finally{setLoading(!1)}},[fetchLogs]);useEffect21(()=>{load()},[load]),useEffect21(()=>{let onKey=ev=>{ev.key==="Escape"&&onClose()};return window.addEventListener("keydown",onKey),()=>window.removeEventListener("keydown",onKey)},[onClose]);let handleCopy=()=>{let text=logs.map(entry=>`[${entry.timestamp}] [${entry.source}] ${entry.message}`).join(`
`);copyText(text).then(()=>{setCopied(!0),setTimeout(()=>setCopied(!1),1500)})};return jsx26("div",{className:"ce-modal-backdrop","data-plugin-id":PLUGIN_ID,role:"presentation",onMouseDown:ev=>{ev.target===ev.currentTarget&&onClose()},children:jsxs22("div",{className:"ce-modal-dialog ce-modal-dialog--logs",role:"dialog","aria-modal":"true","aria-label":t("customLsp.logsTitle",{name:serverName}),children:[jsxs22("div",{className:"ce-modal-header",children:[jsxs22("div",{className:"ce-modal-title-group",children:[jsx26("h3",{className:"ce-modal-title",children:t("customLsp.logsTitle",{name:serverName})}),jsx26("span",{className:"ce-ext-lang-tag",children:serverId})]}),jsx26("button",{type:"button",className:"ce-icon-btn","aria-label":t("extensions.cancel"),onClick:onClose,children:"\xD7"})]}),jsx26("div",{className:"ce-modal-body",children:loading&&logs.length===0?jsx26("div",{className:"ce-ext-empty",children:t("customLsp.logsLoading")}):logs.length===0?jsx26("div",{className:"ce-ext-empty",children:t("customLsp.logsEmpty")}):jsx26("div",{className:"ce-lsp-logs-list",role:"log","aria-live":"polite",children:logs.map((entry,idx)=>jsxs22("div",{className:"ce-lsp-log-row","data-source":entry.source,"data-level":entry.level??"log",children:[jsx26("span",{className:"ce-lsp-log-time ce-tabular-nums",children:entry.timestamp.slice(11,19)}),jsx26("span",{className:"ce-lsp-log-source",children:entry.source}),jsx26("span",{className:"ce-lsp-log-msg",children:entry.message})]},`${entry.timestamp}-${idx}`))})}),jsxs22("div",{className:"ce-modal-footer",children:[jsx26("button",{type:"button",className:"ce-btn ce-btn-outline",disabled:loading,onClick:()=>{load()},children:t("extensions.refresh")}),jsxs22("div",{className:"ce-modal-footer-right",children:[jsx26("button",{type:"button",className:"ce-btn ce-btn-outline",disabled:logs.length===0,onClick:handleCopy,children:t(copied?"extensions.copied":"extensions.copy")}),jsx26("button",{type:"button",className:"ce-btn ce-btn-primary",onClick:onClose,children:t("editor.dismiss")})]})]})]})})}var FILTER_TABS=[{id:"all",labelKey:"extensions.filterAll"},{id:"recommended",labelKey:"extensions.filterRecommended"},{id:"lsp",labelKey:"extensions.filterLsp"},{id:"snippets",labelKey:"extensions.filterSnippets"},{id:"editor",labelKey:"extensions.filterEditor"},{id:"vim",labelKey:"extensions.filterVim"}];function isPluginMessageKey(key,dict){return Object.prototype.hasOwnProperty.call(dict,key)}function getStatusTone(item,isLocallyInstalling=!1){if(item.installState==="installing"||isLocallyInstalling)return"installing";if(!item.effectiveEnabled)return"muted";if(item.manifest.kind==="formatter")return item.installState==="not-installed"?"warn":item.installState==="failed"?"err":"ok";if(item.manifest.kind!=="lsp-server")return"ok";if(item.installState==="failed")return"err";if(item.installState==="not-installed")return"muted";switch(item.runtimeState){case"ready":case"idle":return"ok";case"starting":return"warn";case"unavailable":case"broken":return"err";default:return"muted"}}function getRuntimeLabelKey(item,isLocallyInstalling=!1){if(item.installState==="installing"||isLocallyInstalling)return"extensions.installing";if(!item.effectiveEnabled)return"extensions.statusDisabled";if(item.manifest.kind==="formatter")return item.installState==="not-installed"?"extensions.statusMissingBinary":item.installState==="failed"?"extensions.statusError":"extensions.statusActive";if(item.manifest.kind!=="lsp-server")return"extensions.statusActive";if(item.installState==="failed")return"extensions.statusError";if(item.installState==="not-installed")return"extensions.statusNotInstalled";switch(item.runtimeState){case"ready":return"extensions.statusRunning";case"starting":return"extensions.statusStarting";case"idle":return"extensions.statusIdle";case"unavailable":return"extensions.statusMissingBinary";case"broken":return"extensions.statusError";default:return"extensions.statusDisabled"}}function getKindBadgeKey(kind){switch(kind){case"lsp-server":return"extensions.kindLsp";case"snippet-pack":return"extensions.kindSnippets";case"formatter":return"extensions.kindFormatter";case"schema-catalog":return"extensions.kindSchema";case"vim-extension":return"extensions.kindVim";default:return"extensions.kindFeature"}}function filterExtensionItems(items,query,tab,resolveText){let normalizedQuery=query.trim().toLowerCase();return items.filter(item=>{if(tab==="recommended"&&!item.recommended||tab==="lsp"&&item.manifest.kind!=="lsp-server"||tab==="snippets"&&item.manifest.kind!=="snippet-pack"||tab==="vim"&&item.manifest.kind!=="vim-extension"||tab==="editor"&&(item.manifest.kind==="lsp-server"||item.manifest.kind==="vim-extension"||item.manifest.kind==="snippet-pack"))return!1;if(!normalizedQuery)return!0;let name=resolveText(item.manifest.nameKey).toLowerCase(),desc=resolveText(item.manifest.descriptionKey).toLowerCase(),id=item.manifest.id.toLowerCase(),langs=item.manifest.languages.join(" ").toLowerCase();return name.includes(normalizedQuery)||desc.includes(normalizedQuery)||id.includes(normalizedQuery)||langs.includes(normalizedQuery)})}function resolveSettingValue(item,field){let raw=item.effectiveSettings[field.key];return raw!==void 0?raw:field.defaultValue}function buildCustomServerConfig(item){let spec=item.manifest.launchSpec;return{id:item.manifest.id,name:item.manifest.nameKey,description:item.manifest.descriptionKey,enabled:item.globalEnabled,languageId:item.manifest.languages[0]??"plaintext",extensions:[...spec?.extensions??[]],filenames:[...spec?.filenames??[]],command:spec?.binary??"",args:[...spec?.args??[]],rootMarkers:[...spec?.rootMarkers??[".git"]],requireRootMarker:spec?.requireRootMarker??!1,...spec?.languageIdByExtension?{languageIdByExtension:{...spec.languageIdByExtension}}:{},...spec?.env?{env:{...spec.env}}:{},...spec?.initializeTimeoutMs?{initializeTimeoutMs:spec.initializeTimeoutMs}:{},...spec?.initializationOptions?{initializationOptions:{...spec.initializationOptions}}:{},...spec?.defaultSettings?{settings:{...spec.defaultSettings}}:{}}}import{jsx as jsx27,jsxs as jsxs23}from"react/jsx-runtime";function ExtensionSettingsPanel({item,schema,busy,draftInputs,resolveManifestText,onDraftChange,onUpdateSetting,t}){let id=item.manifest.id;return jsx27("div",{className:"ce-ext-settings",children:schema.map(field=>{let fieldLabel=resolveManifestText(field.labelKey),fieldDesc=field.descriptionKey?resolveManifestText(field.descriptionKey):"",currentValue=resolveSettingValue(item,field),draftKey=`${id}:${field.key}`;if(field.type==="boolean"){let checked=!!currentValue;return jsxs23("div",{className:"ce-ext-setting-field",children:[jsxs23("div",{className:"ce-ext-setting-row",children:[jsx27("span",{className:"ce-ext-setting-label",children:fieldLabel}),jsx27("button",{type:"button",role:"switch","aria-checked":checked,"aria-label":fieldLabel,disabled:busy,className:"ce-ext-switch","data-checked":checked,onClick:()=>onUpdateSetting(id,field.key,!checked),children:jsx27("span",{className:"ce-ext-switch-thumb"})})]}),fieldDesc&&jsx27("div",{className:"ce-ext-setting-desc",children:fieldDesc})]},field.key)}if(field.type==="enum"&&field.enumValues&&field.enumValues.length>0){let activeEnum=String(currentValue??"");return jsxs23("div",{className:"ce-ext-setting-field",children:[jsx27("span",{className:"ce-ext-setting-label",children:fieldLabel}),fieldDesc&&jsx27("div",{className:"ce-ext-setting-desc",children:fieldDesc}),jsx27("div",{className:"ce-ext-enum-group",role:"radiogroup","aria-label":fieldLabel,children:field.enumValues.map(option=>{let active=activeEnum===option;return jsx27("button",{type:"button",role:"radio","aria-checked":active,disabled:busy,className:"ce-ext-enum-btn","data-active":active,onClick:()=>onUpdateSetting(id,field.key,option),children:option},option)})})]},field.key)}let currentText=String(currentValue??""),draftText=draftInputs[draftKey]!==void 0?draftInputs[draftKey]:currentText;return jsxs23("div",{className:"ce-ext-setting-field",children:[jsx27("span",{className:"ce-ext-setting-label",children:fieldLabel}),fieldDesc&&jsx27("div",{className:"ce-ext-setting-desc",children:fieldDesc}),jsxs23("div",{className:"ce-ext-setting-input-row",children:[jsx27("input",{type:field.type==="number"?"number":"text",className:"ce-input ce-ext-setting-input","aria-label":fieldLabel,value:draftText,min:field.min,max:field.max,onChange:ev=>onDraftChange(draftKey,ev.target.value)}),jsx27("button",{type:"button",className:"ce-btn ce-btn-outline ce-ext-restart-btn",disabled:busy||draftText===currentText,onClick:()=>{let nextVal=field.type==="number"?Number(draftText):draftText.trim();onUpdateSetting(id,field.key,nextVal)},children:t("extensions.save")})]})]},field.key)})})}import{Fragment as Fragment8,jsx as jsx28,jsxs as jsxs24}from"react/jsx-runtime";function ExtensionCard({item,projectId,scope,busy,isInstalling,elapsedSec,confirmUninstall,confirmDeleteCustom,settingsExpanded,copiedHint,canEditCustom,canDeleteCustom,canViewLogs,draftInputs,redetectLabel,redetectTitle,resolveManifestText,onSetEnabled,onInstall,onRequestUninstall,onConfirmUninstall,onToggleSettings,onEditCustom,onRequestDeleteCustom,onConfirmDeleteCustom,onOpenLogs,onOpenSnippetStudio,onRestart,onRedetect,onCopyInstallHint,onDraftChange,onUpdateSetting,t}){let id=item.manifest.id,name=resolveManifestText(item.manifest.nameKey),description=resolveManifestText(item.manifest.descriptionKey),tone=getStatusTone(item,isInstalling),statusLabel=t(getRuntimeLabelKey(item,isInstalling)),isLsp=item.manifest.kind==="lsp-server",schema=item.manifest.settingsSchema??[],hasSettings=schema.length>0,installCmd=!item.manifest.installable&&item.effectiveEnabled&&(item.installState==="not-installed"||isLsp&&item.runtimeState==="unavailable")?resolvePlatformInstallHint(item.manifest.installHints):null;return jsxs24("div",{className:"ce-ext-card","data-enabled":item.effectiveEnabled,"data-installing":isInstalling||void 0,children:[jsxs24("div",{className:"ce-ext-card-top",children:[jsxs24("div",{className:"ce-ext-card-heading",children:[jsx28(HostTooltip,{content:name,children:jsx28("span",{className:"ce-ext-card-name",children:name})}),jsxs24("div",{className:"ce-ext-badges",children:[jsx28("span",{className:"ce-ext-badge",children:t(getKindBadgeKey(item.manifest.kind))}),item.manifest.custom&&jsx28("span",{className:"ce-ext-badge ce-ext-badge--custom",children:t("extensions.customBadge")}),item.recommended&&jsx28("span",{className:"ce-ext-badge ce-ext-badge--rec",children:t("extensions.recommendedBadge")}),scope==="global"&&item.projectOverride!==null&&jsx28("span",{className:"ce-ext-badge ce-ext-badge--override",children:t("extensions.projectOverrideBadge")})]})]}),scope==="global"&&jsx28("button",{type:"button",role:"switch","aria-checked":item.globalEnabled,"aria-label":name,disabled:busy,className:"ce-ext-switch","data-checked":item.globalEnabled,onClick:()=>onSetEnabled(id,"global",!item.globalEnabled),children:jsx28("span",{className:"ce-ext-switch-thumb"})})]}),jsx28("div",{className:"ce-ext-card-desc",children:description}),jsxs24("div",{className:"ce-ext-card-footer",children:[jsxs24("div",{className:"ce-ext-footer-meta",children:[jsxs24("div",{className:"ce-ext-status","data-tone":tone,children:[jsx28("span",{className:"ce-ext-status-dot"}),jsx28("span",{className:"ce-ext-status-text",children:statusLabel}),item.resolvedVersion&&jsxs24("span",{className:"ce-ext-version",children:["v",item.resolvedVersion]})]}),item.resolvedSource&&item.resolvedSource!=="builtin"&&jsx28("span",{className:"ce-ext-lang-tag",children:item.resolvedSource==="workspace"?t("extensions.sourceWorkspace"):item.resolvedSource==="managed"?t("extensions.sourceManaged"):t("extensions.sourceSystemPath")})]}),jsxs24("div",{className:"ce-ext-footer-actions",children:[item.manifest.installable&&(item.installState==="not-installed"||item.installState==="failed"||isInstalling)&&jsxs24("button",{type:"button",className:"ce-btn ce-btn-outline ce-ext-restart-btn","data-installing":isInstalling||void 0,disabled:busy||isInstalling,onClick:()=>onInstall(id),children:[isInstalling&&jsx28("span",{className:"ce-ext-spinner","aria-hidden":"true"}),jsx28("span",{children:t(isInstalling?"extensions.installing":"extensions.install")})]}),item.manifest.installable&&item.installState==="installed"&&item.resolvedSource==="managed"&&(confirmUninstall?jsxs24(Fragment8,{children:[jsx28("button",{type:"button",className:"ce-btn ce-btn-outline ce-ext-restart-btn",disabled:busy,onClick:()=>onConfirmUninstall(id),children:t("extensions.confirmUninstall")}),jsx28("button",{type:"button",className:"ce-btn ce-btn-outline ce-ext-restart-btn",disabled:busy,onClick:()=>onRequestUninstall(null),children:t("extensions.cancel")})]}):jsx28("button",{type:"button",className:"ce-btn ce-btn-outline ce-ext-restart-btn",disabled:busy,onClick:()=>onRequestUninstall(id),children:t("extensions.uninstall")})),item.manifest.kind==="snippet-pack"&&onOpenSnippetStudio&&jsx28("button",{type:"button",className:"ce-btn ce-btn-outline ce-ext-restart-btn",onClick:()=>onOpenSnippetStudio(id),children:t("extensions.manageSnippets")}),hasSettings&&jsx28("button",{type:"button",className:"ce-btn ce-btn-outline ce-ext-restart-btn","aria-expanded":settingsExpanded,onClick:()=>onToggleSettings(id),children:t("extensions.settings")}),item.manifest.custom&&canEditCustom&&jsx28("button",{type:"button",className:"ce-btn ce-btn-outline ce-ext-restart-btn",disabled:busy,onClick:()=>onEditCustom(buildCustomServerConfig(item)),children:t("extensions.edit")}),item.manifest.custom&&canDeleteCustom&&(confirmDeleteCustom?jsxs24(Fragment8,{children:[jsx28("button",{type:"button",className:"ce-btn ce-btn-danger ce-ext-restart-btn",disabled:busy,onClick:()=>onConfirmDeleteCustom(id),children:t("extensions.confirmDelete")}),jsx28("button",{type:"button",className:"ce-btn ce-btn-outline ce-ext-restart-btn",disabled:busy,onClick:()=>onRequestDeleteCustom(null),children:t("extensions.cancel")})]}):jsx28("button",{type:"button",className:"ce-btn ce-btn-outline ce-ext-restart-btn",disabled:busy,onClick:()=>onRequestDeleteCustom(id),children:t("extensions.delete")})),isLsp&&projectId&&item.effectiveEnabled&&canViewLogs&&jsx28("button",{type:"button",className:"ce-btn ce-btn-outline ce-ext-restart-btn",disabled:busy||isInstalling,onClick:()=>onOpenLogs({id:item.manifest.lspServerId??id,name}),children:t("extensions.logs")}),isLsp&&projectId&&item.effectiveEnabled&&jsx28("button",{type:"button",className:"ce-btn ce-btn-outline ce-ext-restart-btn",disabled:busy||isInstalling,onClick:()=>onRestart(id),children:t("extensions.restart")})]})]}),isInstalling&&jsxs24("div",{className:"ce-ext-progress",role:"progressbar","aria-busy":"true","aria-label":t("extensions.installingProgress"),children:[jsxs24("div",{className:"ce-ext-progress-meta",children:[jsx28("span",{children:t("extensions.installingProgress")}),jsxs24("span",{className:"ce-ext-progress-elapsed",children:[elapsedSec,"s"]})]}),jsx28("div",{className:"ce-ext-progress-track",children:jsx28("div",{className:"ce-ext-progress-bar"})})]}),installCmd&&jsxs24("div",{className:"ce-ext-install-hint",children:[jsx28(HostTooltip,{content:installCmd,children:jsx28("code",{className:"ce-ext-install-cmd",children:installCmd})}),jsx28(HostTooltip,{content:t("extensions.copyInstallCmd"),children:jsx28("button",{type:"button",className:"ce-btn ce-btn-outline ce-ext-copy-btn","data-copied":copiedHint||void 0,onClick:()=>onCopyInstallHint(id,installCmd),children:t(copiedHint?"extensions.copied":"extensions.copy")})}),jsx28(HostTooltip,{content:redetectTitle,children:jsx28("button",{type:"button",className:"ce-btn ce-btn-outline ce-ext-copy-btn",disabled:busy,onClick:()=>onRedetect(id,isLsp),children:redetectLabel})})]}),scope==="project"&&projectId&&jsx28("div",{className:"ce-ext-override-bar",role:"radiogroup","aria-label":t("extensions.overrideAria",{name}),children:[{value:null,labelKey:"extensions.overrideInherit"},{value:!0,labelKey:"extensions.overrideOn"},{value:!1,labelKey:"extensions.overrideOff"}].map(opt=>{let active=item.projectOverride===opt.value;return jsx28("button",{type:"button",role:"radio","aria-checked":active,disabled:busy,className:"ce-ext-override-btn","data-active":active,onClick:()=>onSetEnabled(id,"project",opt.value),children:t(opt.labelKey)},String(opt.value))})}),hasSettings&&settingsExpanded&&jsx28(ExtensionSettingsPanel,{item,schema,busy,draftInputs,resolveManifestText,onDraftChange,onUpdateSetting,t}),item.lastError&&jsx28(HostTooltip,{content:item.lastError,children:jsx28("div",{className:"ce-ext-error-note",children:item.lastError})})]})}import{useEffect as useEffect22,useRef as useRef19,useState as useState20}from"react";import{Fragment as Fragment9,jsx as jsx29,jsxs as jsxs25}from"react/jsx-runtime";function ExtensionsControls({enabledCount,totalCount,projectId,scope,query,filterTab,canOpenSnippetStudio,canAddCustomLsp,onOpenSnippetStudio,onAddCustomLsp,onRefresh,onScopeChange,onQueryChange,onFilterTabChange,t}){let[menuOpen,setMenuOpen]=useState20(!1),menuAnchorRef=useRef19(null),menuTriggerRef=useRef19(null),menuRef=useRef19(null),tabRefs=useRef19([]),hasQuickActions=canOpenSnippetStudio||canAddCustomLsp;useEffect22(()=>{if(!menuOpen)return;let focusTimer=window.requestAnimationFrame(()=>{menuRef.current?.querySelector('[role="menuitem"]')?.focus()}),handlePointerDown=event=>{let target=event.target;target&&menuAnchorRef.current?.contains(target)||setMenuOpen(!1)},handleKeyDown=event=>{if(event.key==="Escape"){if(event.defaultPrevented)return;event.preventDefault(),event.stopPropagation(),setMenuOpen(!1),menuTriggerRef.current?.focus()}};return document.addEventListener("pointerdown",handlePointerDown),document.addEventListener("keydown",handleKeyDown),()=>{window.cancelAnimationFrame(focusTimer),document.removeEventListener("pointerdown",handlePointerDown),document.removeEventListener("keydown",handleKeyDown)}},[menuOpen]);let handleMenuKeyDown=event=>{if(event.key==="Tab"){setMenuOpen(!1);return}let items=Array.from(menuRef.current?.querySelectorAll('[role="menuitem"]')??[]);if(items.length===0)return;let currentIdx=items.indexOf(document.activeElement),nextIdx=currentIdx;if(event.key==="ArrowDown")nextIdx=currentIdx<0?0:(currentIdx+1)%items.length;else if(event.key==="ArrowUp")nextIdx=currentIdx<0?items.length-1:(currentIdx-1+items.length)%items.length;else if(event.key==="Home")nextIdx=0;else if(event.key==="End")nextIdx=items.length-1;else return;event.preventDefault(),items[nextIdx]?.focus()},handleMenuAnchorBlur=event=>{let nextTarget=event.relatedTarget;nextTarget&&event.currentTarget.contains(nextTarget)||setMenuOpen(!1)},handleTabKeyDown=(event,idx)=>{let nextIdx=idx;if(event.key==="ArrowRight")nextIdx=(idx+1)%FILTER_TABS.length;else if(event.key==="ArrowLeft")nextIdx=(idx-1+FILTER_TABS.length)%FILTER_TABS.length;else if(event.key==="Home")nextIdx=0;else if(event.key==="End")nextIdx=FILTER_TABS.length-1;else return;event.preventDefault();let target=FILTER_TABS[nextIdx];target&&(onFilterTabChange(target.id),tabRefs.current[nextIdx]?.focus())};return jsxs25(Fragment9,{children:[jsxs25("div",{className:"ce-ext-header",children:[jsxs25("div",{className:"ce-ext-title-row",children:[jsx29("span",{className:"ce-ext-title",children:t("extensions.title")}),jsx29("span",{className:"ce-ext-count",children:t("extensions.enabledCount",{enabled:enabledCount,total:totalCount})})]}),jsxs25("div",{className:"ce-ext-header-actions",children:[hasQuickActions&&jsxs25("div",{className:"ce-ext-menu-anchor",ref:menuAnchorRef,onBlur:menuOpen?handleMenuAnchorBlur:void 0,children:[jsx29(HostTooltip,{content:menuOpen?"":t("extensions.moreActions"),children:jsx29("button",{ref:menuTriggerRef,type:"button",className:"ce-icon-btn","aria-label":t("extensions.moreActions"),"aria-haspopup":"menu","aria-expanded":menuOpen,"data-active":menuOpen||void 0,onClick:()=>setMenuOpen(prev=>!prev),onKeyDown:event=>{event.key==="ArrowDown"&&!menuOpen&&(event.preventDefault(),setMenuOpen(!0))},children:"+"})}),menuOpen&&jsxs25("div",{ref:menuRef,className:"ce-ext-menu",role:"menu","aria-label":t("extensions.moreActions"),onKeyDown:handleMenuKeyDown,children:[canOpenSnippetStudio&&jsxs25("button",{type:"button",role:"menuitem",className:"ce-ext-menu-item",onClick:()=>{setMenuOpen(!1),onOpenSnippetStudio()},children:[jsx29("span",{className:"ce-ext-menu-item-title",children:t("extensions.openSnippetStudio")}),jsx29("span",{className:"ce-ext-menu-item-desc",children:t("extensions.openSnippetStudioDesc")})]}),canAddCustomLsp&&jsxs25("button",{type:"button",role:"menuitem",className:"ce-ext-menu-item",onClick:()=>{setMenuOpen(!1),onAddCustomLsp()},children:[jsx29("span",{className:"ce-ext-menu-item-title",children:t("extensions.addCustomLsp")}),jsx29("span",{className:"ce-ext-menu-item-desc",children:t("extensions.addCustomLspDesc")})]})]})]}),jsx29(HostTooltip,{content:t("extensions.refresh"),children:jsx29("button",{type:"button",className:"ce-icon-btn","aria-label":t("extensions.refresh"),onClick:onRefresh,children:"\u21BB"})})]})]}),jsxs25("div",{className:"ce-ext-controls",children:[jsxs25("div",{className:"ce-ext-scope-bar",role:"radiogroup","aria-label":t("extensions.scopeLabel"),children:[jsx29("button",{type:"button",role:"radio","aria-checked":scope==="global",className:"ce-ext-scope-btn","data-active":scope==="global",onClick:()=>onScopeChange("global"),children:t("extensions.scopeGlobal")}),jsx29("button",{type:"button",role:"radio","aria-checked":scope==="project",className:"ce-ext-scope-btn","data-active":scope==="project",disabled:!projectId,onClick:()=>onScopeChange("project"),children:t("extensions.scopeProject")})]}),jsxs25("div",{className:"ce-ext-search-wrap",children:[jsx29("input",{type:"text",className:"ce-input ce-ext-search-input",value:query,onChange:e=>onQueryChange(e.target.value),placeholder:t("extensions.searchPlaceholder"),"aria-label":t("extensions.searchAria")}),query&&jsx29(HostTooltip,{content:t("extensions.clearFilter"),children:jsx29("button",{type:"button",className:"ce-icon-btn ce-icon-btn--sm ce-ext-search-clear","aria-label":t("extensions.clearFilter"),onClick:()=>onQueryChange(""),children:"\xD7"})})]}),jsx29("div",{className:"ce-ext-tabs",role:"tablist","aria-label":t("extensions.filterAria"),children:FILTER_TABS.map((tab,idx)=>{let active=filterTab===tab.id;return jsx29("button",{ref:el=>{tabRefs.current[idx]=el},type:"button",role:"tab","aria-selected":active,tabIndex:active?0:-1,className:"ce-ext-tab","data-active":active,onClick:()=>onFilterTabChange(tab.id),onKeyDown:ev=>handleTabKeyDown(ev,idx),children:t(tab.labelKey)},tab.id)})})]})]})}import{useCallback as useCallback16,useEffect as useEffect23,useMemo as useMemo13,useRef as useRef20,useState as useState21}from"react";function useExtensionsActions({sdk,extApi,projectId,scope,items,applyUpdatedItem,resolveManifestText,setDraftInputs,setConfirmUninstallId,t}){let[busyIds,setBusyIds]=useState21(()=>new Set),[copiedHintId,setCopiedHintId]=useState21(null),copyHintTimerRef=useRef20(null),[installingSince,setInstallingSince]=useState21({}),[nowMs,setNowMs]=useState21(()=>Date.now()),isMountedRef=useRef20(!0);useEffect23(()=>(isMountedRef.current=!0,()=>{isMountedRef.current=!1,copyHintTimerRef.current&&clearTimeout(copyHintTimerRef.current)}),[]);let handleCopyInstallHint=useCallback16((id,cmd)=>{copyText(cmd).then(()=>{isMountedRef.current&&(setCopiedHintId(id),copyHintTimerRef.current&&clearTimeout(copyHintTimerRef.current),copyHintTimerRef.current=setTimeout(()=>{copyHintTimerRef.current=null,setCopiedHintId(prev=>prev===id?null:prev)},1600))}).catch(()=>{})},[]),withBusy=useCallback16(async(extensionId,action)=>{setBusyIds(prev=>{let next=new Set(prev);return next.add(extensionId),next});try{await action()}finally{setBusyIds(prev=>{let next=new Set(prev);return next.delete(extensionId),next})}},[]),handleSetEnabled=useCallback16((extensionId,targetScope,enabled)=>{extApi&&withBusy(extensionId,async()=>{let res=await extApi.setEnabled({extensionId,scope:targetScope,enabled,projectId:projectId??null});res.ok?applyUpdatedItem(res.data):sdk.ui.toast({message:res.message??t("extensions.actionFailed"),tone:"error",durationMs:2600})})},[applyUpdatedItem,extApi,projectId,sdk.ui,t,withBusy]),handleUpdateSetting=useCallback16((extensionId,key,value)=>{extApi&&withBusy(extensionId,async()=>{let res=await extApi.updateSettings({extensionId,scope,projectId:projectId??null,patch:{[key]:value}});if(res.ok){applyUpdatedItem(res.data);let draftKey=`${extensionId}:${key}`;setDraftInputs(prev=>{if(!(draftKey in prev))return prev;let next={...prev};return delete next[draftKey],next})}else sdk.ui.toast({message:res.message??t("extensions.actionFailed"),tone:"error",durationMs:2600})})},[applyUpdatedItem,extApi,projectId,scope,sdk.ui,setDraftInputs,t,withBusy]),handleInstall=useCallback16(extensionId=>{if(!extApi)return;let startedAt=Date.now();setNowMs(startedAt),setInstallingSince(prev=>({...prev,[extensionId]:startedAt})),withBusy(extensionId,async()=>{try{let res=await extApi.install({extensionId,projectId});res.ok?(applyUpdatedItem(res.data),sdk.ui.toast({message:t("extensions.installedToast",{name:resolveManifestText(res.data.manifest.nameKey)}),tone:"success",durationMs:2200})):sdk.ui.toast({message:res.message??t("extensions.actionFailed"),tone:"error",durationMs:2600})}finally{setInstallingSince(prev=>{if(!(extensionId in prev))return prev;let next={...prev};return delete next[extensionId],next})}})},[applyUpdatedItem,extApi,projectId,resolveManifestText,sdk.ui,t,withBusy]),handleUninstall=useCallback16(extensionId=>{extApi&&(setConfirmUninstallId(null),withBusy(extensionId,async()=>{let res=await extApi.uninstall({extensionId,projectId});res.ok?applyUpdatedItem(res.data):sdk.ui.toast({message:res.message??t("extensions.actionFailed"),tone:"error",durationMs:2600})}))},[applyUpdatedItem,extApi,projectId,sdk.ui,setConfirmUninstallId,t,withBusy]),handleRestart=useCallback16(extensionId=>{!extApi||!projectId||withBusy(extensionId,async()=>{let res=await extApi.restart({extensionId,projectId});res.ok?(applyUpdatedItem(res.data),sdk.ui.toast({message:t("extensions.restarted"),tone:"info",durationMs:2e3})):sdk.ui.toast({message:res.message??t("extensions.actionFailed"),tone:"error",durationMs:2600})})},[applyUpdatedItem,extApi,projectId,sdk.ui,t,withBusy]),serverInstallingIds=useMemo13(()=>{let ids=new Set;for(let item of items)item.installState==="installing"&&ids.add(item.manifest.id);return ids},[items]);useEffect23(()=>{setInstallingSince(prev=>{let changed=!1,next={...prev},ts=Date.now();for(let id of serverInstallingIds)id in next||(next[id]=ts,changed=!0);for(let id of Object.keys(next))!serverInstallingIds.has(id)&&!busyIds.has(id)&&(delete next[id],changed=!0);return changed?next:prev})},[busyIds,serverInstallingIds]);let activeInstallingIds=useMemo13(()=>{let ids=new Set(Object.keys(installingSince));for(let id of serverInstallingIds)ids.add(id);return ids},[installingSince,serverInstallingIds]);return useEffect23(()=>{if(activeInstallingIds.size===0)return;let timer=setInterval(()=>setNowMs(Date.now()),1e3);return()=>clearInterval(timer)},[activeInstallingIds]),{busyIds,copiedHintId,installingSince,nowMs,handleCopyInstallHint,handleSetEnabled,handleUpdateSetting,handleInstall,handleUninstall,handleRestart}}import{useCallback as useCallback17,useEffect as useEffect24,useRef as useRef21,useState as useState22}from"react";function useExtensionsSnapshot({sdk,projectId,t}){let extApi=sdk.workbench?.editorExtensions,[snapshot,setSnapshot]=useState22(null),[loading,setLoading]=useState22(!0),[error,setError]=useState22(""),[vimModeEnabled,setVimModeEnabled]=useState22(()=>sdk.workbench?.getShortcutPreferences?.().editorKeymapMode==="vim"),tRef=useRef21(t);tRef.current=t;let reqGenRef=useRef21(0);useEffect24(()=>(setVimModeEnabled(sdk.workbench?.getShortcutPreferences?.().editorKeymapMode==="vim"),sdk.workbench?.onDidChangeShortcutPreferences?.(next=>{setVimModeEnabled(next.editorKeymapMode==="vim")})),[sdk]),useEffect24(()=>{reqGenRef.current+=1,setSnapshot(null),setError("")},[projectId]);let loadSnapshot=useCallback17(async()=>{if(!extApi){setLoading(!1);return}let gen=++reqGenRef.current;setLoading(!0),setError("");let res=await extApi.list({projectId:projectId??null});reqGenRef.current===gen&&(res.ok?setSnapshot(res.data):setError(res.message??tRef.current("extensions.loadError")),setLoading(!1))},[extApi,projectId]);useEffect24(()=>{let alive=!0;if(!extApi){setLoading(!1);return}(async()=>{let gen=++reqGenRef.current;setLoading(!0);let res=await extApi.list({projectId:projectId??null});!alive||reqGenRef.current!==gen||(res.ok?(setSnapshot(res.data),setError("")):setError(res.message??tRef.current("extensions.loadError")),setLoading(!1))})();let unsubscribe=extApi.onDidChange(()=>{if(!alive)return;let gen=++reqGenRef.current;extApi.list({projectId:projectId??null}).then(next=>{alive&&reqGenRef.current===gen&&next.ok&&setSnapshot(next.data)})},{projectId:projectId??null});return()=>{alive=!1,reqGenRef.current+=1,unsubscribe()}},[extApi,projectId]);let applyUpdatedItem=useCallback17(updated=>{setSnapshot(prev=>prev&&{...prev,items:prev.items.map(it=>it.manifest.id===updated.manifest.id?updated:it)})},[]);return{extApi,snapshot,loading,error,vimModeEnabled,loadSnapshot,applyUpdatedItem}}import{jsx as jsx30,jsxs as jsxs26}from"react/jsx-runtime";function ExtensionsSidebar({projectId,sdk}){let{locale,t}=usePluginI18n(),dict=PLUGIN_I18N_DICTIONARIES[locale],[query,setQuery]=useState23(""),[filterTab,setFilterTab]=useState23("all"),[scope,setScope]=useState23("global"),[confirmUninstallId,setConfirmUninstallId]=useState23(null),[confirmDeleteCustomId,setConfirmDeleteCustomId]=useState23(null),[customModalOpen,setCustomModalOpen]=useState23(!1),[editingCustomServer,setEditingCustomServer]=useState23(null),[logsTarget,setLogsTarget]=useState23(null),[expandedSettingsId,setExpandedSettingsId]=useState23(null),[draftInputs,setDraftInputs]=useState23({}),resolveManifestText=useCallback18(key=>isPluginMessageKey(key,dict)?t(key):key,[dict,t]);useEffect25(()=>{!projectId&&scope==="project"&&setScope("global")},[projectId,scope]),useEffect25(()=>{setConfirmUninstallId(null),setExpandedSettingsId(null),setDraftInputs({})},[projectId]),useEffect25(()=>{setDraftInputs({})},[scope]);let{extApi,snapshot,loading,error,vimModeEnabled,loadSnapshot,applyUpdatedItem}=useExtensionsSnapshot({sdk,projectId,t}),items=useMemo14(()=>snapshot?.items??[],[snapshot?.items]),{busyIds,copiedHintId,installingSince,nowMs,handleCopyInstallHint,handleSetEnabled,handleUpdateSetting,handleInstall,handleUninstall,handleRestart}=useExtensionsActions({sdk,extApi,projectId,scope,items,applyUpdatedItem,resolveManifestText,setDraftInputs,setConfirmUninstallId,t}),enabledCount=useMemo14(()=>items.filter(item=>item.effectiveEnabled).length,[items]),filteredItems=useMemo14(()=>filterExtensionItems(items,query,filterTab,resolveManifestText),[filterTab,items,query,resolveManifestText]);if(!extApi)return jsx30("div",{className:"ce-ext-sidebar","data-plugin-id":PLUGIN_ID,children:jsx30("div",{className:"ce-ext-empty",children:t("extensions.unavailable")})});let openSnippetStudio=extApi.openSnippetStudio?packId=>extApi.openSnippetStudio?.(packId?{packId}:void 0):void 0;return jsxs26("div",{className:"ce-ext-sidebar","data-plugin-id":PLUGIN_ID,children:[jsx30(ExtensionsControls,{enabledCount,totalCount:items.length,projectId,scope,query,filterTab,canOpenSnippetStudio:!!openSnippetStudio,canAddCustomLsp:!!extApi.upsertCustomLsp,onOpenSnippetStudio:()=>openSnippetStudio?.(),onAddCustomLsp:()=>{setEditingCustomServer(null),setCustomModalOpen(!0)},onRefresh:()=>{loadSnapshot()},onScopeChange:setScope,onQueryChange:setQuery,onFilterTabChange:setFilterTab,t}),jsxs26("div",{className:"ce-ext-list",children:[filterTab==="lsp"&&extApi.upsertCustomLsp&&jsxs26("div",{className:"ce-ext-context-bar",role:"region","aria-label":t("extensions.addCustomLsp"),children:[jsx30("span",{className:"ce-ext-context-text",children:t("extensions.lspContextHint")}),jsx30("button",{type:"button",className:"ce-btn ce-btn-outline ce-ext-context-btn",onClick:()=>{setEditingCustomServer(null),setCustomModalOpen(!0)},children:t("extensions.addLspShort")})]}),filterTab==="snippets"&&openSnippetStudio&&jsxs26("div",{className:"ce-ext-context-bar",role:"region","aria-label":t("extensions.openSnippetStudio"),children:[jsx30("span",{className:"ce-ext-context-text",children:t("extensions.snippetsContextHint")}),jsx30("button",{type:"button",className:"ce-btn ce-btn-outline ce-ext-context-btn",onClick:()=>openSnippetStudio(),children:t("extensions.openStudioShort")})]}),filterTab==="vim"&&!vimModeEnabled&&jsxs26("div",{className:"ce-vim-banner",role:"status",children:[jsx30("span",{children:t("extensions.vimInactiveNotice")}),sdk.workbench?.setEditorKeymapMode&&jsx30("button",{type:"button",className:"ce-btn ce-btn-outline ce-vim-banner-btn",onClick:()=>{sdk.workbench.setEditorKeymapMode?.("vim")},children:t("extensions.vimEnableAction")})]}),loading&&items.length===0?jsx30("div",{className:"ce-ext-empty",children:t("extensions.loading")}):error&&items.length===0?jsxs26("div",{className:"ce-ext-empty",children:[jsx30("div",{children:error}),jsx30("button",{type:"button",className:"ce-btn ce-btn-outline",onClick:()=>{loadSnapshot()},children:t("extensions.retry")})]}):filteredItems.length===0?jsxs26("div",{className:"ce-ext-empty",children:[jsx30("div",{children:t("extensions.emptyFilter")}),(query||filterTab!=="all")&&jsx30("button",{type:"button",className:"ce-btn ce-btn-outline",onClick:()=>{setQuery(""),setFilterTab("all")},children:t("extensions.clearFilter")})]}):filteredItems.map(item=>{let id=item.manifest.id,isInstalling=item.installState==="installing"||id in installingSince,elapsedSec=isInstalling?Math.max(0,Math.floor((nowMs-(installingSince[id]??nowMs))/1e3)):0;return jsx30(ExtensionCard,{item,projectId,scope,busy:busyIds.has(id),isInstalling,elapsedSec,confirmUninstall:confirmUninstallId===id,confirmDeleteCustom:confirmDeleteCustomId===id,settingsExpanded:expandedSettingsId===id,copiedHint:copiedHintId===id,canEditCustom:!!extApi.upsertCustomLsp,canDeleteCustom:!!extApi.deleteCustomLsp,canViewLogs:!!extApi.getLspLogs,draftInputs,redetectLabel:t("extensions.redetect"),redetectTitle:t("extensions.redetectTitle"),resolveManifestText,onSetEnabled:handleSetEnabled,onInstall:handleInstall,onRequestUninstall:setConfirmUninstallId,onConfirmUninstall:handleUninstall,onToggleSettings:extId=>setExpandedSettingsId(prev=>prev===extId?null:extId),onEditCustom:server=>{setEditingCustomServer(server),setCustomModalOpen(!0)},onRequestDeleteCustom:setConfirmDeleteCustomId,onConfirmDeleteCustom:extId=>{setConfirmDeleteCustomId(null),extApi.deleteCustomLsp?.({id:extId}).then(()=>{loadSnapshot()})},onOpenLogs:setLogsTarget,onOpenSnippetStudio:openSnippetStudio,onRestart:handleRestart,onRedetect:(extId,isLsp)=>{isLsp&&projectId?handleRestart(extId):loadSnapshot()},onCopyInstallHint:handleCopyInstallHint,onDraftChange:(draftKey,value)=>setDraftInputs(prev=>({...prev,[draftKey]:value})),onUpdateSetting:handleUpdateSetting,t},id)})]}),customModalOpen&&extApi.upsertCustomLsp&&jsx30(CustomLspModal,{initialServer:editingCustomServer,existingBuiltinLanguages:new Set(items.filter(it=>it.manifest.kind==="lsp-server"&&!it.manifest.custom).flatMap(it=>it.manifest.languages.map(l=>l.toLowerCase()))),projectId,onSave:async server=>{let res=await extApi.upsertCustomLsp?.(server);return!res||!res.ok?res?.message??t("extensions.actionFailed"):(await loadSnapshot(),null)},onTest:extApi.testCustomLsp?async server=>{let res=await extApi.testCustomLsp?.({server,projectId});return res&&res.ok?res.data:null}:void 0,onClose:()=>{setCustomModalOpen(!1),setEditingCustomServer(null)}}),logsTarget&&extApi.getLspLogs&&jsx30(LspLogsModal,{serverId:logsTarget.id,serverName:logsTarget.name,fetchLogs:async()=>{let res=await extApi.getLspLogs?.({serverId:logsTarget.id,projectId});return res&&res.ok?res.data:[]},onClose:()=>setLogsTarget(null)})]})}function normalizeTreePath(raw){return raw.replace(/\\/gu,"/").replace(/^\/+|\/+$/gu,"")}function getParentDir2(filePath){let norm=normalizeTreePath(filePath),idx=norm.lastIndexOf("/");return idx>=0?norm.slice(0,idx):""}function getAncestorDirs(filePath){let norm=normalizeTreePath(filePath);if(!norm)return[""];let parts=norm.split("/").filter(Boolean),ancestors=[""];for(let i=1;i<parts.length;i+=1)ancestors.push(parts.slice(0,i).join("/"));return ancestors}function validateEntryName(rawName){let name=rawName.trim();return name?name==="."||name===".."?{ok:!1,error:'Name cannot be "." or "..".'}:name.includes("/")||name.includes("\\")?{ok:!1,error:'Name cannot contain path separators ("/" or "\\").'}:/[\u0000-\u001f\u007f]/u.test(name)?{ok:!1,error:"Name contains invalid control characters."}:{ok:!0,name}:{ok:!1,error:"Name cannot be empty."}}function flattenVisibleTree(dirCache,expanded,filter){let needle=filter.trim().toLowerCase();function walk(dirPath,depth){let entries=dirCache[dirPath];if(!entries)return[];let out=[];for(let entry of entries){let entryPath=dirPath?`${dirPath}/${entry.name}`:entry.name,isDir=!!(entry.isDirectory||entry.kind==="directory"),matchesFilter=!needle||entry.name.toLowerCase().includes(needle)||entryPath.toLowerCase().includes(needle),isOpen=expanded.has(entryPath);if(isDir){let children=isOpen?walk(entryPath,depth+1):[];if(needle&&!matchesFilter&&children.length===0)continue;out.push({path:entryPath,name:entry.name,depth,isDirectory:!0,parentPath:dirPath,isExpanded:isOpen}),out.push(...children)}else{if(!matchesFilter)continue;out.push({path:entryPath,name:entry.name,depth,isDirectory:!1,parentPath:dirPath,isExpanded:!1})}}return out}return walk("",0)}function resolveTreeKeyAction(nodes,focusedPath,key){if(nodes.length===0)return{type:"noop"};let currentIndex=focusedPath?nodes.findIndex(n=>n.path===focusedPath):-1,current=currentIndex>=0?nodes[currentIndex]:void 0;if(key==="Home"){let first=nodes[0];return first?{type:"focus",path:first.path}:{type:"noop"}}if(key==="End"){let last=nodes[nodes.length-1];return last?{type:"focus",path:last.path}:{type:"noop"}}if(key==="ArrowDown"){let nextIdx=currentIndex<0?0:Math.min(nodes.length-1,currentIndex+1),target=nodes[nextIdx];return target?{type:"focus",path:target.path}:{type:"noop"}}if(key==="ArrowUp"){let nextIdx=currentIndex<0?nodes.length-1:Math.max(0,currentIndex-1),target=nodes[nextIdx];return target?{type:"focus",path:target.path}:{type:"noop"}}if(!current)return{type:"noop"};if(key==="ArrowRight"){if(current.isDirectory){if(!current.isExpanded)return{type:"expand",path:current.path};let next=nodes[currentIndex+1];if(next&&next.parentPath===current.path)return{type:"focus",path:next.path}}return{type:"noop"}}return key==="ArrowLeft"?current.isDirectory&&current.isExpanded?{type:"collapse",path:current.path}:current.parentPath?{type:"focus",path:current.parentPath}:{type:"noop"}:key==="Enter"?current.isDirectory?{type:"toggle",path:current.path}:{type:"open",path:current.path}:key==="F2"?{type:"rename",path:current.path}:key==="Delete"?{type:"delete",path:current.path}:{type:"noop"}}function remapPinnedPaths(pinned,fromPath,toPath){let normFrom=normalizeTreePath(fromPath),normTo=normalizeTreePath(toPath);if(!normFrom||!normTo||normFrom===normTo)return pinned;let prefix=`${normFrom}/`,changed=!1,seen=new Set,next=[];for(let item of pinned){let normItem=normalizeTreePath(item),mapped=item;normItem===normFrom?(mapped=normTo,changed=!0):normItem.startsWith(prefix)&&(mapped=`${normTo}/${normItem.slice(prefix.length)}`,changed=!0),seen.has(mapped)||(seen.add(mapped),next.push(mapped))}return changed?next:pinned}function removePinnedByPrefix(pinned,targetPath){let normTarget=normalizeTreePath(targetPath);if(!normTarget)return pinned;let prefix=`${normTarget}/`,next=pinned.filter(item=>{let normItem=normalizeTreePath(item);return normItem!==normTarget&&!normItem.startsWith(prefix)});return next.length===pinned.length?pinned:next}import{useCallback as useCallback29,useEffect as useEffect33,useMemo as useMemo17,useRef as useRef28,useState as useState29}from"react";import{createPortal as createPortal2}from"react-dom";import{jsx as jsx31,jsxs as jsxs27}from"react/jsx-runtime";function FileTreeCompareModal({compareModal,portalRoot,sdk,compareCloseBtnRef,lastTriggerPathRef,focusTreeRow,setCompareModal,handleOpenCompare}){let{t}=usePluginI18n();return(()=>{let DiffBlock=sdk.ui.components.DiffBlock;return createPortal2(jsx31("div",{"data-plugin-id":PLUGIN_ID,role:"presentation",className:"ce-portal-layer ce-dialog-backdrop",onMouseDown:e=>{e.target===e.currentTarget&&setCompareModal(null)},onKeyDown:e=>{e.key==="Escape"&&(e.stopPropagation(),setCompareModal(null))},children:jsxs27("div",{className:"ce-compare-dialog",role:"dialog","aria-modal":"true","aria-label":t("explorer.compareTitle"),children:[jsxs27("div",{className:"ce-compare-header",children:[jsxs27("div",{className:"ce-compare-title-group",children:[jsx31(ArrowLeftRight,{size:14,"aria-hidden":"true"}),jsx31(HostTooltip,{content:compareModal.leftPath,children:jsx31("span",{className:"ce-compare-path",children:compareModal.leftPath})}),jsx31("span",{className:"ce-compare-arrow","aria-hidden":"true",children:"\u2194"}),jsx31(HostTooltip,{content:compareModal.rightPath,children:jsx31("span",{className:"ce-compare-path",children:compareModal.rightPath})}),!compareModal.loading&&!compareModal.error&&!compareModal.identical&&jsxs27("span",{className:"ce-compare-stats",children:[jsx31("span",{className:"ce-compare-stat-add",children:`+${compareModal.additions}`}),jsx31("span",{className:"ce-compare-stat-del",children:`-${compareModal.deletions}`})]})]}),jsxs27("div",{className:"ce-compare-actions",children:[jsxs27("button",{type:"button",className:"ce-btn ce-btn-outline",disabled:compareModal.loading,onClick:()=>{handleOpenCompare(compareModal.rightPath,compareModal.leftPath)},children:[jsx31(ArrowLeftRight,{size:12,"aria-hidden":"true"}),jsx31("span",{children:t("explorer.compareSwap")})]}),jsx31(HostTooltip,{content:t("explorer.compareClose"),children:jsx31("button",{ref:compareCloseBtnRef,type:"button",className:"ce-icon-btn","aria-label":t("explorer.compareClose"),onClick:()=>{setCompareModal(null),lastTriggerPathRef.current&&focusTreeRow(lastTriggerPathRef.current)},children:jsx31(X,{size:14,"aria-hidden":"true"})})})]})]}),jsx31("div",{className:"ce-compare-body",children:compareModal.loading?jsx31("div",{className:"ce-empty",children:t("explorer.compareLoading")}):compareModal.error?jsx31("div",{className:"ce-error",role:"alert",children:compareModal.error}):compareModal.identical?jsx31("div",{className:"ce-empty",children:t("explorer.compareIdentical")}):DiffBlock?jsx31(DiffBlock,{diff:compareModal.diff,defaultMode:"split",labels:{unified:t("explorer.compareUnified"),split:t("explorer.compareSplit"),empty:t("explorer.compareIdentical")}}):jsx31("pre",{className:"ce-compare-fallback",children:compareModal.diff})})]})}),portalRoot)})()}import{createPortal as createPortal3}from"react-dom";import{Fragment as Fragment10,jsx as jsx32,jsxs as jsxs28}from"react/jsx-runtime";function FileTreeConfirmDialog({pendingConfirm,portalRoot,mutating,confirmError,confirmDialogRef,confirmCancelRef,lastTriggerPathRef,setPendingConfirm,focusTreeRow,performDelete,performBatchDelete,performRename}){let{t}=usePluginI18n();return createPortal3(jsx32("div",{"data-plugin-id":PLUGIN_ID,role:"presentation",className:"ce-portal-layer ce-dialog-backdrop",onMouseDown:e=>{e.target===e.currentTarget&&!mutating&&(setPendingConfirm(null),lastTriggerPathRef.current&&focusTreeRow(lastTriggerPathRef.current))},onKeyDown:e=>{if(e.key==="Escape"&&!mutating){e.stopPropagation(),setPendingConfirm(null),lastTriggerPathRef.current&&focusTreeRow(lastTriggerPathRef.current);return}if(e.key==="Tab"){let focusables=Array.from(confirmDialogRef.current?.querySelectorAll('button:not([disabled]), [href], input:not([disabled]), [tabindex]:not([tabindex="-1"])')??[]);if(focusables.length===0)return;let first=focusables[0],last=focusables[focusables.length-1];e.shiftKey?(document.activeElement===first||!confirmDialogRef.current?.contains(document.activeElement))&&(e.preventDefault(),last?.focus()):(document.activeElement===last||!confirmDialogRef.current?.contains(document.activeElement))&&(e.preventDefault(),first?.focus())}},children:jsxs28("div",{ref:confirmDialogRef,className:"ce-dialog",role:"alertdialog","aria-modal":"true","aria-labelledby":"ce-confirm-title","aria-describedby":"ce-confirm-desc",children:[jsxs28("div",{className:"ce-dialog-header",children:[jsx32(TriangleExclamationPoint,{size:16,className:"ce-dialog-warn-icon","aria-hidden":"true"}),jsx32("h3",{id:"ce-confirm-title",className:"ce-dialog-title",children:pendingConfirm.kind==="delete"?pendingConfirm.isDirectory?t("explorer.dialogDeleteFolderTitle"):t("explorer.dialogDeleteFileTitle"):pendingConfirm.kind==="delete-batch"?t("explorer.dialogDeleteBatchTitle",{count:pendingConfirm.targets.length}):t("explorer.dialogRenameDirtyTitle")})]}),jsx32("div",{id:"ce-confirm-desc",className:"ce-dialog-body",children:pendingConfirm.kind==="delete-batch"?jsxs28(Fragment10,{children:[jsx32("p",{className:"ce-dialog-text",children:t("explorer.dialogDeleteBatchDesc",{count:pendingConfirm.targets.length})}),jsx32("div",{className:"ce-dialog-dirty-box",children:jsxs28("ul",{className:"ce-dialog-dirty-list",children:[pendingConfirm.targets.slice(0,6).map(item=>jsx32("li",{children:item.path},item.path)),pendingConfirm.targets.length>6&&jsx32("li",{children:t("explorer.dialogMoreItems",{count:pendingConfirm.targets.length-6})})]})}),pendingConfirm.dirtyPaths.length>0&&jsx32("div",{className:"ce-dialog-dirty-box",children:jsx32("strong",{children:t("explorer.dialogDeleteDirtyWarn",{count:pendingConfirm.dirtyPaths.length})})})]}):pendingConfirm.kind==="delete"?jsxs28(Fragment10,{children:[jsx32("p",{className:"ce-dialog-text",children:pendingConfirm.isDirectory?t("explorer.dialogDeleteFolderDesc",{path:pendingConfirm.targetPath}):t("explorer.dialogDeleteFileDesc",{path:pendingConfirm.targetPath})}),pendingConfirm.dirtyPaths.length>0&&jsxs28("div",{className:"ce-dialog-dirty-box",children:[jsx32("strong",{children:t("explorer.dialogDeleteDirtyWarn",{count:pendingConfirm.dirtyPaths.length})}),jsxs28("ul",{className:"ce-dialog-dirty-list",children:[pendingConfirm.dirtyPaths.slice(0,5).map(p=>jsx32("li",{children:p},p)),pendingConfirm.dirtyPaths.length>5&&jsx32("li",{children:t("explorer.dialogMoreItems",{count:pendingConfirm.dirtyPaths.length-5})})]})]})]}):jsxs28(Fragment10,{children:[jsx32("p",{className:"ce-dialog-text",children:t("explorer.dialogRenameDirtyDesc",{from:pendingConfirm.fromPath,to:pendingConfirm.toPath,count:pendingConfirm.dirtyPaths.length})}),jsx32("div",{className:"ce-dialog-dirty-box",children:jsxs28("ul",{className:"ce-dialog-dirty-list",children:[pendingConfirm.dirtyPaths.slice(0,5).map(p=>jsx32("li",{children:p},p)),pendingConfirm.dirtyPaths.length>5&&jsx32("li",{children:t("explorer.dialogMoreItems",{count:pendingConfirm.dirtyPaths.length-5})})]})})]})}),confirmError&&jsx32("div",{className:"ce-error",role:"alert",children:confirmError}),jsxs28("div",{className:"ce-dialog-footer",children:[jsx32("button",{ref:confirmCancelRef,type:"button",className:"ce-btn ce-btn-outline",disabled:mutating,onClick:()=>{setPendingConfirm(null),lastTriggerPathRef.current&&focusTreeRow(lastTriggerPathRef.current)},children:t("explorer.cancel")}),pendingConfirm.kind==="delete-batch"?jsx32("button",{type:"button",className:"ce-btn ce-btn-danger",disabled:mutating,onClick:()=>{performBatchDelete(pendingConfirm.targets)},children:t(mutating?"explorer.dialogDeleting":"explorer.dialogDeleteConfirm")}):pendingConfirm.kind==="delete"?jsx32("button",{type:"button",className:"ce-btn ce-btn-danger",disabled:mutating,onClick:()=>{performDelete(pendingConfirm.targetPath,pendingConfirm.isDirectory)},children:t(mutating?"explorer.dialogDeleting":"explorer.dialogDeleteConfirm")}):jsx32("button",{type:"button",className:"ce-btn ce-btn-primary",disabled:mutating,onClick:()=>{performRename(pendingConfirm.fromPath,pendingConfirm.toPath,pendingConfirm.isDirectory,!0)},children:t(mutating?"explorer.dialogRenaming":"explorer.dialogRenameConfirm")})]})]})}),portalRoot)}import{createPortal as createPortal4}from"react-dom";function buildDuplicateName(name,existingNames,isDirectory){let dotIndex=isDirectory?-1:name.lastIndexOf("."),hasExt=!isDirectory&&dotIndex>0,stem=hasExt?name.slice(0,dotIndex):name,ext=hasExt?name.slice(dotIndex):"",firstCandidate=`${stem} copy${ext}`;if(!existingNames.has(firstCandidate))return firstCandidate;for(let idx=2;idx<1e4;idx+=1){let candidate=`${stem} copy ${idx}${ext}`;if(!existingNames.has(candidate))return candidate}return`${stem} copy ${Date.now()}${ext}`}function resolvePasteDestinationDir(targetPath,isDirectory){let clean=normalizeTreePath(targetPath);return isDirectory?clean:getParentDir2(clean)}function canPasteIntoTarget(clipboard,targetDir){if(!clipboard)return!1;let sourcePath=normalizeTreePath(clipboard.path),destDir=normalizeTreePath(targetDir);return!(!sourcePath||clipboard.isDirectory&&(destDir===sourcePath||destDir.startsWith(`${sourcePath}/`))||clipboard.mode==="cut"&&getParentDir2(sourcePath)===destDir)}function buildFolderIncludeGlob(dirPath){let clean=normalizeTreePath(dirPath);return clean?`${clean}/**`:""}var Diff=class{diff(oldStr,newStr,options={}){let callback;typeof options=="function"?(callback=options,options={}):"callback"in options&&(callback=options.callback);let oldString=this.castInput(oldStr,options),newString=this.castInput(newStr,options),oldTokens=this.removeEmpty(this.tokenize(oldString,options)),newTokens=this.removeEmpty(this.tokenize(newString,options));return this.diffWithOptionsObj(oldTokens,newTokens,options,callback)}diffWithOptionsObj(oldTokens,newTokens,options,callback){var _a;let done=value=>{if(value=this.postProcess(value,options),callback){setTimeout(function(){callback(value)},0);return}else return value},newLen=newTokens.length,oldLen=oldTokens.length,editLength=1,maxEditLength=newLen+oldLen;options.maxEditLength!=null&&(maxEditLength=Math.min(maxEditLength,options.maxEditLength));let maxExecutionTime=(_a=options.timeout)!==null&&_a!==void 0?_a:1/0,abortAfterTimestamp=Date.now()+maxExecutionTime,bestPath=[{oldPos:-1,lastComponent:void 0}],newPos=this.extractCommon(bestPath[0],newTokens,oldTokens,0,options);if(bestPath[0].oldPos+1>=oldLen&&newPos+1>=newLen)return done(this.buildValues(bestPath[0].lastComponent,newTokens,oldTokens));let minDiagonalToConsider=-1/0,maxDiagonalToConsider=1/0,execEditLength=()=>{for(let diagonalPath=Math.max(minDiagonalToConsider,-editLength);diagonalPath<=Math.min(maxDiagonalToConsider,editLength);diagonalPath+=2){let basePath,removePath=bestPath[diagonalPath-1],addPath=bestPath[diagonalPath+1];removePath&&(bestPath[diagonalPath-1]=void 0);let canAdd=!1;if(addPath){let addPathNewPos=addPath.oldPos-diagonalPath;canAdd=addPath&&0<=addPathNewPos&&addPathNewPos<newLen}let canRemove=removePath&&removePath.oldPos+1<oldLen;if(!canAdd&&!canRemove){bestPath[diagonalPath]=void 0;continue}if(!canRemove||canAdd&&removePath.oldPos<addPath.oldPos?basePath=this.addToPath(addPath,!0,!1,0,options):basePath=this.addToPath(removePath,!1,!0,1,options),newPos=this.extractCommon(basePath,newTokens,oldTokens,diagonalPath,options),basePath.oldPos+1>=oldLen&&newPos+1>=newLen)return done(this.buildValues(basePath.lastComponent,newTokens,oldTokens))||!0;bestPath[diagonalPath]=basePath,basePath.oldPos+1>=oldLen&&(maxDiagonalToConsider=Math.min(maxDiagonalToConsider,diagonalPath-1)),newPos+1>=newLen&&(minDiagonalToConsider=Math.max(minDiagonalToConsider,diagonalPath+1))}editLength++};if(callback)(function exec(){setTimeout(function(){if(editLength>maxEditLength||Date.now()>abortAfterTimestamp)return callback(void 0);execEditLength()||exec()},0)})();else for(;editLength<=maxEditLength&&Date.now()<=abortAfterTimestamp;){let ret=execEditLength();if(ret)return ret}}addToPath(path,added,removed,oldPosInc,options){let last=path.lastComponent;return last&&!options.oneChangePerToken&&last.added===added&&last.removed===removed?{oldPos:path.oldPos+oldPosInc,lastComponent:{count:last.count+1,added,removed,previousComponent:last.previousComponent}}:{oldPos:path.oldPos+oldPosInc,lastComponent:{count:1,added,removed,previousComponent:last}}}extractCommon(basePath,newTokens,oldTokens,diagonalPath,options){let newLen=newTokens.length,oldLen=oldTokens.length,oldPos=basePath.oldPos,newPos=oldPos-diagonalPath,commonCount=0;for(;newPos+1<newLen&&oldPos+1<oldLen&&this.equals(oldTokens[oldPos+1],newTokens[newPos+1],options);)newPos++,oldPos++,commonCount++,options.oneChangePerToken&&(basePath.lastComponent={count:1,previousComponent:basePath.lastComponent,added:!1,removed:!1});return commonCount&&!options.oneChangePerToken&&(basePath.lastComponent={count:commonCount,previousComponent:basePath.lastComponent,added:!1,removed:!1}),basePath.oldPos=oldPos,newPos}equals(left,right,options){return options.comparator?options.comparator(left,right):left===right||!!options.ignoreCase&&left.toLowerCase()===right.toLowerCase()}removeEmpty(array){let ret=[];for(let i=0;i<array.length;i++)array[i]&&ret.push(array[i]);return ret}castInput(value,options){return value}tokenize(value,options){return Array.from(value)}join(chars){return chars.join("")}postProcess(changeObjects,options){return changeObjects}get useLongestToken(){return!1}buildValues(lastComponent,newTokens,oldTokens){let components=[],nextComponent;for(;lastComponent;)components.push(lastComponent),nextComponent=lastComponent.previousComponent,delete lastComponent.previousComponent,lastComponent=nextComponent;components.reverse();let componentLen=components.length,componentPos=0,newPos=0,oldPos=0;for(;componentPos<componentLen;componentPos++){let component=components[componentPos];if(component.removed)component.value=this.join(oldTokens.slice(oldPos,oldPos+component.count)),oldPos+=component.count;else{if(!component.added&&this.useLongestToken){let value=newTokens.slice(newPos,newPos+component.count);value=value.map(function(value2,i){let oldValue=oldTokens[oldPos+i];return oldValue.length>value2.length?oldValue:value2}),component.value=this.join(value)}else component.value=this.join(newTokens.slice(newPos,newPos+component.count));newPos+=component.count,component.added||(oldPos+=component.count)}}return components}};var LineDiff=class extends Diff{constructor(){super(...arguments),this.tokenize=tokenize}equals(left,right,options){return options.ignoreWhitespace?((!options.newlineIsToken||!left.includes(`
`))&&(left=left.trim()),(!options.newlineIsToken||!right.includes(`
`))&&(right=right.trim())):options.ignoreNewlineAtEof&&!options.newlineIsToken&&(left.endsWith(`
`)&&(left=left.slice(0,-1)),right.endsWith(`
`)&&(right=right.slice(0,-1))),super.equals(left,right,options)}},lineDiff=new LineDiff;function diffLines(oldStr,newStr,options){return lineDiff.diff(oldStr,newStr,options)}function tokenize(value,options){options.stripTrailingCr&&(value=value.replace(/\r\n/g,`
`));let retLines=[],linesAndNewlines=value.split(/(\n|\r\n)/);linesAndNewlines[linesAndNewlines.length-1]||linesAndNewlines.pop();for(let i=0;i<linesAndNewlines.length;i++){let line=linesAndNewlines[i];i%2&&!options.newlineIsToken?retLines[retLines.length-1]+=line:retLines.push(line)}return retLines}function needsQuoting(s){for(let i=0;i<s.length;i++)if(s[i]<" "||s[i]>"~"||s[i]==='"'||s[i]==="\\")return!0;return!1}function quoteFileNameIfNeeded(s){if(!needsQuoting(s))return s;let result='"',bytes=new TextEncoder().encode(s),i=0;for(;i<bytes.length;){let b=bytes[i];b===7?result+="\\a":b===8?result+="\\b":b===9?result+="\\t":b===10?result+="\\n":b===11?result+="\\v":b===12?result+="\\f":b===13?result+="\\r":b===34?result+='\\"':b===92?result+="\\\\":b>=32&&b<=126?result+=String.fromCharCode(b):result+="\\"+b.toString(8).padStart(3,"0"),i++}return result+='"',result}var INCLUDE_HEADERS={includeIndex:!0,includeUnderline:!0,includeFileHeaders:!0};function structuredPatch(oldFileName,newFileName,oldStr,newStr,oldHeader,newHeader,options){let optionsObj;options?typeof options=="function"?optionsObj={callback:options}:optionsObj=options:optionsObj={},typeof optionsObj.context>"u"&&(optionsObj.context=4);let context=optionsObj.context;if(optionsObj.newlineIsToken)throw new Error("newlineIsToken may not be used with patch-generation functions, only with diffing functions");if(optionsObj.callback){let{callback}=optionsObj;diffLines(oldStr,newStr,Object.assign(Object.assign({},optionsObj),{callback:diff=>{let patch=diffLinesResultToPatch(diff);callback(patch)}}))}else return diffLinesResultToPatch(diffLines(oldStr,newStr,optionsObj));function diffLinesResultToPatch(diff){if(!diff)return;diff.push({value:"",lines:[]});function contextLines(lines){return lines.map(function(entry){return" "+entry})}let hunks=[],oldRangeStart=0,newRangeStart=0,curRange=[],oldLine=1,newLine=1;for(let i=0;i<diff.length;i++){let current=diff[i],lines=current.lines||splitLines(current.value);if(current.lines=lines,current.added||current.removed){if(!oldRangeStart){let prev=diff[i-1];oldRangeStart=oldLine,newRangeStart=newLine,prev&&(curRange=context>0?contextLines(prev.lines.slice(-context)):[],oldRangeStart-=curRange.length,newRangeStart-=curRange.length)}for(let line of lines)curRange.push((current.added?"+":"-")+line);current.added?newLine+=lines.length:oldLine+=lines.length}else{if(oldRangeStart)if(lines.length<=context*2&&i<diff.length-2)for(let line of contextLines(lines))curRange.push(line);else{let contextSize=Math.min(lines.length,context);for(let line of contextLines(lines.slice(0,contextSize)))curRange.push(line);let hunk={oldStart:oldRangeStart,oldLines:oldLine-oldRangeStart+contextSize,newStart:newRangeStart,newLines:newLine-newRangeStart+contextSize,lines:curRange};hunks.push(hunk),oldRangeStart=0,newRangeStart=0,curRange=[]}oldLine+=lines.length,newLine+=lines.length}}for(let hunk of hunks)for(let i=0;i<hunk.lines.length;i++)hunk.lines[i].endsWith(`
`)?hunk.lines[i]=hunk.lines[i].slice(0,-1):(hunk.lines.splice(i+1,0,"\\ No newline at end of file"),i++);return{oldFileName,newFileName,oldHeader,newHeader,hunks}}}function formatPatch(patch,headerOptions){var _a,_b,_c,_d,_e,_f;if(headerOptions||(headerOptions=INCLUDE_HEADERS),Array.isArray(patch)){if(patch.length>1&&!headerOptions.includeFileHeaders&&!patch.every(p=>p.isGit))throw new Error("Cannot omit file headers on a multi-file patch. (The result would be unparseable; how would a tool trying to apply the patch know which changes are to which file?)");return patch.map(p=>formatPatch(p,headerOptions)).join(`
`)}let ret=[];if(patch.isGit){if(headerOptions=INCLUDE_HEADERS,!patch.oldFileName)throw new Error("oldFileName must be specified for Git patches");if(!patch.newFileName)throw new Error("newFileName must be specified for Git patches");let gitOldName=patch.oldFileName,gitNewName=patch.newFileName;patch.isCreate&&gitOldName==="/dev/null"?gitOldName=gitNewName.replace(/^b\//,"a/"):patch.isDelete&&gitNewName==="/dev/null"&&(gitNewName=gitOldName.replace(/^a\//,"b/")),ret.push("diff --git "+quoteFileNameIfNeeded(gitOldName)+" "+quoteFileNameIfNeeded(gitNewName)),patch.isDelete&&ret.push("deleted file mode "+((_a=patch.oldMode)!==null&&_a!==void 0?_a:"100644")),patch.isCreate&&ret.push("new file mode "+((_b=patch.newMode)!==null&&_b!==void 0?_b:"100644")),patch.oldMode&&patch.newMode&&!patch.isDelete&&!patch.isCreate&&(ret.push("old mode "+patch.oldMode),ret.push("new mode "+patch.newMode)),patch.isRename&&(ret.push("rename from "+quoteFileNameIfNeeded(((_c=patch.oldFileName)!==null&&_c!==void 0?_c:"").replace(/^a\//,""))),ret.push("rename to "+quoteFileNameIfNeeded(((_d=patch.newFileName)!==null&&_d!==void 0?_d:"").replace(/^b\//,"")))),patch.isCopy&&(ret.push("copy from "+quoteFileNameIfNeeded(((_e=patch.oldFileName)!==null&&_e!==void 0?_e:"").replace(/^a\//,""))),ret.push("copy to "+quoteFileNameIfNeeded(((_f=patch.newFileName)!==null&&_f!==void 0?_f:"").replace(/^b\//,""))))}else headerOptions.includeIndex&&patch.oldFileName==patch.newFileName&&patch.oldFileName!==void 0&&ret.push("Index: "+patch.oldFileName),headerOptions.includeUnderline&&ret.push("===================================================================");let hasHunks=patch.hunks.length>0;headerOptions.includeFileHeaders&&patch.oldFileName!==void 0&&patch.newFileName!==void 0&&(!patch.isGit||hasHunks)&&(ret.push("--- "+quoteFileNameIfNeeded(patch.oldFileName)+(patch.oldHeader?"	"+patch.oldHeader:"")),ret.push("+++ "+quoteFileNameIfNeeded(patch.newFileName)+(patch.newHeader?"	"+patch.newHeader:"")));for(let i=0;i<patch.hunks.length;i++){let hunk=patch.hunks[i],oldStart=hunk.oldLines===0?hunk.oldStart-1:hunk.oldStart,newStart=hunk.newLines===0?hunk.newStart-1:hunk.newStart;ret.push("@@ -"+oldStart+","+hunk.oldLines+" +"+newStart+","+hunk.newLines+" @@");for(let line of hunk.lines)ret.push(line)}return ret.join(`
`)+`
`}function createTwoFilesPatch(oldFileName,newFileName,oldStr,newStr,oldHeader,newHeader,options){if(typeof options=="function"&&(options={callback:options}),options?.callback){let{callback}=options;structuredPatch(oldFileName,newFileName,oldStr,newStr,oldHeader,newHeader,Object.assign(Object.assign({},options),{callback:patchObj=>{callback(patchObj?formatPatch(patchObj,options.headerOptions):void 0)}}))}else{let patchObj=structuredPatch(oldFileName,newFileName,oldStr,newStr,oldHeader,newHeader,options);return patchObj?formatPatch(patchObj,options?.headerOptions):void 0}}function splitLines(text){let hasTrailingNl=text.endsWith(`
`),result=text.split(`
`).map(line=>line+`
`);return hasTrailingNl?result.pop():result.push(result.pop().slice(0,-1)),result}function resolveTreeSelection(currentSelected,anchorPath,visibleOrder,targetPath,modifiers){let target=normalizeTreePath(targetPath);if(!target)return{selected:currentSelected,anchor:anchorPath??""};if(modifiers.range&&anchorPath){let startIdx=visibleOrder.indexOf(anchorPath),endIdx=visibleOrder.indexOf(target);if(startIdx>=0&&endIdx>=0){let lo=Math.min(startIdx,endIdx),hi=Math.max(startIdx,endIdx),next=modifiers.multi?new Set(currentSelected):new Set;for(let i=lo;i<=hi;i+=1){let p=visibleOrder[i];p&&next.add(p)}return{selected:next,anchor:anchorPath}}}if(modifiers.multi){let next=new Set(currentSelected);return next.has(target)?next.delete(target):next.add(target),{selected:next,anchor:target}}return{selected:new Set([target]),anchor:target}}function filterMinimalBatchTargets(paths){let unique=Array.from(new Set(paths.map(p=>normalizeTreePath(p)).filter(Boolean))),byShortest=[...unique].sort((a,b)=>a.length-b.length||a.localeCompare(b)),keptSet=new Set;for(let candidate of byShortest){let covered=!1;for(let ancestor of keptSet)if(candidate.startsWith(`${ancestor}/`)){covered=!0;break}covered||keptSet.add(candidate)}return unique.filter(p=>keptSet.has(p))}function resolveDropDestinationDir(targetPath,isDirectory){let norm=normalizeTreePath(targetPath);return norm?isDirectory?norm:getParentDir2(norm):""}function canDropTreeNodes(sourcePaths,targetDir){let minimal=filterMinimalBatchTargets(sourcePaths);if(minimal.length===0)return!1;let dest=normalizeTreePath(targetDir),hasEffectiveMove=!1;for(let src of minimal){if(dest===src||dest.startsWith(`${src}/`))return!1;getParentDir2(src)!==dest&&(hasEffectiveMove=!0)}return hasEffectiveMove}function buildUnifiedFileDiff(leftPath,leftContent,rightPath,rightContent,contextLines=3){if(leftContent===rightContent)return{diff:"",additions:0,deletions:0,identical:!0};let normalizedLeft=leftContent.replace(/\r\n/gu,`
`),normalizedRight=rightContent.replace(/\r\n/gu,`
`),changes=diffLines(normalizedLeft,normalizedRight),additions=0,deletions=0;for(let part of changes){let count=part.count??0;part.added?additions+=count:part.removed&&(deletions+=count)}let leftLabel=`a/${normalizeTreePath(leftPath)||leftPath}`,rightLabel=`b/${normalizeTreePath(rightPath)||rightPath}`,lines=createTwoFilesPatch(leftLabel,rightLabel,normalizedLeft,normalizedRight,"","",{context:contextLines}).split(`
`),startIdx=lines.findIndex(line=>line.startsWith("--- "));return{diff:(startIdx>=0?lines.slice(startIdx):lines).join(`
`).trimEnd(),additions,deletions,identical:!1}}function shellSingleQuote(value){return`'${value.replace(/'/gu,"'\\''")}'`}function isTestFilePath(filePath){let norm=normalizeTreePath(filePath).toLowerCase();return norm?/(?:^|\/)[^/]+\.(?:test|spec)\.(?:ts|tsx|mts|cts|js|jsx|mjs|cjs)$/u.test(norm)||/(?:^|\/)[^/]+_test\.(?:go|py|rs)$/u.test(norm)||/(?:^|\/)test_[^/]+\.py$/u.test(norm):!1}function buildRunTestCommand(filePath){let norm=normalizeTreePath(filePath);if(!norm||!isTestFilePath(norm))return null;let lower=norm.toLowerCase();if(lower.endsWith(".py"))return`pytest ${shellSingleQuote(norm)}`;if(lower.endsWith("_test.go")){let dir=getParentDir2(norm);return`go test ${shellSingleQuote(dir?`./${dir}`:"./...")}`}return lower.endsWith("_test.rs")?"cargo test":norm.startsWith("frontend/")||norm.startsWith("examples/plugins/")?`npm run test:frontend -- ${shellSingleQuote(norm)}`:/\.(?:ts|tsx|mts|cts)$/u.test(lower)?`npx tsx --test ${shellSingleQuote(norm)}`:`node --test ${shellSingleQuote(norm)}`}function buildBatchChatPromptInstruction(kind,locale){return kind==="review-changes"?locale==="zh"?"\u8BF7\u5E2E\u6211 Review \u4E0A\u8FF0\u6587\u4EF6\u7684\u5F53\u524D Git \u6539\u52A8\uFF0C\u91CD\u70B9\u68C0\u67E5\u6F5C\u5728 bug\u3001\u8FB9\u754C\u6761\u4EF6\u548C\u53EF\u7EF4\u62A4\u6027\u3002":"Please review the current Git changes in the referenced files, focusing on potential bugs, edge cases, and maintainability.":locale==="zh"?"\u8BF7\u5E2E\u6211\u6982\u89C8\u4E0A\u8FF0\u76EE\u5F55\u7684\u6A21\u5757\u7ED3\u6784\u3001\u6838\u5FC3\u804C\u8D23\u548C\u4E3B\u8981\u6587\u4EF6\u5173\u7CFB\u3002":"Please explain the module structure, core responsibilities, and key files inside the referenced folder."}import{Fragment as Fragment11,jsx as jsx33,jsxs as jsxs29}from"react/jsx-runtime";function FolderTreeMenuSection({dirPath,expandingAll,onExpandSubfolders,onCollapseSubfolders,onRefreshFolder,t}){return jsxs29(Fragment11,{children:[jsx33("div",{className:"ce-context-sep",role:"separator"}),jsxs29("button",{type:"button",role:"menuitem",className:"ce-context-item","aria-busy":expandingAll||void 0,disabled:expandingAll,onClick:()=>{onExpandSubfolders(dirPath)},children:[jsx33(ChevronsUpDown,{size:13,"aria-hidden":"true"}),jsx33("span",{children:t("explorer.menuExpandSubfolders")})]}),jsxs29("button",{type:"button",role:"menuitem",className:"ce-context-item",onClick:()=>onCollapseSubfolders(dirPath),children:[jsx33(ChevronsDownUp,{size:13,"aria-hidden":"true"}),jsx33("span",{children:t("explorer.menuCollapseSubfolders")})]}),jsxs29("button",{type:"button",role:"menuitem",className:"ce-context-item",onClick:()=>onRefreshFolder(dirPath),children:[jsx33(RefreshCw,{size:13,"aria-hidden":"true"}),jsx33("span",{children:t("explorer.menuRefreshFolder")})]})]})}import{Fragment as Fragment12,jsx as jsx34,jsxs as jsxs30}from"react/jsx-runtime";function FileTreeContextMenu({contextMenu,portalRoot,contextMenuRef,sdk,actions,projectId,clipboard,gitMap,selectedPaths,dirCacheRef,pinned,mutating,expandingAll,compareAnchorPath,setContextMenu,setCompareAnchorPath,togglePin,startInlineCreate,startInlineRename,requestDelete,requestBatchDelete,handleCut,handleCopy,handlePaste,handleDuplicate,handleFindInFolder,handleRevealInFileManager,handleOpenInTerminal,handleAddToChat,handleBatchAddToChat,handleAskAiPrompt,handleRunTestInTerminal,handleOpenCompare,handleExpandSubfolders,handleCollapseSubfolders,handleRefreshFolder}){let{t}=usePluginI18n();return(()=>{let pasteDestDir=resolvePasteDestinationDir(contextMenu.targetPath,contextMenu.isDirectory),pasteAllowed=canPasteIntoTarget(clipboard,pasteDestDir),terminalAvailable=!!sdk.workbench?.terminal?.isAvailable(),hasGitChange=!contextMenu.isRoot&&!contextMenu.isDirectory&&gitMap.has(contextMenu.targetPath),isTestFile=!contextMenu.isRoot&&!contextMenu.isDirectory&&isTestFilePath(contextMenu.targetPath),isBatchSelection=!contextMenu.isRoot&&selectedPaths.size>1&&selectedPaths.has(contextMenu.targetPath),batchList=isBatchSelection?filterMinimalBatchTargets([...selectedPaths]):[],batchSelectedFiles=batchList.length===2?batchList.filter(itemPath=>{let parent=getParentDir2(itemPath),entry=(dirCacheRef.current[parent]??[]).find(e=>e.name===basename(itemPath));return!(entry&&(entry.isDirectory||entry.kind==="directory"))}):[],modKey=typeof navigator<"u"&&/Mac/i.test(navigator.platform)?"\u2318":"Ctrl+";return createPortal4(jsx34("div",{"data-plugin-id":PLUGIN_ID,className:"ce-portal-layer",children:jsxs30("div",{ref:contextMenuRef,className:"ce-context-menu",role:"menu","aria-label":t("explorer.menuAria"),style:{left:`${contextMenu.x}px`,top:`${contextMenu.y}px`},children:[isBatchSelection?jsxs30(Fragment12,{children:[jsxs30("button",{type:"button",role:"menuitem",className:"ce-context-item",onClick:()=>{handleBatchAddToChat(batchList)},children:[jsx34(MessageSquarePlus,{size:13,"aria-hidden":"true"}),jsx34("span",{children:t("explorer.menuAddSelectedToChat",{count:batchList.length})})]}),batchSelectedFiles.length===2&&jsxs30("button",{type:"button",role:"menuitem",className:"ce-context-item",onClick:()=>{handleOpenCompare(batchSelectedFiles[0]??"",batchSelectedFiles[1]??"")},children:[jsx34(ArrowLeftRight,{size:13,"aria-hidden":"true"}),jsx34("span",{children:t("explorer.menuCompareSelected")})]}),jsx34("div",{className:"ce-context-sep",role:"separator"}),jsxs30("button",{type:"button",role:"menuitem",className:"ce-context-item ce-context-item--danger",onClick:()=>requestBatchDelete(batchList),children:[jsx34(Trash,{size:13,"aria-hidden":"true"}),jsx34("span",{children:t("explorer.menuDeleteSelected",{count:batchList.length})})]})]}):contextMenu.isDirectory?jsxs30(Fragment12,{children:[jsxs30("button",{type:"button",role:"menuitem",className:"ce-context-item",onClick:()=>{startInlineCreate("create-file",contextMenu.targetPath)},children:[jsx34(FilePlusCorner,{size:13,"aria-hidden":"true"}),jsx34("span",{children:t("explorer.menuNewFile")})]}),jsxs30("button",{type:"button",role:"menuitem",className:"ce-context-item",onClick:()=>{startInlineCreate("create-dir",contextMenu.targetPath)},children:[jsx34(FolderPlus,{size:13,"aria-hidden":"true"}),jsx34("span",{children:t("explorer.menuNewFolder")})]}),jsx34("div",{className:"ce-context-sep",role:"separator"}),jsxs30("button",{type:"button",role:"menuitem",className:"ce-context-item",onClick:()=>handleFindInFolder(contextMenu.targetPath),children:[jsx34(FolderSearch,{size:13,"aria-hidden":"true"}),jsx34("span",{children:contextMenu.isRoot?t("explorer.menuFindInWorkspace"):t("explorer.menuFindInFolder")})]}),jsxs30("button",{type:"button",role:"menuitem",className:"ce-context-item",onClick:()=>{handleRevealInFileManager(contextMenu.targetPath)},children:[jsx34(FolderOpen,{size:13,"aria-hidden":"true"}),jsx34("span",{children:t("explorer.menuRevealInFileManager")})]}),terminalAvailable&&jsxs30("button",{type:"button",role:"menuitem",className:"ce-context-item",onClick:()=>{handleOpenInTerminal(contextMenu.targetPath,!0)},children:[jsx34(Terminal,{size:13,"aria-hidden":"true"}),jsx34("span",{children:t("explorer.menuOpenInTerminal")})]}),!contextMenu.isRoot&&jsxs30(Fragment12,{children:[jsxs30("button",{type:"button",role:"menuitem",className:"ce-context-item",onClick:()=>{handleAddToChat(contextMenu.targetPath,!0)},children:[jsx34(MessageSquarePlus,{size:13,"aria-hidden":"true"}),jsx34("span",{children:t("explorer.menuAddToChat")})]}),jsxs30("button",{type:"button",role:"menuitem",className:"ce-context-item",onClick:()=>{handleAskAiPrompt([contextMenu.targetPath],"explain-folder")},children:[jsx34(Sparkles,{size:13,"aria-hidden":"true"}),jsx34("span",{children:t("explorer.menuAskAiExplainFolder")})]})]})]}):jsxs30(Fragment12,{children:[jsxs30("button",{type:"button",role:"menuitem",className:"ce-context-item",onClick:()=>{actions.openFileSurface(contextMenu.targetPath,void 0,void 0,projectId),setContextMenu(null)},children:[jsx34(FileCodeCorner,{size:13,"aria-hidden":"true"}),jsx34("span",{children:t("explorer.menuOpen")})]}),jsxs30("button",{type:"button",role:"menuitem",className:"ce-context-item",onClick:()=>{togglePin(contextMenu.targetPath),setContextMenu(null)},children:[jsx34(Pin,{size:13,"aria-hidden":"true"}),jsx34("span",{children:pinned.includes(contextMenu.targetPath)?t("explorer.menuUnpinFile"):t("explorer.menuPinFile")})]}),jsxs30("button",{type:"button",role:"menuitem",className:"ce-context-item",onClick:()=>{handleRevealInFileManager(contextMenu.targetPath)},children:[jsx34(FolderOpen,{size:13,"aria-hidden":"true"}),jsx34("span",{children:t("explorer.menuRevealInFileManager")})]}),terminalAvailable&&jsxs30("button",{type:"button",role:"menuitem",className:"ce-context-item",onClick:()=>{handleOpenInTerminal(contextMenu.targetPath,!1)},children:[jsx34(Terminal,{size:13,"aria-hidden":"true"}),jsx34("span",{children:t("explorer.menuOpenInTerminal")})]}),jsx34("div",{className:"ce-context-sep",role:"separator"}),isTestFile&&terminalAvailable&&jsxs30("button",{type:"button",role:"menuitem",className:"ce-context-item",onClick:()=>{handleRunTestInTerminal(contextMenu.targetPath)},children:[jsx34(Play,{size:13,"aria-hidden":"true"}),jsx34("span",{children:t("explorer.menuRunTestInTerminal")})]}),hasGitChange&&jsxs30(Fragment12,{children:[jsxs30("button",{type:"button",role:"menuitem",className:"ce-context-item",onClick:()=>{actions.openDiffSurface(contextMenu.targetPath),setContextMenu(null)},children:[jsx34(FileDiff,{size:13,"aria-hidden":"true"}),jsx34("span",{children:t("explorer.menuOpenChanges")})]}),jsxs30("button",{type:"button",role:"menuitem",className:"ce-context-item",onClick:()=>{handleAskAiPrompt([contextMenu.targetPath],"review-changes")},children:[jsx34(Sparkles,{size:13,"aria-hidden":"true"}),jsx34("span",{children:t("explorer.menuAskAiReviewChanges")})]})]}),jsxs30("button",{type:"button",role:"menuitem",className:"ce-context-item",onClick:()=>{handleAddToChat(contextMenu.targetPath,!1)},children:[jsx34(MessageSquarePlus,{size:13,"aria-hidden":"true"}),jsx34("span",{children:t("explorer.menuAddToChat")})]}),jsx34("div",{className:"ce-context-sep",role:"separator"}),jsxs30("button",{type:"button",role:"menuitem",className:"ce-context-item",onClick:()=>{setCompareAnchorPath(contextMenu.targetPath),setContextMenu(null),sdk.ui.toast({message:t("explorer.toastSelectedForCompare",{name:basename(contextMenu.targetPath)}),tone:"info",durationMs:2e3})},children:[jsx34(ArrowLeftRight,{size:13,"aria-hidden":"true"}),jsx34("span",{children:t("explorer.menuSelectForCompare")})]}),compareAnchorPath&&compareAnchorPath!==contextMenu.targetPath&&jsxs30("button",{type:"button",role:"menuitem",className:"ce-context-item",onClick:()=>{handleOpenCompare(compareAnchorPath,contextMenu.targetPath)},children:[jsx34(FileDiff,{size:13,"aria-hidden":"true"}),jsx34("span",{children:t("explorer.menuCompareWithSelected",{name:basename(compareAnchorPath)})})]})]}),isBatchSelection?null:contextMenu.isRoot?jsxs30(Fragment12,{children:[jsx34("div",{className:"ce-context-sep",role:"separator"}),jsxs30("button",{type:"button",role:"menuitem",className:"ce-context-item",disabled:!pasteAllowed||mutating,onClick:()=>{handlePaste("",!0)},children:[jsx34(ClipboardPaste,{size:13,"aria-hidden":"true"}),jsx34("span",{children:t("explorer.menuPaste")}),jsx34("span",{className:"ce-context-kbd",children:`${modKey}V`})]}),jsx34(FolderTreeMenuSection,{dirPath:"",expandingAll,onExpandSubfolders:handleExpandSubfolders,onCollapseSubfolders:handleCollapseSubfolders,onRefreshFolder:handleRefreshFolder,t})]}):jsxs30(Fragment12,{children:[jsx34("div",{className:"ce-context-sep",role:"separator"}),jsxs30("button",{type:"button",role:"menuitem",className:"ce-context-item",onClick:()=>handleCut(contextMenu.targetPath,contextMenu.isDirectory),children:[jsx34(Scissors,{size:13,"aria-hidden":"true"}),jsx34("span",{children:t("explorer.menuCut")}),jsx34("span",{className:"ce-context-kbd",children:`${modKey}X`})]}),jsxs30("button",{type:"button",role:"menuitem",className:"ce-context-item",onClick:()=>handleCopy(contextMenu.targetPath,contextMenu.isDirectory),children:[jsx34(Copy,{size:13,"aria-hidden":"true"}),jsx34("span",{children:t("explorer.menuCopy")}),jsx34("span",{className:"ce-context-kbd",children:`${modKey}C`})]}),jsxs30("button",{type:"button",role:"menuitem",className:"ce-context-item",disabled:!pasteAllowed||mutating,onClick:()=>{handlePaste(contextMenu.targetPath,contextMenu.isDirectory)},children:[jsx34(ClipboardPaste,{size:13,"aria-hidden":"true"}),jsx34("span",{children:t("explorer.menuPaste")}),jsx34("span",{className:"ce-context-kbd",children:`${modKey}V`})]}),jsxs30("button",{type:"button",role:"menuitem",className:"ce-context-item",disabled:mutating,onClick:()=>{handleDuplicate(contextMenu.targetPath,contextMenu.isDirectory)},children:[jsx34(CopyPlus,{size:13,"aria-hidden":"true"}),jsx34("span",{children:t("explorer.menuDuplicate")})]}),jsx34("div",{className:"ce-context-sep",role:"separator"}),jsxs30("button",{type:"button",role:"menuitem",className:"ce-context-item",onClick:()=>{copyText(contextMenu.targetPath).then(()=>sdk.ui.toast({message:t("explorer.menuCopiedRelativePath"),tone:"info",durationMs:1400})).catch(()=>{}),setContextMenu(null)},children:[jsx34(Copy,{size:13,"aria-hidden":"true"}),jsx34("span",{children:t("explorer.menuCopyRelativePath")})]}),jsxs30("button",{type:"button",role:"menuitem",className:"ce-context-item",onClick:()=>{copyText(basename(contextMenu.targetPath)).then(()=>sdk.ui.toast({message:t("explorer.menuCopiedName"),tone:"info",durationMs:1400})).catch(()=>{}),setContextMenu(null)},children:[jsx34(FileType,{size:13,"aria-hidden":"true"}),jsx34("span",{children:t("explorer.menuCopyName")})]}),contextMenu.isDirectory&&jsx34(FolderTreeMenuSection,{dirPath:contextMenu.targetPath,expandingAll,onExpandSubfolders:handleExpandSubfolders,onCollapseSubfolders:handleCollapseSubfolders,onRefreshFolder:handleRefreshFolder,t}),jsx34("div",{className:"ce-context-sep",role:"separator"}),jsxs30("button",{type:"button",role:"menuitem",className:"ce-context-item",onClick:()=>startInlineRename(contextMenu.targetPath,contextMenu.isDirectory),children:[jsx34(Pencil,{size:13,"aria-hidden":"true"}),jsx34("span",{children:t("explorer.menuRename")}),jsx34("span",{className:"ce-context-kbd",children:"F2"})]}),jsxs30("button",{type:"button",role:"menuitem",className:"ce-context-item ce-context-item--danger",onClick:()=>requestDelete(contextMenu.targetPath,contextMenu.isDirectory),children:[jsx34(Trash,{size:13,"aria-hidden":"true"}),jsx34("span",{children:t("explorer.menuDelete")}),jsx34("span",{className:"ce-context-kbd",children:"Del"})]})]})]})}),portalRoot)})()}import{useRef as useRef22}from"react";import{jsx as jsx35,jsxs as jsxs31}from"react/jsx-runtime";function FileTreeHeader({tab,setTab,pinnedCount,filter,setFilter,selectedCount,activeFilePath,expandingAll=!1,onOpenSearch,onClearSelection,onCreateFile,onCreateFolder,onRevealActive,onExpandAll,onCollapseAll,onRefreshAll,t}){let localTabRefs=useRef22({files:null,pinned:null});return jsxs31("div",{className:"ce-sidebar-sticky",children:[jsxs31("div",{className:"ce-sidebar-bar",children:[jsxs31("div",{className:"ce-tabs",role:"tablist","aria-label":"Explorer views",onKeyDown:event=>{let order=["files","pinned"],idx=order.indexOf(tab),nextTab=null;event.key==="ArrowRight"||event.key==="ArrowLeft"?nextTab=order[(idx+1)%order.length]??"files":event.key==="Home"?nextTab="files":event.key==="End"&&(nextTab="pinned"),nextTab&&(event.preventDefault(),setTab(nextTab),localTabRefs.current[nextTab]?.focus())},children:[jsx35("button",{ref:el=>{localTabRefs.current.files=el},type:"button",role:"tab","aria-selected":tab==="files",tabIndex:tab==="files"?0:-1,className:"ce-btn","data-active":tab==="files",onClick:()=>setTab("files"),children:t("explorer.tabFiles")}),jsxs31("button",{ref:el=>{localTabRefs.current.pinned=el},type:"button",role:"tab","aria-selected":tab==="pinned",tabIndex:tab==="pinned"?0:-1,className:"ce-btn","data-active":tab==="pinned",onClick:()=>setTab("pinned"),children:[t("explorer.tabPinned"),pinnedCount>0&&jsx35("span",{className:"ce-tab-count",children:pinnedCount})]})]}),jsx35("div",{className:"ce-sidebar-actions",children:jsx35(HostTooltip,{content:"Search in workspace",children:jsx35("button",{type:"button",className:"ce-icon-btn","aria-label":"Search in workspace",onClick:onOpenSearch,children:jsx35(Search,{size:13,"aria-hidden":"true"})})})})]}),jsxs31("div",{className:"ce-filter-wrap",children:[jsx35(Search,{size:12,className:"ce-filter-icon","aria-hidden":"true"}),jsx35("input",{type:"text",className:filter?"ce-input ce-input--with-icon ce-input--clearable":"ce-input ce-input--with-icon",value:filter,onChange:e=>setFilter(e.target.value),placeholder:t("explorer.filterPlaceholder"),"aria-label":t("explorer.filterAria"),spellCheck:!1,autoComplete:"off"}),filter&&jsx35(HostTooltip,{content:"Clear filter",children:jsx35("button",{type:"button",className:"ce-icon-btn ce-icon-btn--sm ce-filter-clear",onClick:()=>setFilter(""),"aria-label":"Clear filter",children:jsx35(X,{size:11,"aria-hidden":"true"})})})]}),tab==="files"&&jsxs31("div",{className:"ce-section-header",children:[jsxs31("span",{className:"ce-section-title",children:[t("explorer.sectionTitle"),selectedCount>1&&jsx35(HostTooltip,{content:t("explorer.clearSelection"),children:jsx35("button",{type:"button",className:"ce-selection-pill",onClick:onClearSelection,children:t("explorer.selectedCount",{count:selectedCount})})})]}),jsxs31("div",{className:"ce-section-actions",children:[jsx35(HostTooltip,{content:t("explorer.newFile"),children:jsx35("button",{type:"button",className:"ce-icon-btn ce-icon-btn--sm","aria-label":t("explorer.newFile"),onClick:onCreateFile,children:jsx35(FilePlusCorner,{size:13,"aria-hidden":"true"})})}),jsx35(HostTooltip,{content:t("explorer.newFolder"),children:jsx35("button",{type:"button",className:"ce-icon-btn ce-icon-btn--sm","aria-label":t("explorer.newFolder"),onClick:onCreateFolder,children:jsx35(FolderPlus,{size:13,"aria-hidden":"true"})})}),jsx35(HostTooltip,{content:t("explorer.revealActive"),children:jsx35("button",{type:"button",className:"ce-icon-btn ce-icon-btn--sm","aria-label":t("explorer.revealActive"),disabled:!activeFilePath,onClick:onRevealActive,children:jsx35(Crosshair,{size:13,"aria-hidden":"true"})})}),jsx35(HostTooltip,{content:t("explorer.expandAll"),children:jsx35("button",{type:"button",className:"ce-icon-btn ce-icon-btn--sm","aria-label":t("explorer.expandAll"),"aria-busy":expandingAll||void 0,disabled:expandingAll,onClick:onExpandAll,children:jsx35(ChevronsUpDown,{size:13,"aria-hidden":"true"})})}),jsx35(HostTooltip,{content:t("explorer.collapseAll"),children:jsx35("button",{type:"button",className:"ce-icon-btn ce-icon-btn--sm","aria-label":t("explorer.collapseAll"),onClick:onCollapseAll,children:jsx35(ChevronsDownUp,{size:13,"aria-hidden":"true"})})}),jsx35(HostTooltip,{content:t("explorer.refreshTree"),children:jsx35("button",{type:"button",className:"ce-icon-btn ce-icon-btn--sm","aria-label":t("explorer.refreshTree"),onClick:onRefreshAll,children:jsx35(RefreshCw,{size:13,"aria-hidden":"true"})})})]})]})]})}import{jsx as jsx36,jsxs as jsxs32}from"react/jsx-runtime";function FolderRowActions({path,name,expandingAll,onExpandSubfolders,onCollapseSubfolders,onCreateFile,onRename,t}){let expandLabel=t("explorer.rowExpandSubfolders",{name}),collapseLabel=t("explorer.rowCollapseSubfolders",{name});return jsxs32("span",{className:"ce-row-actions",children:[jsx36(HostTooltip,{content:expandLabel,children:jsx36("button",{type:"button",className:"ce-icon-btn ce-icon-btn--sm","aria-label":expandLabel,"aria-busy":expandingAll||void 0,disabled:expandingAll,onClick:e=>{e.stopPropagation(),onExpandSubfolders(path)},children:jsx36(ChevronsUpDown,{size:11,"aria-hidden":"true"})})}),jsx36(HostTooltip,{content:collapseLabel,children:jsx36("button",{type:"button",className:"ce-icon-btn ce-icon-btn--sm","aria-label":collapseLabel,onClick:e=>{e.stopPropagation(),onCollapseSubfolders(path)},children:jsx36(ChevronsDownUp,{size:11,"aria-hidden":"true"})})}),jsx36(HostTooltip,{content:`New file in ${name}`,children:jsx36("button",{type:"button",className:"ce-icon-btn ce-icon-btn--sm","aria-label":`New file in ${name}`,onClick:e=>{e.stopPropagation(),onCreateFile(path)},children:jsx36(FilePlusCorner,{size:11,"aria-hidden":"true"})})}),jsx36(HostTooltip,{content:`Rename ${name}`,children:jsx36("button",{type:"button",className:"ce-icon-btn ce-icon-btn--sm","aria-label":`Rename ${name}`,onClick:e=>{e.stopPropagation(),onRename(path)},children:jsx36(Pencil,{size:11,"aria-hidden":"true"})})})]})}import{Fragment as Fragment13,jsx as jsx37}from"react/jsx-runtime";function IndentGuides({depth}){if(depth<=0)return null;let guides=[];for(let i=0;i<depth;i+=1)guides.push(jsx37("span",{className:"ce-indent-guide",style:{left:`${i*14+13}px`},"aria-hidden":"true"},i));return jsx37(Fragment13,{children:guides})}var TREE_DRAG_MIME="application/x-atelier-tree-paths";import{jsx as jsx38,jsxs as jsxs33}from"react/jsx-runtime";function InlineCreateRow({parentDir,depth,inlineEdit,inlineDraft,inlineError,mutating,inlineInputRef,focusTreeRow,submitInlineEdit,setInlineEdit,setInlineDraft,setInlineError}){if(!inlineEdit||inlineEdit.mode==="rename"||inlineEdit.parentDir!==parentDir)return null;let isDir=inlineEdit.mode==="create-dir";return jsxs33("div",{className:"ce-inline-edit-wrap",style:{paddingLeft:`${depth*14+8}px`},children:[jsx38(IndentGuides,{depth}),isDir?jsx38(Folder,{size:14,className:"ce-folder-icon","aria-hidden":"true"}):jsx38(FileCodeCorner,{size:14,className:"ce-file-icon ce-file-icon--ts","aria-hidden":"true"}),jsxs33("div",{className:"ce-inline-input-col",children:[jsx38("input",{ref:inlineInputRef,type:"text",className:"ce-inline-input",value:inlineDraft,disabled:mutating,placeholder:isDir?"Folder name...":"File name...","aria-label":isDir?"New folder name":"New file name","aria-invalid":inlineError?!0:void 0,spellCheck:!1,autoComplete:"off",onChange:e=>{setInlineDraft(e.target.value),inlineError&&setInlineError("")},onKeyDown:e=>{e.key==="Enter"?(e.preventDefault(),submitInlineEdit()):e.key==="Escape"&&(e.preventDefault(),setInlineEdit(null),setInlineError(""),parentDir&&focusTreeRow(parentDir))}}),inlineError&&jsx38("div",{className:"ce-inline-error",children:inlineError})]}),jsx38(HostTooltip,{content:"Cancel",children:jsx38("button",{type:"button",className:"ce-icon-btn ce-icon-btn--sm","aria-label":"Cancel",onClick:()=>{setInlineEdit(null),setInlineError(""),parentDir&&focusTreeRow(parentDir)},children:jsx38(X,{size:12,"aria-hidden":"true"})})})]},`inline-create:${parentDir}`)}function resolveDragList(nodePath,selectedPaths){return selectedPaths.has(nodePath)&&selectedPaths.size>1?filterMinimalBatchTargets([...selectedPaths]):[nodePath]}function applyRowSelection(event,nodePath,selectedPaths,selectionAnchorRef,visibleNodes,setFocusedPath,setSelectedPaths){if(setFocusedPath(nodePath),event.metaKey||event.ctrlKey||event.shiftKey){let nextSel=resolveTreeSelection(selectedPaths,selectionAnchorRef.current,visibleNodes.map(n=>n.path),nodePath,{multi:event.metaKey||event.ctrlKey,range:event.shiftKey});return setSelectedPaths(nextSel.selected),selectionAnchorRef.current=nextSel.anchor,!0}return setSelectedPaths(new Set([nodePath])),selectionAnchorRef.current=nodePath,!1}import{jsx as jsx39,jsxs as jsxs34}from"react/jsx-runtime";function DirectoryRow({node,isFocused,visibleNodes,loadingDirs,expandingAll,focusedPath,selectedPaths,dropTargetDir,clipboard,inlineEdit,inlineDraft,inlineError,mutating,dirtyDirs,treeDiagnostics,rowRefs,inlineInputRef,selectionAnchorRef,dragPathsRef,handleDropOnDir,openContextMenu,focusTreeRow,toggleFolder,handleExpandSubfolders,handleCollapseSubfolders,startInlineCreate,startInlineRename,submitInlineEdit,setFocusedPath,setSelectedPaths,setDropTargetDir,setInlineEdit,setInlineDraft,setInlineError,t}){let hasDirtyChild=dirtyDirs.has(node.path),dirDiag=treeDiagnostics.byDir.get(node.path);return jsxs34("div",{className:"ce-tree-branch",children:[jsxs34("div",{className:clipboard?.mode==="cut"&&clipboard.path===node.path?"ce-tree-row ce-tree-row--cut":"ce-tree-row",draggable:!mutating,"data-focused":focusedPath===node.path||void 0,"data-selected":selectedPaths.has(node.path)||void 0,"data-drop-target":dropTargetDir===node.path||void 0,onDragStart:e=>{let dragList=resolveDragList(node.path,selectedPaths);dragPathsRef.current=dragList,e.dataTransfer.setData(TREE_DRAG_MIME,JSON.stringify(dragList)),e.dataTransfer.effectAllowed="move"},onDragEnd:()=>{dragPathsRef.current=[],setDropTargetDir(null)},onDragOver:e=>{let sources=dragPathsRef.current;sources.length>0&&!canDropTreeNodes(sources,node.path)||(e.preventDefault(),e.stopPropagation(),e.dataTransfer.dropEffect=sources.length>0?"move":"copy",dropTargetDir!==node.path&&setDropTargetDir(node.path))},onDragLeave:e=>{e.currentTarget.contains(e.relatedTarget)||dropTargetDir===node.path&&setDropTargetDir(null)},onDrop:e=>{handleDropOnDir(e,node.path)},onContextMenu:e=>openContextMenu(e,node.path,!0),children:[jsx39(IndentGuides,{depth:node.depth}),jsx39(HostTooltip,{content:node.path,children:jsxs34("button",{ref:el=>{el?rowRefs.current.set(node.path,el):rowRefs.current.delete(node.path)},type:"button",role:"treeitem","aria-expanded":node.isExpanded,"aria-selected":selectedPaths.has(node.path)||focusedPath===node.path,"aria-level":node.depth+1,tabIndex:isFocused?0:-1,className:"ce-tree-row-main",style:{paddingLeft:`${node.depth*14+6}px`},onFocus:()=>setFocusedPath(node.path),onClick:e=>{applyRowSelection(e,node.path,selectedPaths,selectionAnchorRef,visibleNodes,setFocusedPath,setSelectedPaths)||toggleFolder(node.path)},children:[node.isExpanded?jsx39(ChevronDown,{size:13,className:"ce-icon-muted","aria-hidden":"true"}):jsx39(ChevronRight,{size:13,className:"ce-icon-muted","aria-hidden":"true"}),node.isExpanded?jsx39(FolderOpen,{size:14,className:"ce-folder-icon","aria-hidden":"true"}):jsx39(Folder,{size:14,className:"ce-folder-icon","aria-hidden":"true"}),jsx39("span",{className:"ce-row-label",children:node.name}),dirDiag&&(dirDiag.errors>0||dirDiag.warnings>0)&&jsxs34("span",{className:"ce-tree-meta",children:[dirDiag.errors>0&&jsx39(HostTooltip,{content:`${dirDiag.errors} errors`,children:jsx39("span",{className:"ce-diag-num ce-diag-num--error",children:dirDiag.errors})}),dirDiag.warnings>0&&jsx39(HostTooltip,{content:`${dirDiag.warnings} warnings`,children:jsx39("span",{className:"ce-diag-num ce-diag-num--warning",children:dirDiag.warnings})})]}),hasDirtyChild&&jsx39(HostTooltip,{content:"Contains modified files",children:jsx39("span",{className:"ce-dot ce-dot--warning"})})]})}),jsx39(FolderRowActions,{path:node.path,name:node.name,expandingAll,onExpandSubfolders:handleExpandSubfolders,onCollapseSubfolders:handleCollapseSubfolders,onCreateFile:dir=>startInlineCreate("create-file",dir),onRename:target=>startInlineRename(target,!0),t})]}),node.isExpanded&&jsx39(InlineCreateRow,{parentDir:node.path,depth:node.depth+1,inlineEdit,inlineDraft,inlineError,mutating,inlineInputRef,focusTreeRow,submitInlineEdit,setInlineEdit,setInlineDraft,setInlineError}),node.isExpanded&&loadingDirs.has(node.path)&&jsx39("div",{className:"ce-loading-row",style:{paddingLeft:`${(node.depth+1)*14+22}px`},children:"Loading..."})]})}function prefetchOnPrimaryPointerDown(event,filePath,projectId,actions){event.button===0&&!event.metaKey&&!event.ctrlKey&&!event.shiftKey&&!event.altKey&&actions.prefetchFileContent?.(filePath,projectId)}import{jsx as jsx40,jsxs as jsxs35}from"react/jsx-runtime";function FileRow({node,isActive,isFocused,projectId,actions,visibleNodes,focusedPath,selectedPaths,dropTargetDir,clipboard,mutating,pinned,gitMap,treeDiagnostics,aiTouchedSet,rowRefs,selectionAnchorRef,dragPathsRef,handleDropOnDir,openContextMenu,startInlineRename,togglePin,setFocusedPath,setSelectedPaths,setDropTargetDir,t}){let gitInfo=gitMap.get(node.path),badge=gitInfo?gitStatusBadge(gitInfo):null,fileDiag=treeDiagnostics.byFile.get(node.path),isPinned=pinned.includes(node.path);return jsxs35("div",{className:clipboard?.mode==="cut"&&clipboard.path===node.path?"ce-tree-row ce-tree-row--cut":"ce-tree-row",draggable:!mutating,"data-active":isActive||void 0,"data-focused":focusedPath===node.path||void 0,"data-selected":selectedPaths.has(node.path)||void 0,onDragStart:e=>{let dragList=resolveDragList(node.path,selectedPaths);dragPathsRef.current=dragList,e.dataTransfer.setData(TREE_DRAG_MIME,JSON.stringify(dragList)),e.dataTransfer.effectAllowed="move"},onDragEnd:()=>{dragPathsRef.current=[],setDropTargetDir(null)},onDragOver:e=>{let dest=resolveDropDestinationDir(node.path,!1),sources=dragPathsRef.current;sources.length>0&&!canDropTreeNodes(sources,dest)||(e.preventDefault(),e.stopPropagation(),e.dataTransfer.dropEffect=sources.length>0?"move":"copy",dropTargetDir!==dest&&setDropTargetDir(dest))},onDrop:e=>{handleDropOnDir(e,resolveDropDestinationDir(node.path,!1))},onContextMenu:e=>openContextMenu(e,node.path,!1),children:[jsx40(IndentGuides,{depth:node.depth}),jsx40(HostTooltip,{content:node.path,children:jsxs35("button",{ref:el=>{el?rowRefs.current.set(node.path,el):rowRefs.current.delete(node.path)},type:"button",role:"treeitem","aria-selected":selectedPaths.has(node.path)||isActive||focusedPath===node.path,"aria-level":node.depth+1,tabIndex:isFocused?0:-1,className:"ce-tree-row-main",style:{paddingLeft:`${node.depth*14+22}px`},onFocus:()=>setFocusedPath(node.path),onPointerDown:e=>prefetchOnPrimaryPointerDown(e,node.path,projectId,actions),onClick:e=>{applyRowSelection(e,node.path,selectedPaths,selectionAnchorRef,visibleNodes,setFocusedPath,setSelectedPaths)||actions.openFileSurface(node.path,void 0,void 0,projectId)},children:[jsx40(FileCodeCorner,{size:14,className:`ce-file-icon ${fileAccentClass(node.name)}`,"aria-hidden":"true"}),jsx40("span",{className:"ce-row-label",children:node.name}),fileDiag&&(fileDiag.errors>0||fileDiag.warnings>0)&&jsxs35("span",{className:"ce-tree-meta",children:[fileDiag.errors>0&&jsx40(HostTooltip,{content:`${fileDiag.errors} errors`,children:jsx40("span",{className:"ce-diag-num ce-diag-num--error",children:fileDiag.errors})}),fileDiag.warnings>0&&jsx40(HostTooltip,{content:`${fileDiag.warnings} warnings`,children:jsx40("span",{className:"ce-diag-num ce-diag-num--warning",children:fileDiag.warnings})})]}),aiTouchedSet.has(node.path)&&jsx40(HostTooltip,{content:t("explorer.aiBadgeTitle"),children:jsx40("span",{className:"ce-ai-badge",children:t("explorer.aiBadge")})}),badge&&jsx40(HostTooltip,{content:`Git status: ${badge.code}`,children:jsx40("span",{className:`ce-git-letter ce-git-letter--${badge.tone}`,children:badge.code})})]})}),jsxs35("span",{className:"ce-row-actions",children:[jsx40(HostTooltip,{content:t(isPinned?"editor.unpin":"editor.pin"),children:jsx40("button",{type:"button",className:"ce-icon-btn ce-icon-btn--sm","data-pinned":isPinned||void 0,"aria-label":isPinned?`Unpin ${node.name}`:`Pin ${node.name}`,onClick:e=>{e.stopPropagation(),togglePin(node.path)},children:jsx40(Pin,{size:11,"aria-hidden":"true"})})}),jsx40(HostTooltip,{content:`Rename ${node.name}`,children:jsx40("button",{type:"button",className:"ce-icon-btn ce-icon-btn--sm","aria-label":`Rename ${node.name}`,onClick:e=>{e.stopPropagation(),startInlineRename(node.path,!1)},children:jsx40(Pencil,{size:11,"aria-hidden":"true"})})})]})]})}import{jsx as jsx41,jsxs as jsxs36}from"react/jsx-runtime";function InlineRenameRow({node,inlineDraft,inlineError,mutating,inlineInputRef,focusTreeRow,submitInlineEdit,setInlineEdit,setInlineDraft,setInlineError}){return jsxs36("div",{className:"ce-inline-edit-wrap",style:{paddingLeft:`${node.depth*14+8}px`},children:[jsx41(IndentGuides,{depth:node.depth}),node.isDirectory?jsx41(Folder,{size:14,className:"ce-folder-icon","aria-hidden":"true"}):jsx41(FileCodeCorner,{size:14,className:`ce-file-icon ${fileAccentClass(node.name)}`,"aria-hidden":"true"}),jsxs36("div",{className:"ce-inline-input-col",children:[jsx41("input",{ref:inlineInputRef,type:"text",className:"ce-inline-input",value:inlineDraft,disabled:mutating,"aria-label":`Rename ${node.name}`,"aria-invalid":inlineError?!0:void 0,spellCheck:!1,autoComplete:"off",onChange:e=>{setInlineDraft(e.target.value),inlineError&&setInlineError("")},onKeyDown:e=>{e.key==="Enter"?(e.preventDefault(),submitInlineEdit()):e.key==="Escape"&&(e.preventDefault(),setInlineEdit(null),setInlineError(""),focusTreeRow(node.path))}}),inlineError&&jsx41("div",{className:"ce-inline-error",children:inlineError})]}),jsx41(HostTooltip,{content:"Cancel rename",children:jsx41("button",{type:"button",className:"ce-icon-btn ce-icon-btn--sm","aria-label":"Cancel rename",onClick:()=>{setInlineEdit(null),setInlineError(""),focusTreeRow(node.path)},children:jsx41(X,{size:12,"aria-hidden":"true"})})})]})}import{jsx as jsx42,jsxs as jsxs37}from"react/jsx-runtime";function FileTreeList(props){let{projectId,actions,visibleNodes,loadingDirs,expandingAll,needle,activeFilePath,focusedPath,effectiveFocusPath,selectedPaths,dropTargetDir,clipboard,inlineEdit,inlineDraft,inlineError,mutating,pinned,gitMap,dirtyDirs,treeDiagnostics,aiTouchedSet,rowRefs,inlineInputRef,selectionAnchorRef,dragPathsRef,handleTreeKeyDown,handleDropOnDir,openContextMenu,focusTreeRow,toggleFolder,handleExpandSubfolders,handleCollapseSubfolders,startInlineCreate,startInlineRename,submitInlineEdit,togglePin,setFilter,setFocusedPath,setSelectedPaths,setDropTargetDir,setInlineEdit,setInlineDraft,setInlineError,t}=props;return jsxs37("div",{className:"ce-list ce-tree",role:"tree","aria-label":"Workspace files","aria-multiselectable":"true","data-drop-target":dropTargetDir===""||void 0,onKeyDown:handleTreeKeyDown,onDragOver:e=>{if(e.target!==e.currentTarget)return;let sources=dragPathsRef.current;sources.length>0&&!canDropTreeNodes(sources,"")||(e.preventDefault(),e.dataTransfer.dropEffect=sources.length>0?"move":"copy",dropTargetDir!==""&&setDropTargetDir(""))},onDragLeave:e=>{e.target===e.currentTarget&&dropTargetDir===""&&setDropTargetDir(null)},onDrop:e=>{e.target===e.currentTarget&&handleDropOnDir(e,"")},onContextMenu:e=>{e.target===e.currentTarget&&openContextMenu(e,"",!0,!0)},children:[jsx42(InlineCreateRow,{parentDir:"",depth:0,inlineEdit,inlineDraft,inlineError,mutating,inlineInputRef,focusTreeRow,submitInlineEdit,setInlineEdit,setInlineDraft,setInlineError}),loadingDirs.has("")&&visibleNodes.length===0?jsx42("div",{className:"ce-loading-row",children:"Loading files..."}):needle&&visibleNodes.length===0?jsxs37("div",{className:"ce-empty",children:[jsx42("span",{children:"No loaded files match filter."}),jsx42("button",{type:"button",className:"ce-btn ce-empty-reset",onClick:()=>setFilter(""),children:"Clear filter"})]}):visibleNodes.map(node=>{let isRenaming=inlineEdit?.mode==="rename"&&inlineEdit.targetPath===node.path,isFocused=effectiveFocusPath===node.path,isActive=!node.isDirectory&&activeFilePath===node.path;return isRenaming?jsx42(InlineRenameRow,{node,inlineDraft,inlineError,mutating,inlineInputRef,focusTreeRow,submitInlineEdit,setInlineEdit,setInlineDraft,setInlineError},node.path):node.isDirectory?jsx42(DirectoryRow,{node,isFocused,visibleNodes,loadingDirs,expandingAll,focusedPath,selectedPaths,dropTargetDir,clipboard,inlineEdit,inlineDraft,inlineError,mutating,dirtyDirs,treeDiagnostics,rowRefs,inlineInputRef,selectionAnchorRef,dragPathsRef,handleDropOnDir,openContextMenu,focusTreeRow,toggleFolder,handleExpandSubfolders,handleCollapseSubfolders,startInlineCreate,startInlineRename,submitInlineEdit,setFocusedPath,setSelectedPaths,setDropTargetDir,setInlineEdit,setInlineDraft,setInlineError,t},node.path):jsx42(FileRow,{node,isActive,isFocused,projectId,actions,visibleNodes,focusedPath,selectedPaths,dropTargetDir,clipboard,mutating,pinned,gitMap,treeDiagnostics,aiTouchedSet,rowRefs,selectionAnchorRef,dragPathsRef,handleDropOnDir,openContextMenu,startInlineRename,togglePin,setFocusedPath,setSelectedPaths,setDropTargetDir,t},node.path)})]})}import{jsx as jsx43,jsxs as jsxs38}from"react/jsx-runtime";function PinnedFilesList({filteredPinned,aiTouchedFiles,needle,activeFilePath,setFilter,projectId,actions,gitMap:_gitMap,onTogglePin}){let{t}=usePluginI18n(),togglePin=filePath=>onTogglePin(filePath);return jsxs38("div",{className:"ce-list",children:[aiTouchedFiles.length>0&&jsxs38("div",{className:"ce-ai-group",children:[jsxs38("div",{className:"ce-section-header ce-section-header--compact",children:[jsx43("span",{className:"ce-section-title",children:t("explorer.aiModifiedHeader")}),jsx43(HostTooltip,{content:t("explorer.clearAiTouched"),children:jsx43("button",{type:"button",className:"ce-icon-btn ce-icon-btn--sm","aria-label":t("explorer.clearAiTouched"),onClick:()=>{actions.clearAiTouchedFiles(projectId)},children:jsx43(X,{size:11,"aria-hidden":"true"})})})]}),aiTouchedFiles.map(entry=>{let base=basename(entry.path),dir=getParentDir2(entry.path);return jsx43("div",{className:"ce-tree-row","data-active":activeFilePath===entry.path||void 0,children:jsx43(HostTooltip,{content:entry.path,children:jsxs38("button",{type:"button",className:"ce-tree-row-main",style:{paddingLeft:"10px"},onPointerDown:e=>prefetchOnPrimaryPointerDown(e,entry.path,projectId,actions),onClick:()=>actions.openFileSurface(entry.path,void 0,void 0,projectId),children:[jsx43(FileCodeCorner,{size:14,className:`ce-file-icon ${fileAccentClass(base)}`,"aria-hidden":"true"}),jsx43("span",{className:"ce-row-label",children:base}),dir&&jsx43("span",{className:"ce-pinned-dir",children:dir}),jsx43("span",{className:"ce-ai-badge",children:t("explorer.aiBadge")})]})})},entry.path)})]}),filteredPinned.length===0?jsxs38("div",{className:"ce-empty",children:[jsx43("span",{children:t(needle?"explorer.noPinnedFilter":"explorer.noPinned")}),needle&&jsx43("button",{type:"button",className:"ce-btn ce-empty-reset",onClick:()=>setFilter(""),children:t("explorer.clearFilter")})]}):filteredPinned.map(filePath=>{let base=basename(filePath),dir=getParentDir2(filePath);return jsxs38("div",{className:"ce-tree-row","data-active":activeFilePath===filePath||void 0,children:[jsx43(HostTooltip,{content:filePath,children:jsxs38("button",{type:"button",className:"ce-tree-row-main",style:{paddingLeft:"10px"},onPointerDown:e=>prefetchOnPrimaryPointerDown(e,filePath,projectId,actions),onClick:()=>actions.openFileSurface(filePath,void 0,void 0,projectId),children:[jsx43(FileCodeCorner,{size:14,className:`ce-file-icon ${fileAccentClass(base)}`,"aria-hidden":"true"}),jsx43("span",{className:"ce-row-label",children:base}),dir&&jsx43("span",{className:"ce-pinned-dir",children:dir})]})}),jsx43("span",{className:"ce-row-actions",children:jsx43(HostTooltip,{content:"Unpin",children:jsx43("button",{type:"button",className:"ce-icon-btn ce-icon-btn--sm","aria-label":`Unpin ${base}`,onClick:()=>togglePin(filePath),children:jsx43(X,{size:11,"aria-hidden":"true"})})})})]},filePath)})]})}import{useCallback as useCallback19}from"react";function useFileTreeClipboard(opts){let{projectId,sdk,actions,editorTabs,clipboard,mutating,dirCacheRef,refreshGenRef,dragPathsRef,selectionAnchorRef,fetchDir,refreshGit,focusTreeRow,setContextMenu,setClipboard,setSelectedPaths,setDropTargetDir,setExpanded,setPendingConfirm,setConfirmError,setMutating,t}=opts,requestBatchDelete=useCallback19(rawPaths=>{setContextMenu(null);let minimal=filterMinimalBatchTargets(rawPaths);if(minimal.length===0)return;let targets=minimal.map(targetPath=>{let parent=getParentDir2(targetPath),name=basename(targetPath),entry=(dirCacheRef.current[parent]??[]).find(e=>e.name===name),isDir=!!(entry&&(entry.isDirectory||entry.kind==="directory"));return{path:targetPath,isDirectory:isDir}}),dirtySet=new Set;for(let item of targets)for(let tab of editorTabs.findDirtyByPrefix(item.path))dirtySet.add(tab.path);setConfirmError(""),setPendingConfirm({kind:"delete-batch",targets,dirtyPaths:[...dirtySet]})},[dirCacheRef,editorTabs,setConfirmError,setContextMenu,setPendingConfirm]),performBatchDelete=useCallback19(async targets=>{if(targets.length===0)return;let gen=refreshGenRef.current;setMutating(!0),setConfirmError("");let parentsToRefresh=new Set,deletedCount=0;try{for(let target of targets){if(await sdk.worker.call("fs.delete",{path:target.path,recursive:target.isDirectory},{projectId}),refreshGenRef.current!==gen)return;deletedCount+=1,parentsToRefresh.add(getParentDir2(target.path)),editorTabs.closeByPrefix(target.path),actions.removePinnedByPrefix(projectId,target.path)}setSelectedPaths(new Set),selectionAnchorRef.current=null,setPendingConfirm(null),setConfirmError(""),sdk.ui.toast({message:t("explorer.toastBatchDeleted",{count:deletedCount}),tone:"info",durationMs:2e3})}catch(err){if(refreshGenRef.current!==gen)return;let message=err instanceof Error?err.message:String(err);setConfirmError(message),sdk.ui.toast({message,tone:"error",durationMs:3200})}finally{if(refreshGenRef.current===gen){if(deletedCount>0){for(let parent of parentsToRefresh)if(await fetchDir(parent),refreshGenRef.current!==gen)break;refreshGenRef.current===gen&&refreshGit()}refreshGenRef.current===gen&&setMutating(!1)}}},[actions,editorTabs,fetchDir,projectId,refreshGenRef,refreshGit,sdk,selectionAnchorRef,setConfirmError,setMutating,setPendingConfirm,setSelectedPaths,t]),handleDropOnDir=useCallback19(async(event,targetDir)=>{if(event.preventDefault(),event.stopPropagation(),setDropTargetDir(null),mutating)return;let cleanDest=normalizeTreePath(targetDir),internalSources=dragPathsRef.current;if(internalSources.length===0){let rawJson=event.dataTransfer.getData(TREE_DRAG_MIME);if(rawJson)try{let parsed=JSON.parse(rawJson);Array.isArray(parsed)&&(internalSources=parsed.filter(x=>typeof x=="string"))}catch{}}if(dragPathsRef.current=[],internalSources.length>0){if(!canDropTreeNodes(internalSources,cleanDest))return;let minimal=filterMinimalBatchTargets(internalSources).filter(src=>getParentDir2(src)!==cleanDest);if(minimal.length===0)return;let gen2=refreshGenRef.current;setMutating(!0);let dirsToRefresh=new Set([cleanDest]),movedCount=0;try{for(let src of minimal){let toPath=cleanDest?`${cleanDest}/${basename(src)}`:basename(src);if(await sdk.worker.call("fs.rename",{fromPath:src,toPath},{projectId}),refreshGenRef.current!==gen2)return;movedCount+=1,dirsToRefresh.add(getParentDir2(src)),editorTabs.renamePath(src,toPath),actions.renamePinnedPath(projectId,src,toPath)}setSelectedPaths(new Set),selectionAnchorRef.current=null,sdk.ui.toast({message:t("explorer.toastBatchMoved",{count:movedCount,dest:cleanDest||"/"}),tone:"info",durationMs:2e3})}catch(err){if(refreshGenRef.current!==gen2)return;sdk.ui.toast({message:err instanceof Error?err.message:String(err),tone:"error",durationMs:3200})}finally{if(refreshGenRef.current===gen2){if(movedCount>0){cleanDest&&setExpanded(prev=>{let next=new Set(prev);return next.add(cleanDest),next});for(let dir of dirsToRefresh)if(await fetchDir(dir),refreshGenRef.current!==gen2)break;refreshGenRef.current===gen2&&refreshGit()}refreshGenRef.current===gen2&&setMutating(!1)}}return}let droppedFiles=Array.from(event.dataTransfer.files??[]);if(droppedFiles.length===0)return;let gen=refreshGenRef.current;setMutating(!0);let uploaded=0,skipped=0,decoder=new TextDecoder("utf-8",{fatal:!0});try{for(let file of droppedFiles){if(!file.name||file.size>2097152){skipped+=1;continue}let validation=validateEntryName(file.name);if(!validation.ok){skipped+=1;continue}let content;try{let buf=await file.arrayBuffer();content=decoder.decode(buf)}catch{skipped+=1;continue}if(content.includes("\0")){skipped+=1;continue}let destPath=cleanDest?`${cleanDest}/${validation.name}`:validation.name;try{if(await sdk.worker.call("fs.createFile",{path:destPath,content},{projectId}),refreshGenRef.current!==gen)return;uploaded+=1}catch{skipped+=1}}}finally{refreshGenRef.current===gen&&(uploaded>0&&(cleanDest&&setExpanded(prev=>{let next=new Set(prev);return next.add(cleanDest),next}),await fetchDir(cleanDest),refreshGenRef.current===gen&&(refreshGit(),sdk.ui.toast({message:t("explorer.toastUploadedFiles",{count:uploaded,dest:cleanDest||"/"}),tone:"info",durationMs:2200}))),skipped>0&&refreshGenRef.current===gen&&sdk.ui.toast({message:t("explorer.toastUploadSkipped",{count:skipped}),tone:"warning",durationMs:2800}),setMutating(!1))}},[actions,dragPathsRef,editorTabs,fetchDir,mutating,projectId,refreshGenRef,refreshGit,sdk,selectionAnchorRef,setDropTargetDir,setExpanded,setMutating,setSelectedPaths,t]),handleCut=useCallback19((targetPath,isDirectory)=>{let clean=normalizeTreePath(targetPath);clean&&(setClipboard({path:clean,mode:"cut",isDirectory}),setContextMenu(null),sdk.ui.toast({message:t("explorer.toastCut",{name:basename(clean)}),tone:"info",durationMs:1800}))},[sdk,setClipboard,setContextMenu,t]),handleCopy=useCallback19((targetPath,isDirectory)=>{let clean=normalizeTreePath(targetPath);clean&&(setClipboard({path:clean,mode:"copy",isDirectory}),setContextMenu(null),sdk.ui.toast({message:t("explorer.toastCopied",{name:basename(clean)}),tone:"info",durationMs:1400}))},[sdk,setClipboard,setContextMenu,t]),resolveUniqueDestPath=useCallback19(async(destDir,sourceName,isDirectory,allowOriginal)=>{let listing=await sdk.worker.call("fs.listDir",{dir:destDir},{projectId}),existingNames=new Set((Array.isArray(listing?.entries)?listing.entries:[]).map(entry=>entry.name)),finalName=allowOriginal&&!existingNames.has(sourceName)?sourceName:buildDuplicateName(sourceName,existingNames,isDirectory);return destDir?`${destDir}/${finalName}`:finalName},[projectId,sdk]),handlePaste=useCallback19(async(targetPath,isDirectory)=>{setContextMenu(null);let destDir=resolvePasteDestinationDir(targetPath,isDirectory);if(!clipboard||!canPasteIntoTarget(clipboard,destDir)||mutating)return;let gen=refreshGenRef.current;setMutating(!0);try{let sourceName=basename(clipboard.path),destPath=await resolveUniqueDestPath(destDir,sourceName,clipboard.isDirectory,!0);if(refreshGenRef.current!==gen)return;if(clipboard.mode==="cut"){if(await sdk.worker.call("fs.rename",{fromPath:clipboard.path,toPath:destPath},{projectId}),refreshGenRef.current!==gen)return;editorTabs.renamePath(clipboard.path,destPath),actions.renamePinnedPath(projectId,clipboard.path,destPath);let sourceParent=getParentDir2(clipboard.path);if(setClipboard(null),await Promise.all([fetchDir(sourceParent),fetchDir(destDir),refreshGit()]),refreshGenRef.current!==gen)return;sdk.ui.toast({message:t("explorer.toastMoved",{path:destPath}),tone:"success",durationMs:2e3})}else{if(await sdk.worker.call("fs.copy",{fromPath:clipboard.path,toPath:destPath},{projectId}),refreshGenRef.current!==gen||(await Promise.all([fetchDir(destDir),refreshGit()]),refreshGenRef.current!==gen))return;sdk.ui.toast({message:t("explorer.toastPasted",{name:basename(destPath)}),tone:"success",durationMs:2e3})}destDir&&setExpanded(prev=>{let next=new Set(prev);return next.add(destDir),next}),focusTreeRow(destPath)}catch(err){if(refreshGenRef.current!==gen)return;sdk.ui.toast({message:err instanceof Error?err.message:"Paste failed.",tone:"error",durationMs:2800})}finally{refreshGenRef.current===gen&&setMutating(!1)}},[actions,clipboard,editorTabs,focusTreeRow,fetchDir,refreshGenRef,refreshGit,mutating,projectId,resolveUniqueDestPath,sdk,setClipboard,setContextMenu,setExpanded,setMutating,t]),handleDuplicate=useCallback19(async(targetPath,isDirectory)=>{setContextMenu(null);let clean=normalizeTreePath(targetPath);if(!clean||mutating)return;let gen=refreshGenRef.current;setMutating(!0);try{let parentDir=getParentDir2(clean),destPath=await resolveUniqueDestPath(parentDir,basename(clean),isDirectory,!1);if(refreshGenRef.current!==gen||(await sdk.worker.call("fs.copy",{fromPath:clean,toPath:destPath},{projectId}),refreshGenRef.current!==gen)||(await Promise.all([fetchDir(parentDir),refreshGit()]),refreshGenRef.current!==gen))return;sdk.ui.toast({message:t("explorer.toastDuplicated",{name:basename(destPath)}),tone:"success",durationMs:2e3}),focusTreeRow(destPath),isDirectory||actions.openFileSurface(destPath,void 0,void 0,projectId)}catch(err){if(refreshGenRef.current!==gen)return;sdk.ui.toast({message:err instanceof Error?err.message:"Duplicate failed.",tone:"error",durationMs:2800})}finally{refreshGenRef.current===gen&&setMutating(!1)}},[actions,focusTreeRow,fetchDir,refreshGenRef,refreshGit,mutating,projectId,resolveUniqueDestPath,sdk,setContextMenu,setMutating,t]);return{requestBatchDelete,performBatchDelete,handleDropOnDir,handleCut,handleCopy,handlePaste,handleDuplicate}}import{useCallback as useCallback20,useEffect as useEffect26}from"react";function useFileTreeContextActions(opts){let{projectId,sdk,actions,workspaceSearch,compareModal,compareReqSeqRef,compareCloseBtnRef,lastTriggerPathRef,focusTreeRow,setContextMenu,setCompareModal,locale,t}=opts,handleBatchAddToChat=useCallback20(async paths=>{setContextMenu(null);let minimal=filterMinimalBatchTargets(paths).map(p=>normalizeTreePath(p)).filter(p=>p.length>0);if(minimal.length===0||!sdk.workbench?.chat?.insertToComposer)return;let result=await sdk.workbench.chat.insertToComposer({contextPaths:minimal,focus:!0});result.ok?sdk.ui.toast({message:t("explorer.toastBatchAddedToChat",{count:minimal.length}),tone:"info",durationMs:1800}):sdk.ui.toast({message:result.message||"Unable to add paths to chat.",tone:"error",durationMs:2400})},[sdk,setContextMenu,t]),handleAskAiPrompt=useCallback20(async(paths,kind)=>{setContextMenu(null);let minimal=filterMinimalBatchTargets(paths).map(p=>normalizeTreePath(p)).filter(p=>p.length>0);if(minimal.length===0||!sdk.workbench?.chat?.insertToComposer)return;let promptText=buildBatchChatPromptInstruction(kind,locale),result=await sdk.workbench.chat.insertToComposer({contextPaths:minimal,text:promptText,mode:"append",focus:!0});result.ok?sdk.ui.toast({message:t("explorer.toastAiPromptInserted"),tone:"info",durationMs:1800}):sdk.ui.toast({message:result.message||"Unable to insert prompt into chat.",tone:"error",durationMs:2400})},[locale,sdk,setContextMenu,t]),handleRunTestInTerminal=useCallback20(async targetPath=>{setContextMenu(null);let command=buildRunTestCommand(targetPath);if(!command)return;if(!sdk.workbench?.terminal?.isAvailable()){sdk.ui.toast({message:t("explorer.toastTerminalUnavailable"),tone:"info",durationMs:2400});return}let result=await sdk.workbench.terminal.runInTab({command,title:`Test: ${basename(targetPath)}`,reuseByTitle:!0,focus:!0});result.ok?sdk.ui.toast({message:t("explorer.toastTestStarted",{name:basename(targetPath)}),tone:"info",durationMs:1800}):sdk.ui.toast({message:result.message||t("explorer.toastTerminalUnavailable"),tone:"error",durationMs:2800})},[sdk,setContextMenu,t]),handleOpenCompare=useCallback20(async(leftPath,rightPath)=>{setContextMenu(null);let seq=++compareReqSeqRef.current;setCompareModal({leftPath,rightPath,loading:!0,diff:"",additions:0,deletions:0,identical:!1,error:""});try{let[leftRes,rightRes]=await Promise.all([sdk.worker.call("fs.readFile",{path:leftPath},{projectId}),sdk.worker.call("fs.readFile",{path:rightPath},{projectId})]);if(compareReqSeqRef.current!==seq)return;let leftContent=typeof leftRes?.content=="string"?leftRes.content:"",rightContent=typeof rightRes?.content=="string"?rightRes.content:"",computed=buildUnifiedFileDiff(leftPath,leftContent,rightPath,rightContent);setCompareModal({leftPath,rightPath,loading:!1,diff:computed.diff,additions:computed.additions,deletions:computed.deletions,identical:computed.identical,error:""})}catch(err){if(compareReqSeqRef.current!==seq)return;let message=err instanceof Error?err.message:String(err);setCompareModal({leftPath,rightPath,loading:!1,diff:"",additions:0,deletions:0,identical:!1,error:message})}},[compareReqSeqRef,projectId,sdk,setCompareModal,setContextMenu]),isCompareModalOpen=!!compareModal;useEffect26(()=>{if(!isCompareModalOpen)return;let rafId=window.requestAnimationFrame(()=>{compareCloseBtnRef.current?.focus()}),onKeyDown=event=>{event.key==="Escape"&&(event.stopPropagation(),setCompareModal(null),lastTriggerPathRef.current&&focusTreeRow(lastTriggerPathRef.current))};return document.addEventListener("keydown",onKeyDown),()=>{window.cancelAnimationFrame(rafId),document.removeEventListener("keydown",onKeyDown)}},[compareCloseBtnRef,focusTreeRow,isCompareModalOpen,lastTriggerPathRef,setCompareModal]);let handleFindInFolder=useCallback20(dirPath=>{workspaceSearch.setIncludePattern(buildFolderIncludeGlob(dirPath)),actions.openSearchSurface(),setContextMenu(null)},[actions,setContextMenu,workspaceSearch]),handleRevealInFileManager=useCallback20(async targetPath=>{setContextMenu(null);try{await sdk.worker.call("fs.reveal",{path:targetPath},{projectId})}catch(err){let message=err instanceof Error?err.message:t("explorer.toastRevealFailed");sdk.ui.toast({message:message||t("explorer.toastRevealFailed"),tone:"error",durationMs:2800})}},[projectId,sdk,setContextMenu,t]),handleOpenInTerminal=useCallback20(async(targetPath,isDirectory)=>{if(setContextMenu(null),!sdk.workbench?.terminal?.isAvailable()){sdk.ui.toast({message:t("explorer.toastTerminalUnavailable"),tone:"info",durationMs:2400});return}let cwdRelative=resolvePasteDestinationDir(targetPath,isDirectory),result=await sdk.workbench.terminal.runInTab({command:"pwd",cwdRelative:cwdRelative||void 0,title:cwdRelative?basename(cwdRelative):"Terminal",focus:!0});result.ok||sdk.ui.toast({message:result.message||t("explorer.toastTerminalUnavailable"),tone:"error",durationMs:2800})},[sdk,setContextMenu,t]),handleAddToChat=useCallback20(async(targetPath,_isDirectory)=>{setContextMenu(null);let cleanPath=normalizeTreePath(targetPath);if(!cleanPath||!sdk.workbench?.chat?.insertToComposer)return;let result=await sdk.workbench.chat.insertToComposer({contextPaths:[cleanPath],focus:!0});result.ok?sdk.ui.toast({message:t("explorer.toastAddedToChat",{name:basename(targetPath)}),tone:"info",durationMs:1600}):sdk.ui.toast({message:result.message||"Unable to add path to chat.",tone:"error",durationMs:2400})},[sdk,setContextMenu,t]);return{handleBatchAddToChat,handleAskAiPrompt,handleRunTestInTerminal,handleOpenCompare,handleFindInFolder,handleRevealInFileManager,handleOpenInTerminal,handleAddToChat}}import{useCallback as useCallback21,useEffect as useEffect27,useLayoutEffect as useLayoutEffect4}from"react";function useFileTreeContextMenuState({contextMenu,setContextMenu,contextMenuRef,rowRefs,lastTriggerPathRef,selectionAnchorRef,setFocusedPath,setSelectedPaths,focusTreeRow}){return useLayoutEffect4(()=>{if(!contextMenu||!contextMenuRef.current||typeof window>"u")return;let el=contextMenuRef.current;el.style.maxHeight=`${Math.max(120,window.innerHeight-16)}px`;let rect=el.getBoundingClientRect(),maxX=Math.max(8,window.innerWidth-rect.width-8),maxY=Math.max(8,window.innerHeight-rect.height-8),clampedX=Math.max(8,Math.min(contextMenu.x,maxX)),clampedY=Math.max(8,Math.min(contextMenu.y,maxY));el.style.left=`${clampedX}px`,el.style.top=`${clampedY}px`},[contextMenu,contextMenuRef]),useEffect27(()=>{if(!contextMenu)return;let rafId=window.requestAnimationFrame(()=>{contextMenuRef.current?.querySelector('[role="menuitem"]')?.focus({preventScroll:!0})}),closeMenu=restoreFocus=>{setContextMenu(null),restoreFocus&&lastTriggerPathRef.current&&focusTreeRow(lastTriggerPathRef.current)},onPointerDown=event=>{contextMenuRef.current&&!contextMenuRef.current.contains(event.target)&&closeMenu(!1)},onKeyDown=event=>{if(event.key==="Escape"){event.stopPropagation(),closeMenu(!0);return}if(event.key==="ArrowDown"||event.key==="ArrowUp"||event.key==="Home"||event.key==="End"){let items=Array.from(contextMenuRef.current?.querySelectorAll('[role="menuitem"]:not([disabled])')??[]);if(items.length===0)return;event.preventDefault(),event.stopPropagation();let activeIdx=items.indexOf(document.activeElement),nextIdx=0;event.key==="Home"?nextIdx=0:event.key==="End"?nextIdx=items.length-1:event.key==="ArrowDown"?nextIdx=activeIdx<0?0:(activeIdx+1)%items.length:nextIdx=activeIdx<=0?items.length-1:activeIdx-1,items[nextIdx]?.focus({preventScroll:!0})}},onViewportChange=()=>closeMenu(!1),onScroll=event=>{let target=event.target;if(!(target instanceof Node&&contextMenuRef.current?.contains(target))){if(target instanceof HTMLElement&&contextMenu.targetPath){let rowEl=rowRefs.current.get(contextMenu.targetPath);if(rowEl&&!target.contains(rowEl))return}closeMenu(!1)}};return document.addEventListener("mousedown",onPointerDown),document.addEventListener("keydown",onKeyDown),window.addEventListener("resize",onViewportChange),window.addEventListener("scroll",onScroll,!0),()=>{window.cancelAnimationFrame(rafId),document.removeEventListener("mousedown",onPointerDown),document.removeEventListener("keydown",onKeyDown),window.removeEventListener("resize",onViewportChange),window.removeEventListener("scroll",onScroll,!0)}},[contextMenu,contextMenuRef,focusTreeRow,lastTriggerPathRef,rowRefs,setContextMenu]),{openContextMenu:useCallback21((event,targetPath,isDirectory,isRoot=!1)=>{event.preventDefault(),event.stopPropagation(),!isRoot&&targetPath?(setFocusedPath(targetPath),lastTriggerPathRef.current=targetPath,setSelectedPaths(prev=>prev.has(targetPath)&&prev.size>1?prev:(selectionAnchorRef.current=targetPath,new Set([targetPath])))):isRoot&&setSelectedPaths(new Set);let menuWidth=232,menuHeight=isRoot?260:isDirectory?460:560,x=Math.max(8,Math.min(event.clientX,(typeof window<"u"?window.innerWidth:1024)-menuWidth-8)),y=Math.max(8,Math.min(event.clientY,(typeof window<"u"?window.innerHeight:768)-menuHeight-8));setContextMenu({x,y,targetPath,isDirectory,isRoot})},[lastTriggerPathRef,selectionAnchorRef,setContextMenu,setFocusedPath,setSelectedPaths])}}import{useCallback as useCallback22}from"react";function useFileTreeCrud(opts){let{projectId,sdk,actions,editorTabs,focusedPath,activeFilePath,visibleNodeByPath,dirCacheRef,refreshGenRef,lastTriggerPathRef,inlineEdit,inlineDraft,mutating,fetchDir,expandFolder,refreshGit,focusTreeRow,setTab,setExpanded,setDirCache,setContextMenu,setInlineEdit,setInlineDraft,setInlineError,setPendingConfirm,setConfirmError,setMutating,setFocusedPath,t}=opts,resolveCreationTargetDir=useCallback22(()=>{let anchor=focusedPath||activeFilePath;if(!anchor)return"";let node=visibleNodeByPath.get(anchor);return node?node.isDirectory?node.path:node.parentPath:getParentDir2(anchor)},[activeFilePath,focusedPath,visibleNodeByPath]),startInlineCreate=useCallback22(async(mode,explicitParentDir)=>{let parentDir=explicitParentDir!==void 0?explicitParentDir:resolveCreationTargetDir();setTab("files"),setContextMenu(null),setInlineError(""),setInlineDraft(""),parentDir?await expandFolder(parentDir):dirCacheRef.current[""]||await fetchDir(""),setInlineEdit({mode,parentDir})},[dirCacheRef,expandFolder,fetchDir,resolveCreationTargetDir,setContextMenu,setInlineDraft,setInlineEdit,setInlineError,setTab]),startInlineRename=useCallback22((targetPath,isDirectory)=>{setContextMenu(null),setInlineError("");let originalName=basename(targetPath);setInlineDraft(originalName),setInlineEdit({mode:"rename",targetPath,isDirectory,originalName})},[setContextMenu,setInlineDraft,setInlineEdit,setInlineError]),requestDelete=useCallback22((targetPath,isDirectory)=>{setContextMenu(null),setInlineEdit(null),lastTriggerPathRef.current=targetPath;let dirtyTabs=editorTabs.findDirtyByPrefix(targetPath);setConfirmError(""),setPendingConfirm({kind:"delete",targetPath,isDirectory,dirtyPaths:dirtyTabs.map(t2=>t2.path)})},[editorTabs,lastTriggerPathRef,setConfirmError,setContextMenu,setInlineEdit,setPendingConfirm]),performRename=useCallback22(async(fromPath,toPath,isDirectory,fromConfirmDialog=!1)=>{let gen=refreshGenRef.current;setMutating(!0);try{if(await sdk.worker.call("fs.rename",{fromPath,toPath},{projectId}),refreshGenRef.current!==gen)return;editorTabs.renamePath(fromPath,toPath),actions.renamePinnedPath(projectId,fromPath,toPath);let parentDir=getParentDir2(fromPath),prefix=`${fromPath}/`;if(setExpanded(prev=>{let next=new Set;for(let dir of prev)dir===fromPath?next.add(toPath):dir.startsWith(prefix)?next.add(`${toPath}/${dir.slice(prefix.length)}`):next.add(dir);return next}),setDirCache(prev=>{let next={};for(let[key,val]of Object.entries(prev))key===fromPath?next[toPath]=val:key.startsWith(prefix)?next[`${toPath}/${key.slice(prefix.length)}`]=val:next[key]=val;return next}),await fetchDir(parentDir),refreshGenRef.current!==gen)return;isDirectory&&fetchDir(toPath),refreshGit(),setInlineEdit(null),setPendingConfirm(null),setConfirmError(""),focusTreeRow(toPath),sdk.ui.toast({message:t("explorer.toastRenamed",{name:basename(toPath)}),tone:"info",durationMs:1800})}catch(err){if(refreshGenRef.current!==gen)return;let message=err instanceof Error?err.message:String(err);fromConfirmDialog?setConfirmError(message):setInlineError(message),sdk.ui.toast({message,tone:"error",durationMs:3200})}finally{refreshGenRef.current===gen&&setMutating(!1)}},[actions,editorTabs,fetchDir,focusTreeRow,projectId,refreshGenRef,refreshGit,sdk,setConfirmError,setDirCache,setExpanded,setInlineEdit,setInlineError,setMutating,setPendingConfirm,t]),performDelete=useCallback22(async(targetPath,isDirectory)=>{let gen=refreshGenRef.current;setMutating(!0);try{if(await sdk.worker.call("fs.delete",{path:targetPath,recursive:isDirectory},{projectId}),refreshGenRef.current!==gen)return;editorTabs.closeByPrefix(targetPath),actions.removePinnedByPrefix(projectId,targetPath);let parentDir=getParentDir2(targetPath),prefix=`${targetPath}/`;if(setExpanded(prev=>{let next=new Set;for(let dir of prev)dir!==targetPath&&!dir.startsWith(prefix)&&next.add(dir);return next}),setDirCache(prev=>{let next={};for(let[key,val]of Object.entries(prev))key!==targetPath&&!key.startsWith(prefix)&&(next[key]=val);return next}),await fetchDir(parentDir),refreshGenRef.current!==gen)return;refreshGit(),setPendingConfirm(null),setConfirmError(""),parentDir?focusTreeRow(parentDir):setFocusedPath(null),sdk.ui.toast({message:t("explorer.toastDeleted",{name:basename(targetPath)}),tone:"info",durationMs:1800})}catch(err){if(refreshGenRef.current!==gen)return;let message=err instanceof Error?err.message:String(err);setConfirmError(message),sdk.ui.toast({message,tone:"error",durationMs:3200})}finally{refreshGenRef.current===gen&&setMutating(!1)}},[actions,editorTabs,fetchDir,focusTreeRow,projectId,refreshGenRef,refreshGit,sdk,setConfirmError,setDirCache,setExpanded,setFocusedPath,setMutating,setPendingConfirm,t]),submitInlineEdit=useCallback22(async()=>{if(!inlineEdit||mutating)return;let validation=validateEntryName(inlineDraft);if(!validation.ok){setInlineError(validation.error);return}if(inlineEdit.mode==="rename"){if(validation.name===inlineEdit.originalName){setInlineEdit(null),focusTreeRow(inlineEdit.targetPath);return}let parentDir=getParentDir2(inlineEdit.targetPath),toPath=parentDir?`${parentDir}/${validation.name}`:validation.name,dirtyTabs=editorTabs.findDirtyByPrefix(inlineEdit.targetPath);if(dirtyTabs.length>0){setInlineEdit(null),lastTriggerPathRef.current=inlineEdit.targetPath,setConfirmError(""),setPendingConfirm({kind:"rename-dirty",fromPath:inlineEdit.targetPath,toPath,isDirectory:inlineEdit.isDirectory,dirtyPaths:dirtyTabs.map(t2=>t2.path)});return}await performRename(inlineEdit.targetPath,toPath,inlineEdit.isDirectory);return}let targetPath=inlineEdit.parentDir?`${inlineEdit.parentDir}/${validation.name}`:validation.name,gen=refreshGenRef.current;setMutating(!0);try{if(inlineEdit.mode==="create-file"){let res=await sdk.worker.call("fs.createFile",{path:targetPath,content:""},{projectId});if(refreshGenRef.current!==gen||(await fetchDir(inlineEdit.parentDir),refreshGenRef.current!==gen))return;refreshGit(),setInlineEdit(null),focusTreeRow(res.path),actions.openFileSurface(res.path,void 0,void 0,projectId),sdk.ui.toast({message:`Created ${basename(res.path)}`,tone:"info",durationMs:1800})}else{let res=await sdk.worker.call("fs.createDir",{path:targetPath},{projectId});if(refreshGenRef.current!==gen||(await fetchDir(inlineEdit.parentDir),refreshGenRef.current!==gen)||(await expandFolder(res.path),refreshGenRef.current!==gen))return;refreshGit(),setInlineEdit(null),focusTreeRow(res.path),sdk.ui.toast({message:`Created folder ${basename(res.path)}`,tone:"info",durationMs:1800})}}catch(err){if(refreshGenRef.current!==gen)return;let message=err instanceof Error?err.message:String(err);setInlineError(message)}finally{refreshGenRef.current===gen&&setMutating(!1)}},[actions,editorTabs,expandFolder,fetchDir,focusTreeRow,inlineDraft,inlineEdit,lastTriggerPathRef,mutating,performRename,projectId,refreshGenRef,refreshGit,sdk,setConfirmError,setInlineEdit,setInlineError,setMutating,setPendingConfirm]);return{resolveCreationTargetDir,startInlineCreate,startInlineRename,requestDelete,performRename,performDelete,submitInlineEdit}}import{useCallback as useCallback23,useEffect as useEffect28,useRef as useRef23,useState as useState24}from"react";function mergeExpandedDirTree(prevCache,prevExpanded,response){let nextCache={...prevCache},nextExpanded=new Set(prevExpanded);if(nextExpanded.add(""),response?.dirs&&typeof response.dirs=="object")for(let[rawDir,entries]of Object.entries(response.dirs)){let cleanDir=normalizeTreePath(rawDir);Array.isArray(entries)&&(nextCache[cleanDir]=entries)}if(typeof response?.dir=="string"&&response.dir.trim()){let cleanRoot=normalizeTreePath(response.dir);if(cleanRoot){let parts=cleanRoot.split("/"),acc="";for(let part of parts)acc=acc?`${acc}/${part}`:part,nextExpanded.add(acc)}}if(Array.isArray(response?.expandedPaths))for(let rawPath of response.expandedPaths)typeof rawPath=="string"&&nextExpanded.add(normalizeTreePath(rawPath));return{dirCache:nextCache,expanded:nextExpanded}}function collapseSubfoldersInSet(prevExpanded,dirPath){let clean=normalizeTreePath(dirPath),next=new Set;for(let item of prevExpanded){if(clean){if(item===clean||item.startsWith(`${clean}/`))continue}else if(item!=="")continue;next.add(item)}return next.add(""),next}async function runExpandAllFolders(options){let{refreshGenRef,expandAllGenRef,getDirCache,getExpanded,setDirCache,setExpanded,setError,setExpandingAll,fetchDirTree,toast,t}=options,gen=refreshGenRef.current,expandGen=expandAllGenRef.current+1;expandAllGenRef.current=expandGen,setExpandingAll(!0);try{let res=await fetchDirTree();if(refreshGenRef.current!==gen||expandAllGenRef.current!==expandGen)return;let merged=mergeExpandedDirTree(getDirCache(),getExpanded(),res);if(setDirCache(merged.dirCache),setExpanded(merged.expanded),setError(""),res?.truncated){let count=res.dirCount??res.expandedPaths?.length??0;toast({message:t("explorer.expandAllTruncated",{count}),tone:"info",durationMs:3200})}}catch(err){refreshGenRef.current===gen&&expandAllGenRef.current===expandGen&&setError(err instanceof Error?err.message:String(err))}finally{refreshGenRef.current===gen&&expandAllGenRef.current===expandGen&&setExpandingAll(!1)}}function useFileTreeData({projectId,sdk,onResetOverlays,onResetFocus,onCloseContextMenu,t}){let[dirCache,setDirCache]=useState24({}),[expanded,setExpanded]=useState24(()=>new Set([""])),[loadingDirs,setLoadingDirs]=useState24(()=>new Set),[expandingAll,setExpandingAll]=useState24(!1),[gitFiles,setGitFiles]=useState24([]),[error,setError]=useState24(""),refreshGenRef=useRef23(0),expandAllGenRef=useRef23(0),expandedRef=useRef23(expanded);expandedRef.current=expanded;let dirCacheRef=useRef23(dirCache);dirCacheRef.current=dirCache;let fetchDir=useCallback23(async dirPath=>{let gen=refreshGenRef.current;setLoadingDirs(prev=>new Set(prev).add(dirPath));try{let res=await sdk.worker.call("fs.listDir",{dir:dirPath},{projectId});if(refreshGenRef.current!==gen)return[];let entries=Array.isArray(res?.entries)?res.entries:[];return setDirCache(prev=>({...prev,[dirPath]:entries})),setError(""),entries}catch(err){return refreshGenRef.current===gen&&setError(err instanceof Error?err.message:String(err)),[]}finally{refreshGenRef.current===gen&&setLoadingDirs(prev=>{let next=new Set(prev);return next.delete(dirPath),next})}},[projectId,sdk]),refreshGit=useCallback23(async()=>{let gen=refreshGenRef.current;try{let status=await sdk.worker.call("git.status",{},{projectId});if(refreshGenRef.current!==gen)return;setGitFiles(Array.isArray(status?.files)?status.files:[])}catch{refreshGenRef.current===gen&&setGitFiles([])}},[projectId,sdk]),refreshAll=useCallback23(()=>{refreshGenRef.current+=1,expandAllGenRef.current+=1,setDirCache({}),setGitFiles([]),setError(""),setLoadingDirs(new Set),setExpandingAll(!1),setExpanded(new Set([""])),onResetOverlays(),fetchDir(""),refreshGit()},[fetchDir,onResetOverlays,refreshGit]);useEffect28(()=>{refreshAll();let unsubEvent=null,alive=!0;return sdk.worker.onEvent(evt=>{evt?.event==="run.completed"&&refreshGit()},{projectId}).then(fn=>{alive?unsubEvent=fn:fn?.()}).catch(()=>{}),()=>{alive=!1,unsubEvent?.()}},[projectId,refreshAll,refreshGit,sdk]);let toggleFolder=useCallback23(dirPath=>{setExpanded(prev=>{let next=new Set(prev);return next.has(dirPath)?next.delete(dirPath):(next.add(dirPath),dirCacheRef.current[dirPath]||fetchDir(dirPath)),next})},[fetchDir]),expandFolder=useCallback23(async dirPath=>{setExpanded(prev=>{if(prev.has(dirPath))return prev;let next=new Set(prev);return next.add(dirPath),next}),dirCacheRef.current[dirPath]||await fetchDir(dirPath)},[fetchDir]),collapseFolder=useCallback23(dirPath=>{setExpanded(prev=>{if(!prev.has(dirPath))return prev;let next=new Set(prev);return next.delete(dirPath),next})},[]),handleCollapseSubfolders=useCallback23(dirPath=>{expandAllGenRef.current+=1,setExpandingAll(!1),onCloseContextMenu(),setExpanded(prev=>collapseSubfoldersInSet(prev,dirPath))},[onCloseContextMenu]),handleRefreshFolder=useCallback23(dirPath=>{onCloseContextMenu(),Promise.all([fetchDir(normalizeTreePath(dirPath)),refreshGit()])},[fetchDir,onCloseContextMenu,refreshGit]),handleExpandSubfolders=useCallback23(async dirPath=>{let clean=normalizeTreePath(dirPath);onCloseContextMenu(),await runExpandAllFolders({refreshGenRef,expandAllGenRef,getDirCache:()=>dirCacheRef.current,getExpanded:()=>expandedRef.current,setDirCache,setExpanded,setError,setExpandingAll,fetchDirTree:()=>sdk.worker.call("fs.listDirTree",{dir:clean},{projectId}),toast:opts=>{sdk.ui.toast(opts)},t})},[onCloseContextMenu,projectId,sdk,t]),handleExpandAll=useCallback23(async()=>{await handleExpandSubfolders("")},[handleExpandSubfolders]),handleCollapseAll=useCallback23(()=>{expandAllGenRef.current+=1,setExpandingAll(!1),setExpanded(new Set([""])),onResetFocus()},[onResetFocus]);return{dirCache,setDirCache,dirCacheRef,expanded,setExpanded,loadingDirs,expandingAll,gitFiles,error,refreshGenRef,fetchDir,refreshGit,refreshAll,toggleFolder,expandFolder,collapseFolder,handleExpandSubfolders,handleCollapseSubfolders,handleRefreshFolder,handleExpandAll,handleCollapseAll}}import{useCallback as useCallback24}from"react";function useFileTreeKeyboard({projectId,actions,visibleNodes,visibleNodeByPath,focusedPath,clipboard,inlineEdit,pendingConfirm,contextMenu,focusTreeRow,expandFolder,collapseFolder,toggleFolder,startInlineRename,requestDelete,handleCut,handleCopy,handlePaste}){return useCallback24(event=>{if(inlineEdit||pendingConfirm||contextMenu||event.target?.tagName==="INPUT")return;if((event.metaKey||event.ctrlKey)&&!event.altKey&&!event.shiftKey&&focusedPath){let lowerKey=event.key.toLowerCase(),focusedNode=visibleNodeByPath.get(focusedPath);if(focusedNode&&lowerKey==="x"){event.preventDefault(),handleCut(focusedNode.path,focusedNode.isDirectory);return}if(focusedNode&&lowerKey==="c"){event.preventDefault(),handleCopy(focusedNode.path,focusedNode.isDirectory);return}if(focusedNode&&lowerKey==="v"){let destDir=resolvePasteDestinationDir(focusedNode.path,focusedNode.isDirectory);canPasteIntoTarget(clipboard,destDir)&&(event.preventDefault(),handlePaste(focusedNode.path,focusedNode.isDirectory));return}}let action=resolveTreeKeyAction(visibleNodes,focusedPath,event.key);if(action.type!=="noop"){if(event.preventDefault(),action.type==="focus")focusTreeRow(action.path);else if(action.type==="expand")expandFolder(action.path);else if(action.type==="collapse")collapseFolder(action.path);else if(action.type==="toggle")toggleFolder(action.path);else if(action.type==="open")actions.openFileSurface(action.path,void 0,void 0,projectId);else if(action.type==="rename"){let node=visibleNodeByPath.get(action.path);node&&startInlineRename(node.path,node.isDirectory)}else if(action.type==="delete"){let node=visibleNodeByPath.get(action.path);node&&requestDelete(node.path,node.isDirectory)}}},[actions,clipboard,collapseFolder,contextMenu,expandFolder,focusTreeRow,focusedPath,handleCopy,handleCut,handlePaste,inlineEdit,pendingConfirm,projectId,requestDelete,startInlineRename,toggleFolder,visibleNodeByPath,visibleNodes])}import{useCallback as useCallback26,useEffect as useEffect30,useMemo as useMemo15,useRef as useRef25,useState as useState26}from"react";import{jsx as jsx44,jsxs as jsxs39}from"react/jsx-runtime";function OutlineFilterBar({filterInputRef,filter,structureOnly,safeActiveIndex,onFilterChange,onKeyDown,onToggleStructureOnly,t}){return jsx44("div",{className:"ce-outline-filter-wrap",children:jsxs39("div",{className:"ce-outline-filter-shell",children:[jsx44(Search,{size:12,className:"ce-outline-filter-icon","aria-hidden":"true"}),jsx44("input",{ref:filterInputRef,type:"text",className:"ce-outline-filter",value:filter,onChange:e=>onFilterChange(e.target.value),onKeyDown,placeholder:t("outline.filterPlaceholder"),"aria-label":t("outline.filterAria"),"aria-activedescendant":safeActiveIndex>=0?`ce-outline-opt-${safeActiveIndex}`:void 0,spellCheck:!1}),filter.length>0&&jsx44(HostTooltip,{content:t("outline.clearFilter"),children:jsx44("button",{type:"button",className:"ce-outline-filter-clear","aria-label":t("outline.clearFilter"),onClick:()=>{onFilterChange(""),filterInputRef.current?.focus()},children:jsx44(X,{size:11,"aria-hidden":"true"})})}),jsx44(HostTooltip,{content:t(structureOnly?"outline.showAllSymbols":"outline.structureOnly"),children:jsx44("button",{type:"button",role:"switch","aria-checked":structureOnly,className:"ce-outline-structure-switch","data-checked":structureOnly?"true":"false","aria-label":t(structureOnly?"outline.showAllSymbols":"outline.structureOnly"),onClick:onToggleStructureOnly,children:jsx44("span",{className:"ce-outline-structure-thumb","aria-hidden":"true"})})})]})})}var FENCE_RE=/^\s{0,3}(`{3,}|~{3,})/u,HEADING_RE=/^(#{1,6})\s+(.+?)\s*#*$/u;function extractMarkdownHeadingSymbols(lines,maxSymbols){let symbols=[],startIdx=0;if(lines[0]?.trim()==="---")for(let j=1;j<lines.length;j+=1){let trimmed=lines[j]?.trim();if(trimmed==="---"||trimmed==="..."){startIdx=j+1;break}}let fenceChar=null,fenceLen=0;for(let i=startIdx;i<lines.length&&!(symbols.length>=maxSymbols);i+=1){let line=lines[i]??"",fenceMatch=FENCE_RE.exec(line);if(fenceChar){fenceMatch?.[1]&&fenceMatch[1][0]===fenceChar&&fenceMatch[1].length>=fenceLen&&line.slice(fenceMatch[0].length).trim().length===0&&(fenceChar=null,fenceLen=0);continue}else if(fenceMatch?.[1]){let ch=fenceMatch[1][0];if(ch==="`"||ch==="~"){fenceChar=ch,fenceLen=fenceMatch[1].length;continue}}let headingMatch=HEADING_RE.exec(line);if(headingMatch){let name=(headingMatch[2]??"").trim();if(!name)continue;let colIdx=line.indexOf(name);symbols.push({name,kind:"heading",line:i+1,column:colIdx>=0?colIdx+1:1,depth:(headingMatch[1]?.length??1)-1})}}return symbols}var MAX_OUTLINE_SYMBOLS=250;function normalizeLang(filePath,language){let lang=(language||"").trim().toLowerCase();if(lang)return lang;let ext=filePath.split(".").pop()?.toLowerCase()||"";return ext==="ts"||ext==="mts"||ext==="cts"?"typescript":ext==="tsx"?"tsx":ext==="js"||ext==="mjs"||ext==="cjs"?"javascript":ext==="jsx"?"jsx":ext==="py"?"python":ext==="go"?"go":ext==="rs"?"rust":ext==="md"||ext==="mdx"?"markdown":ext==="css"||ext==="scss"?"css":ext==="json"?"json":"plaintext"}var TS_CONTROL_KEYWORDS=new Set(["if","for","while","switch","catch","return","new","super","constructor"]);function extractDocumentSymbols(content,filePath,language){if(!content)return[];let lang=normalizeLang(filePath,language),lines=content.split(/\r?\n/u),symbols=[],push=(name,kind,lineIndex,rawLine,depth=0)=>{if(!name||symbols.length>=MAX_OUTLINE_SYMBOLS)return;let colIdx=rawLine.indexOf(name);symbols.push({name,kind,line:lineIndex+1,column:colIdx>=0?colIdx+1:1,depth})};if(lang==="markdown")return extractMarkdownHeadingSymbols(lines,MAX_OUTLINE_SYMBOLS);if(lang==="json"){for(let i=0;i<lines.length;i+=1){let line=lines[i]??"",m=/^(\s{0,2})"([^"\\]{1,80})"\s*:/u.exec(line);m&&push(m[2]??"","property",i,line,0)}return symbols}if(lang==="python"){for(let i=0;i<lines.length;i+=1){let line=lines[i]??"",cls=/^(\s*)class\s+([A-Za-z_][A-Za-z0-9_]*)/u.exec(line);if(cls){push(cls[2]??"","class",i,line,Math.min(2,Math.floor((cls[1]?.length??0)/4)));continue}let fn=/^(\s*)(?:async\s+)?def\s+([A-Za-z_][A-Za-z0-9_]*)\s*\(/u.exec(line);if(fn){let indent=fn[1]?.length??0;push(fn[2]??"",indent>0?"method":"function",i,line,Math.min(2,Math.floor(indent/4)))}}return symbols}if(lang==="go"){for(let i=0;i<lines.length;i+=1){let line=lines[i]??"",method=/^func\s+\([^)]+\)\s+([A-Za-z_][A-Za-z0-9_]*)\s*\(/u.exec(line);if(method){push(method[1]??"","method",i,line,0);continue}let fn=/^func\s+([A-Za-z_][A-Za-z0-9_]*)\s*(?:\[[^\]]*\])?\s*\(/u.exec(line);if(fn){push(fn[1]??"","function",i,line,0);continue}let iface=/^type\s+([A-Za-z_][A-Za-z0-9_]*)\s+interface\b/u.exec(line);if(iface){push(iface[1]??"","interface",i,line,0);continue}let st=/^type\s+([A-Za-z_][A-Za-z0-9_]*)\s+struct\b/u.exec(line);if(st){push(st[1]??"","class",i,line,0);continue}let tp=/^type\s+([A-Za-z_][A-Za-z0-9_]*)\s+/u.exec(line);tp&&push(tp[1]??"","type",i,line,0)}return symbols}if(lang==="rust"){for(let i=0;i<lines.length;i+=1){let line=lines[i]??"",depth=line.length-line.trimStart().length>=2?1:0,fn=/^\s*(?:pub(?:\([^)]*\))?\s+)?(?:async\s+)?fn\s+([A-Za-z_][A-Za-z0-9_]*)/u.exec(line);if(fn){push(fn[1]??"",depth>0?"method":"function",i,line,depth);continue}let st=/^\s*(?:pub(?:\([^)]*\))?\s+)?struct\s+([A-Za-z_][A-Za-z0-9_]*)/u.exec(line);if(st){push(st[1]??"","class",i,line,depth);continue}let tr=/^\s*(?:pub(?:\([^)]*\))?\s+)?trait\s+([A-Za-z_][A-Za-z0-9_]*)/u.exec(line);if(tr){push(tr[1]??"","interface",i,line,depth);continue}let en=/^\s*(?:pub(?:\([^)]*\))?\s+)?enum\s+([A-Za-z_][A-Za-z0-9_]*)/u.exec(line);en&&push(en[1]??"","enum",i,line,depth)}return symbols}if(lang==="css"||lang==="scss"){for(let i=0;i<lines.length;i+=1){let line=lines[i]??"",trimmed=line.trim();if(!trimmed||trimmed.startsWith("/*")||trimmed.startsWith("*")||trimmed.startsWith("//"))continue;let atRule=/^(@(?:media|keyframes|layer)\s+[^{]+)\{/u.exec(trimmed);if(atRule){push((atRule[1]??"").trim().slice(0,60),"type",i,line,0);continue}let sel=/^([.#a-zA-Z\[][^{@:;]{1,70})\{\s*$/u.exec(line);sel&&push((sel[1]??"").trim(),"property",i,line,0)}return symbols}if(lang==="typescript"||lang==="tsx"||lang==="javascript"||lang==="jsx"){let inBlockComment=!1;for(let i=0;i<lines.length;i+=1){let line=lines[i]??"",trimmed=line.trim();if(inBlockComment){trimmed.includes("*/")&&(inBlockComment=!1);continue}if(trimmed.startsWith("/*")){trimmed.includes("*/")||(inBlockComment=!0);continue}if(!trimmed||trimmed.startsWith("//"))continue;let fnDecl=/^(?:export\s+(?:default\s+)?)?(?:async\s+)?function\s*\*?\s*([A-Za-z_$][A-Za-z0-9_$]*)/u.exec(trimmed);if(fnDecl){push(fnDecl[1]??"","function",i,line,0);continue}let clsDecl=/^(?:export\s+(?:default\s+)?)?(?:abstract\s+)?class\s+([A-Za-z_$][A-Za-z0-9_$]*)/u.exec(trimmed);if(clsDecl){push(clsDecl[1]??"","class",i,line,0);continue}let ifaceDecl=/^(?:export\s+)?interface\s+([A-Za-z_$][A-Za-z0-9_$]*)/u.exec(trimmed);if(ifaceDecl){push(ifaceDecl[1]??"","interface",i,line,0);continue}let typeDecl=/^(?:export\s+)?type\s+([A-Za-z_$][A-Za-z0-9_$]*)\s*(?:<[^>]*>)?\s*=/u.exec(trimmed);if(typeDecl){push(typeDecl[1]??"","type",i,line,0);continue}let enumDecl=/^(?:export\s+)?(?:const\s+)?enum\s+([A-Za-z_$][A-Za-z0-9_$]*)/u.exec(trimmed);if(enumDecl){push(enumDecl[1]??"","enum",i,line,0);continue}let arrowConst=/^(?:export\s+)?const\s+([A-Za-z_$][A-Za-z0-9_$]*)\s*(?::[^=]+)?=\s*(?:async\s*)?(?:\([^)]*\)|[A-Za-z_$][A-Za-z0-9_$]*)\s*(?::[^=]+)?=>/u.exec(trimmed);if(arrowConst){push(arrowConst[1]??"","function",i,line,0);continue}let exportedConst=/^export\s+const\s+([A-Za-z_$][A-Za-z0-9_$]*)\b/u.exec(trimmed);if(exportedConst){push(exportedConst[1]??"","const",i,line,0);continue}let methodDecl=/^(\s{2,4})(?:(?:public|private|protected|static|readonly|override|async)\s+)*([A-Za-z_$][A-Za-z0-9_$]*)\s*(?:<[^>]*>)?\s*\([^)]*\)\s*(?::[^{=]+)?\{/u.exec(line);if(methodDecl){let name=methodDecl[2]??"";name&&!TS_CONTROL_KEYWORDS.has(name)&&push(name,"method",i,line,1)}}}return symbols}function mapLspSymbolKind(kind){switch(kind){case 12:return"function";case 6:case 9:return"method";case 5:case 23:return"class";case 11:return"interface";case 26:return"type";case 10:return"enum";case 7:case 8:case 22:return"property";default:return"const"}}function mapLspDocumentSymbolsToOutline(symbols){let out=[];for(let sym of symbols){let name=sym.name.trim();name&&out.push({name,kind:mapLspSymbolKind(sym.kind),line:Math.max(1,sym.line),column:Math.max(1,sym.column),depth:Math.max(0,Math.min(4,sym.depth??0))})}return out}var STRUCTURAL_KINDS=new Set(["function","method","class","interface","type","enum","heading"]);function isStructuralSymbolKind(kind){return STRUCTURAL_KINDS.has(kind)}function buildOutlineTree(symbols){let roots=[],stack=[];for(let sym of symbols){let depth=Math.max(0,sym.depth);for(;stack.length>0;){let top=stack[stack.length-1];if(!top||top.depth<depth)break;stack.pop()}let parent=stack[stack.length-1]?.node??null,siblingIndex=parent?parent.children.length:roots.length,node={id:`${parent?`${parent.id}/`:""}${sym.kind}:${sym.name}:${sym.line}:${siblingIndex}`,symbol:sym,children:[]};parent?parent.children.push(node):roots.push(node),stack.push({depth,node})}return roots}function collectExpandableOutlineIds(tree){let ids=[],walk=nodes=>{for(let node of nodes)node.children.length>0&&(ids.push(node.id),walk(node.children))};return walk(tree),ids}function sortOutlineSiblings(nodes,sortMode){return sortMode==="position"||nodes.length<=1?nodes:[...nodes].sort((a,b)=>{let cmp=a.symbol.name.localeCompare(b.symbol.name,void 0,{sensitivity:"base"});return cmp!==0?cmp:a.symbol.line-b.symbol.line})}function filterOutlineTree(nodes,queryLower,structureOnly){let out=[];for(let node of nodes){let filteredChildren=filterOutlineTree(node.children,queryLower,structureOnly),structural=isStructuralSymbolKind(node.symbol.kind);structureOnly&&!structural&&filteredChildren.length===0||!(!queryLower||node.symbol.name.toLowerCase().includes(queryLower))&&filteredChildren.length===0||out.push({id:node.id,symbol:node.symbol,children:filteredChildren})}return out}function flattenVisibleOutlineRows(tree,options){let queryLower=options.filter.trim().toLowerCase(),pruned=filterOutlineTree(tree,queryLower,options.structureOnly),rows=[],visit=(nodes,depth)=>{let ordered=sortOutlineSiblings(nodes,options.sortMode);for(let node of ordered){let hasChildren=node.children.length>0,isExpanded=hasChildren&&(queryLower.length>0||!options.collapsedIds.has(node.id));rows.push({id:node.id,symbol:node.symbol,depth,hasChildren,isExpanded,isStructural:isStructuralSymbolKind(node.symbol.kind),isUnknown:/^<unknown>$/i.test(node.symbol.name.trim())}),isExpanded&&visit(node.children,depth+1)}};return visit(pruned,0),rows}var OUTLINE_HEIGHT_STORAGE_KEY="ce.outline.height",OUTLINE_SORT_STORAGE_KEY="ce.outline.sortMode",OUTLINE_STRUCTURE_ONLY_STORAGE_KEY="ce.outline.structureOnly",DEFAULT_OUTLINE_HEIGHT=240,MIN_OUTLINE_HEIGHT=80,FALLBACK_MAX_OUTLINE_HEIGHT=520,KEYBOARD_RESIZE_STEP=24,INDENT_STEP_PX=16,BASE_PADDING_PX=8;function clampOutlineHeight(value,maxHeight){let safeMax=Math.max(MIN_OUTLINE_HEIGHT,Math.round(maxHeight));return Math.max(MIN_OUTLINE_HEIGHT,Math.min(safeMax,Math.round(value)))}function readStoredOutlineHeight(){if(typeof window>"u")return DEFAULT_OUTLINE_HEIGHT;try{let raw=window.localStorage.getItem(OUTLINE_HEIGHT_STORAGE_KEY);if(!raw)return DEFAULT_OUTLINE_HEIGHT;let parsed=Number.parseInt(raw,10);return Number.isFinite(parsed)?clampOutlineHeight(parsed,FALLBACK_MAX_OUTLINE_HEIGHT):DEFAULT_OUTLINE_HEIGHT}catch{return DEFAULT_OUTLINE_HEIGHT}}function writeStoredOutlineHeight(height){if(!(typeof window>"u"))try{window.localStorage.setItem(OUTLINE_HEIGHT_STORAGE_KEY,String(Math.round(height)))}catch{}}function readStoredSortMode(){if(typeof window>"u")return"position";try{return window.localStorage.getItem(OUTLINE_SORT_STORAGE_KEY)==="name"?"name":"position"}catch{return"position"}}function readStoredStructureOnly(){if(typeof window>"u")return!1;try{return window.localStorage.getItem(OUTLINE_STRUCTURE_ONLY_STORAGE_KEY)==="1"}catch{return!1}}var KIND_BADGE={function:{label:"fn",cls:"ce-outline-kind--fn"},method:{label:"m",cls:"ce-outline-kind--method"},class:{label:"C",cls:"ce-outline-kind--cls"},interface:{label:"I",cls:"ce-outline-kind--iface"},type:{label:"T",cls:"ce-outline-kind--iface"},enum:{label:"E",cls:"ce-outline-kind--cls"},const:{label:"v",cls:"ce-outline-kind--var"},heading:{label:"#",cls:"ce-outline-kind--heading"},property:{label:"p",cls:"ce-outline-kind--prop"}};import{jsx as jsx45,jsxs as jsxs40}from"react/jsx-runtime";function OutlineRow({row,index,isActive,hasAnyChildren,onHover,onSelect,onChevronClick,onToggleNodeCollapsed,t}){let{symbol:sym}=row,badge=KIND_BADGE[sym.kind],paddingLeft=BASE_PADDING_PX+row.depth*INDENT_STEP_PX;return jsx45(HostTooltip,{content:t("outline.symbolTitle",{name:sym.name,line:sym.line}),children:jsxs40("button",{id:`ce-outline-opt-${index}`,type:"button",role:"option","aria-selected":isActive,"data-active":isActive?"true":void 0,"data-depth":row.depth,"data-structural":row.isStructural?"true":"false","data-unknown":row.isUnknown?"true":void 0,className:"ce-outline-item",style:{paddingLeft:`${paddingLeft}px`},onMouseEnter:()=>onHover(index),onClick:()=>onSelect(index,sym),children:[row.depth>0&&Array.from({length:row.depth},(_,level)=>jsx45("span",{className:"ce-outline-guide",style:{left:`${BASE_PADDING_PX+level*INDENT_STEP_PX+6}px`},"aria-hidden":"true"},level)),row.hasChildren?jsx45("span",{role:"button",tabIndex:-1,className:"ce-outline-chevron","aria-label":t("outline.toggleNode",{name:sym.name}),onClick:e=>onChevronClick(e,row.id),onKeyDown:e=>{(e.key==="Enter"||e.key===" ")&&(e.preventDefault(),e.stopPropagation(),onToggleNodeCollapsed(row.id))},children:row.isExpanded?jsx45(ChevronDown,{size:11,"aria-hidden":"true"}):jsx45(ChevronRight,{size:11,"aria-hidden":"true"})}):hasAnyChildren&&jsx45("span",{className:"ce-outline-chevron-spacer","aria-hidden":"true"}),jsx45("span",{className:`ce-outline-kind ${badge.cls}`,"aria-hidden":"true",children:badge.label}),jsx45("span",{className:"ce-outline-name",children:sym.name}),jsx45("span",{className:"ce-outline-line",children:sym.line})]})})}import{useCallback as useCallback25,useEffect as useEffect29,useRef as useRef24,useState as useState25}from"react";function useOutlineResize(sectionRef){let[bodyHeight,setBodyHeight]=useState25(()=>readStoredOutlineHeight()),[resizing,setResizing]=useState25(!1),bodyHeightRef=useRef24(bodyHeight),resizeCleanupRef=useRef24(null);bodyHeightRef.current=bodyHeight,useEffect29(()=>()=>{resizeCleanupRef.current?.(),resizeCleanupRef.current=null},[]);let computeMaxHeight=useCallback25(()=>{let parentHeight=sectionRef.current?.parentElement?.clientHeight??0;return parentHeight>180?Math.max(MIN_OUTLINE_HEIGHT,Math.floor(parentHeight*.72)-32):FALLBACK_MAX_OUTLINE_HEIGHT},[sectionRef]),handleResizePointerDown=useCallback25(event=>{if(event.button!==0)return;event.preventDefault(),event.stopPropagation(),resizeCleanupRef.current?.();let startY=event.clientY,startHeight=bodyHeightRef.current,maxHeight=computeMaxHeight();setResizing(!0);let prevCursor=document.body.style.cursor,prevUserSelect=document.body.style.userSelect;document.body.style.cursor="row-resize",document.body.style.userSelect="none";let latestHeight=startHeight,onPointerMove=moveEvent=>{let deltaY=startY-moveEvent.clientY;latestHeight=clampOutlineHeight(startHeight+deltaY,maxHeight),setBodyHeight(latestHeight)},cleanup=()=>{window.removeEventListener("pointermove",onPointerMove),window.removeEventListener("pointerup",finishResize),window.removeEventListener("pointercancel",finishResize),document.body.style.cursor=prevCursor,document.body.style.userSelect=prevUserSelect,resizeCleanupRef.current===cleanup&&(resizeCleanupRef.current=null)},finishResize=()=>{cleanup(),setResizing(!1),writeStoredOutlineHeight(latestHeight)};resizeCleanupRef.current=cleanup,window.addEventListener("pointermove",onPointerMove),window.addEventListener("pointerup",finishResize),window.addEventListener("pointercancel",finishResize)},[computeMaxHeight]),handleResizeDoubleClick=useCallback25(()=>{let next=clampOutlineHeight(DEFAULT_OUTLINE_HEIGHT,computeMaxHeight());setBodyHeight(next),writeStoredOutlineHeight(next)},[computeMaxHeight]),handleResizeKeyDown=useCallback25(event=>{let maxHeight=computeMaxHeight(),next=null;event.key==="ArrowUp"?next=clampOutlineHeight(bodyHeightRef.current+KEYBOARD_RESIZE_STEP,maxHeight):event.key==="ArrowDown"?next=clampOutlineHeight(bodyHeightRef.current-KEYBOARD_RESIZE_STEP,maxHeight):event.key==="Home"?next=MIN_OUTLINE_HEIGHT:event.key==="End"?next=maxHeight:(event.key==="Enter"||event.key===" ")&&(next=clampOutlineHeight(DEFAULT_OUTLINE_HEIGHT,maxHeight)),next!==null&&(event.preventDefault(),setBodyHeight(next),writeStoredOutlineHeight(next))},[computeMaxHeight]);return{bodyHeight,resizing,handleResizePointerDown,handleResizeDoubleClick,handleResizeKeyDown}}import{Fragment as Fragment14,jsx as jsx46,jsxs as jsxs41}from"react/jsx-runtime";function OutlinePanel({activePath,activeContent,activeLanguage,sdk,projectId,focusRequestSeq=0,onSelectSymbol}){let{t}=usePluginI18n(),[expanded,setExpanded]=useState26(!1),[filter,setFilter]=useState26(""),[sortMode,setSortMode]=useState26(()=>readStoredSortMode()),[structureOnly,setStructureOnly]=useState26(()=>readStoredStructureOnly()),[collapsedIds,setCollapsedIds]=useState26(()=>new Set),[activeIndex,setActiveIndex]=useState26(0),filterInputRef=useRef25(null),listRef=useRef25(null),lastFocusSeqRef=useRef25(0),[lspSymbols,setLspSymbols]=useState26(null),reqGenRef=useRef25(0),sectionRef=useRef25(null),{bodyHeight,resizing,handleResizePointerDown,handleResizeDoubleClick,handleResizeKeyDown}=useOutlineResize(sectionRef);useEffect30(()=>{setFilter(""),setLspSymbols(null),setCollapsedIds(new Set)},[activePath,projectId]),useEffect30(()=>{let getDocumentSymbols=sdk?.workbench?.diagnostics?.getDocumentSymbols;if(!expanded||!activePath||!projectId||!getDocumentSymbols){setLspSymbols(null);return}let gen=++reqGenRef.current,alive=!0,timer=setTimeout(()=>{getDocumentSymbols({path:activePath,projectId}).then(res=>{!alive||reqGenRef.current!==gen||(res.ok&&Array.isArray(res.data)&&res.data.length>0?setLspSymbols(mapLspDocumentSymbolsToOutline(res.data)):setLspSymbols(null))}).catch(()=>{alive&&reqGenRef.current===gen&&setLspSymbols(null)})},180);return()=>{alive=!1,clearTimeout(timer)}},[activeContent,activePath,expanded,projectId,sdk]);let handleToggleSortMode=useCallback26(()=>{setSortMode(prev=>{let next=prev==="position"?"name":"position";try{window.localStorage.setItem(OUTLINE_SORT_STORAGE_KEY,next)}catch{}return next})},[]),handleToggleStructureOnly=useCallback26(()=>{setStructureOnly(prev=>{let next=!prev;try{window.localStorage.setItem(OUTLINE_STRUCTURE_ONLY_STORAGE_KEY,next?"1":"0")}catch{}return next})},[]),fallbackSymbols=useMemo15(()=>!activePath||!activeContent?[]:extractDocumentSymbols(activeContent,activePath,activeLanguage),[activeContent,activeLanguage,activePath]),allSymbols=lspSymbols&&lspSymbols.length>0?lspSymbols:fallbackSymbols,outlineTree=useMemo15(()=>buildOutlineTree(allSymbols),[allSymbols]),expandableIds=useMemo15(()=>collectExpandableOutlineIds(outlineTree),[outlineTree]),allCollapsed=useMemo15(()=>expandableIds.length>0&&expandableIds.every(id=>collapsedIds.has(id)),[collapsedIds,expandableIds]),visibleRows=useMemo15(()=>flattenVisibleOutlineRows(outlineTree,{filter,sortMode,structureOnly,collapsedIds}),[collapsedIds,filter,outlineTree,sortMode,structureOnly]),handleToggleCollapseAll=useCallback26(()=>{expandableIds.length!==0&&setCollapsedIds(prev=>expandableIds.every(id=>prev.has(id))?new Set:new Set(expandableIds))},[expandableIds]),toggleNodeCollapsed=useCallback26(nodeId=>{setCollapsedIds(prev=>{let next=new Set(prev);return next.has(nodeId)?next.delete(nodeId):next.add(nodeId),next})},[]),handleChevronClick=useCallback26((event,nodeId)=>{event.preventDefault(),event.stopPropagation(),toggleNodeCollapsed(nodeId)},[toggleNodeCollapsed]),safeActiveIndex=visibleRows.length>0?Math.min(Math.max(activeIndex,0),visibleRows.length-1):-1;useEffect30(()=>{setActiveIndex(0)},[filter,activePath,structureOnly,sortMode]),useEffect30(()=>{if(focusRequestSeq<=lastFocusSeqRef.current)return;lastFocusSeqRef.current=focusRequestSeq,setExpanded(!0),setActiveIndex(0);let rafId=requestAnimationFrame(()=>{filterInputRef.current?.focus(),filterInputRef.current?.select()});return()=>cancelAnimationFrame(rafId)},[focusRequestSeq]),useEffect30(()=>{if(!expanded||safeActiveIndex<0||!listRef.current)return;listRef.current.querySelector('[data-active="true"]')?.scrollIntoView({block:"nearest"})},[expanded,safeActiveIndex]);let handleOutlineKeyDown=useCallback26(event=>{let activeRow=safeActiveIndex>=0?visibleRows[safeActiveIndex]:void 0;if(event.target!==filterInputRef.current&&activeRow&&(event.key==="ArrowLeft"||event.key==="ArrowRight")){if(event.key==="ArrowLeft"&&activeRow.hasChildren&&activeRow.isExpanded){event.preventDefault(),toggleNodeCollapsed(activeRow.id);return}if(event.key==="ArrowRight"&&activeRow.hasChildren&&!activeRow.isExpanded){event.preventDefault(),toggleNodeCollapsed(activeRow.id);return}}let nav=resolveListNavigationKey(event.key,safeActiveIndex,visibleRows.length);if(nav.action==="move")event.preventDefault(),setActiveIndex(nav.nextIndex);else if(nav.action==="select"){let target=visibleRows[nav.nextIndex];target&&(event.preventDefault(),onSelectSymbol(target.symbol))}else nav.action==="escape"&&(event.preventDefault(),filter.trim().length>0?setFilter(""):focusMonacoEditorInput())},[filter,onSelectSymbol,safeActiveIndex,toggleNodeCollapsed,visibleRows]),hasAnyChildren=expandableIds.length>0;return jsxs41("section",{ref:sectionRef,className:"ce-outline-section","data-expanded":expanded?"true":"false","data-resizing":resizing?"true":"false",children:[expanded&&jsx46(HostTooltip,{content:t("outline.resizeTitle"),children:jsx46("div",{className:"ce-outline-resizer",role:"separator","aria-orientation":"horizontal","aria-label":t("outline.resizeAria"),"aria-valuemin":MIN_OUTLINE_HEIGHT,"aria-valuemax":FALLBACK_MAX_OUTLINE_HEIGHT,"aria-valuenow":bodyHeight,tabIndex:0,"data-resizing":resizing?"true":"false",onPointerDown:handleResizePointerDown,onDoubleClick:handleResizeDoubleClick,onKeyDown:handleResizeKeyDown})}),jsxs41("div",{className:"ce-outline-header-row",children:[jsxs41("button",{type:"button",className:"ce-outline-header-toggle","aria-expanded":expanded,onClick:()=>setExpanded(prev=>!prev),children:[expanded?jsx46(ChevronDown,{size:12,"aria-hidden":"true"}):jsx46(ChevronRight,{size:12,"aria-hidden":"true"}),jsx46(ListTree,{size:12,"aria-hidden":"true"}),jsx46("span",{children:t("outline.title")})]}),jsxs41("div",{className:"ce-outline-header-actions",children:[allSymbols.length>0&&jsx46("span",{className:"ce-outline-count",children:t("outline.count",{count:allSymbols.length})}),expanded&&allSymbols.length>0&&jsxs41(Fragment14,{children:[jsx46(HostTooltip,{content:t(sortMode==="name"?"outline.sortByPosition":"outline.sortByName"),children:jsx46("button",{type:"button",className:"ce-outline-action-btn","data-active":sortMode==="name"?"true":void 0,"aria-label":t(sortMode==="name"?"outline.sortByPosition":"outline.sortByName"),"aria-pressed":sortMode==="name",onClick:handleToggleSortMode,children:sortMode==="name"?jsx46(ArrowDownAZ,{size:12,"aria-hidden":"true"}):jsx46(ArrowDown01,{size:12,"aria-hidden":"true"})})}),jsx46(HostTooltip,{content:t(structureOnly?"outline.showAllSymbols":"outline.structureOnly"),children:jsx46("button",{type:"button",className:"ce-outline-action-btn","data-active":structureOnly?"true":void 0,"aria-label":t(structureOnly?"outline.showAllSymbols":"outline.structureOnly"),"aria-pressed":structureOnly,onClick:handleToggleStructureOnly,children:jsx46(Funnel,{size:11.5,"aria-hidden":"true"})})}),hasAnyChildren&&jsx46(HostTooltip,{content:t(allCollapsed?"outline.expandAll":"outline.collapseAll"),children:jsx46("button",{type:"button",className:"ce-outline-action-btn","aria-label":t(allCollapsed?"outline.expandAll":"outline.collapseAll"),onClick:handleToggleCollapseAll,children:allCollapsed?jsx46(ChevronsUpDown,{size:12,"aria-hidden":"true"}):jsx46(ChevronsDownUp,{size:12,"aria-hidden":"true"})})})]})]})]}),expanded&&jsx46("div",{className:"ce-outline-body",style:{height:`${bodyHeight}px`},children:activePath?jsxs41(Fragment14,{children:[(allSymbols.length>0||filter.trim().length>0)&&jsx46(OutlineFilterBar,{filterInputRef,filter,structureOnly,safeActiveIndex,onFilterChange:setFilter,onKeyDown:handleOutlineKeyDown,onToggleStructureOnly:handleToggleStructureOnly,t}),visibleRows.length===0?jsx46("div",{className:"ce-outline-empty",children:t("outline.empty")}):jsx46("div",{ref:listRef,className:"ce-outline-list",role:"listbox","aria-label":t("outline.title"),onKeyDown:handleOutlineKeyDown,children:visibleRows.map((row,idx)=>jsx46(OutlineRow,{row,index:idx,isActive:idx===safeActiveIndex,hasAnyChildren,onHover:setActiveIndex,onSelect:(rowIdx,sym)=>{setActiveIndex(rowIdx),onSelectSymbol(sym)},onChevronClick:handleChevronClick,onToggleNodeCollapsed:toggleNodeCollapsed,t},row.id))})]}):jsx46("div",{className:"ce-outline-empty",children:t("outline.noActiveFile")})})]})}import{useCallback as useCallback28,useEffect as useEffect32,useMemo as useMemo16,useRef as useRef27,useState as useState28}from"react";import{createPortal as createPortal5}from"react-dom";import{Fragment as Fragment15,jsx as jsx47,jsxs as jsxs42}from"react/jsx-runtime";function CommitDiffModal({diffModal,diffSections,statusByPath,expandedDiffFiles,sdk,onClose,onToggleCompareWorkingTree,onToggleDiffFile,onOpenFile}){let{t}=usePluginI18n(),portalRoot=typeof document<"u"?document.body:null;if(!portalRoot)return null;let DiffBlock=sdk.ui.components.DiffBlock;return createPortal5(jsx47("div",{"data-plugin-id":PLUGIN_ID,role:"presentation",className:"ce-portal-layer ce-dialog-backdrop",onMouseDown:e=>{e.target===e.currentTarget&&onClose()},onKeyDown:e=>{e.key==="Escape"&&(e.stopPropagation(),onClose())},children:jsxs42("div",{className:"ce-compare-dialog ce-timeline-diff-dialog",role:"dialog","aria-modal":"true","aria-label":t("timeline.diffTitle"),children:[jsxs42("div",{className:"ce-compare-header",children:[jsxs42("div",{className:"ce-compare-title-group",children:[jsx47(GitCommitHorizontal,{size:14,"aria-hidden":"true"}),jsx47("span",{className:"ce-timeline-diff-oid",children:diffModal.commit.oid.slice(0,8)}),jsx47(HostTooltip,{content:diffModal.commit.summary,children:jsx47("span",{className:"ce-compare-path",children:diffModal.commit.summary})}),diffModal.scopePath?jsx47(HostTooltip,{content:diffModal.scopePath,children:jsx47("span",{className:"ce-timeline-diff-scope",children:basename(diffModal.scopePath)})}):diffModal.files.length>0?jsx47("span",{className:"ce-timeline-diff-scope",children:t("timeline.filesCount",{count:diffModal.files.length})}):null]}),jsxs42("div",{className:"ce-compare-actions",children:[diffModal.scopePath&&jsx47("button",{type:"button",className:"ce-btn ce-btn-outline",disabled:diffModal.loading,onClick:onToggleCompareWorkingTree,children:jsx47("span",{children:diffModal.compareWithWorkingTree?t("timeline.showCommitDiff"):t("timeline.compareWithWorkingTree")})}),jsxs42("button",{type:"button",className:"ce-btn ce-btn-outline",onClick:()=>{copyText(diffModal.commit.oid),sdk.ui.toast({message:t("timeline.copiedOid",{oid:diffModal.commit.oid.slice(0,8)}),tone:"info",durationMs:2e3})},children:[jsx47(Copy,{size:12,"aria-hidden":"true"}),jsx47("span",{children:t("timeline.copyHash")})]}),jsx47(HostTooltip,{content:t("explorer.compareClose"),children:jsx47("button",{type:"button",className:"ce-icon-btn","aria-label":t("explorer.compareClose"),onClick:onClose,children:jsx47(X,{size:14,"aria-hidden":"true"})})})]})]}),jsxs42("div",{className:"ce-timeline-diff-meta-bar",children:[jsx47("span",{children:diffModal.commit.author}),jsx47("span",{"aria-hidden":"true",children:"\xB7"}),jsx47("span",{children:diffModal.commit.authoredAt}),diffModal.scopePath&&diffModal.compareWithWorkingTree&&jsxs42(Fragment15,{children:[jsx47("span",{"aria-hidden":"true",children:"\xB7"}),jsx47("span",{className:"ce-timeline-diff-mode-pill",children:t("timeline.workingTreeModeBadge")})]})]}),jsx47("div",{className:"ce-compare-body ce-timeline-diff-body",children:diffModal.loading?jsx47("div",{className:"ce-empty",children:t("timeline.diffLoading")}):diffModal.error?jsx47("div",{className:"ce-error",role:"alert",children:diffModal.error}):diffSections.length===0?jsx47("div",{className:"ce-empty",children:diffModal.binary?t("timeline.diffBinary"):t("timeline.diffEmpty")}):diffSections.length===1&&diffSections[0]?diffSections[0].binary?jsx47("div",{className:"ce-empty",children:t("timeline.diffBinary")}):DiffBlock?jsx47(DiffBlock,{diff:diffSections[0].diff,filePath:diffSections[0].path,defaultMode:"split",labels:{unified:t("explorer.compareUnified"),split:t("explorer.compareSplit"),empty:t("timeline.diffEmpty")}}):jsx47("pre",{className:"ce-compare-fallback",children:diffSections[0].diff}):jsx47("div",{className:"ce-timeline-diff-files",children:diffSections.map((section,idx)=>{let sectionKey=`${section.path}#${idx}`,isOpen=expandedDiffFiles.has(sectionKey),statusCode=statusByPath.get(section.path)??"M";return jsxs42("div",{className:"ce-timeline-diff-file-card",children:[jsxs42("div",{className:"ce-timeline-diff-file-header",children:[jsxs42("button",{type:"button",className:"ce-timeline-diff-file-toggle","aria-expanded":isOpen,onClick:()=>onToggleDiffFile(sectionKey),children:[isOpen?jsx47(ChevronDown,{size:13,"aria-hidden":"true"}):jsx47(ChevronRight,{size:13,"aria-hidden":"true"}),jsx47("span",{className:"ce-timeline-diff-file-name",children:basename(section.path)}),jsx47("span",{className:"ce-timeline-diff-file-path",children:section.path}),jsx47("span",{className:"ce-timeline-diff-file-status",children:statusCode}),jsxs42("span",{className:"ce-compare-stats",children:[jsx47("span",{className:"ce-compare-stat-add",children:`+${section.additions}`}),jsx47("span",{className:"ce-compare-stat-del",children:`-${section.deletions}`})]})]}),onOpenFile&&statusCode!=="D"&&jsx47(HostTooltip,{content:t("timeline.openFile"),children:jsx47("button",{type:"button",className:"ce-icon-btn ce-icon-btn--sm","aria-label":t("timeline.openFile"),onClick:()=>{onOpenFile(section.path),onClose()},children:jsx47(ExternalLink,{size:12,"aria-hidden":"true"})})})]}),isOpen&&jsx47("div",{className:"ce-timeline-diff-file-body",children:section.binary?jsx47("div",{className:"ce-empty",children:t("timeline.diffBinary")}):DiffBlock?jsx47(DiffBlock,{diff:section.diff,filePath:section.path,defaultMode:"split",labels:{unified:t("explorer.compareUnified"),split:t("explorer.compareSplit"),empty:t("timeline.diffEmpty")}}):jsx47("pre",{className:"ce-compare-fallback",children:section.diff})})]},sectionKey)})})})]})}),portalRoot)}var utf8Decoder=new TextDecoder("utf-8");function unescapeGitQuotedPath(raw){let trimmed=raw.trim();if(trimmed.length<2||!trimmed.startsWith('"')||!trimmed.endsWith('"'))return trimmed;let inner=trimmed.slice(1,-1),out="",pendingBytes=[],flushBytes=()=>{pendingBytes.length!==0&&(out+=utf8Decoder.decode(new Uint8Array(pendingBytes)),pendingBytes.length=0)};for(let i=0;i<inner.length;i+=1){let ch=inner[i];if(ch!=="\\"||i+1>=inner.length){flushBytes(),out+=ch;continue}let next=inner[i+1];if(next&&next>="0"&&next<="7"){let oct=inner.slice(i+1,i+4);if(/^[0-7]{3}$/u.test(oct)){pendingBytes.push(Number.parseInt(oct,8)),i+=3;continue}}switch(flushBytes(),next){case"\\":out+="\\";break;case'"':out+='"';break;case"t":out+="	";break;case"n":out+=`
`;break;case"r":out+="\r";break;case"b":out+="\b";break;case"f":out+="\f";break;case"v":out+="\v";break;case"a":out+="\x07";break;default:out+=next??"";break}i+=1}return flushBytes(),out}function stripDiffPrefix(rawPath,prefix){let decoded=unescapeGitQuotedPath(rawPath);return decoded.startsWith(prefix)?decoded.slice(prefix.length):decoded}function resolveTimelineScope(preferred,activePath){if(preferred==="workspace")return"workspace";let trimmed=typeof activePath=="string"?activePath.trim():"";return!trimmed||trimmed.startsWith("@external/")?"workspace":"file"}function formatRelativeTimelineTime(isoDate,nowMs=Date.now(),locale="en"){let ts=Date.parse(isoDate);if(!Number.isFinite(ts))return"";let diffSec=Math.max(0,Math.floor((nowMs-ts)/1e3)),isZh=locale.toLowerCase().startsWith("zh");if(diffSec<60)return isZh?"\u521A\u521A":"now";let mins=Math.floor(diffSec/60);if(mins<60)return isZh?`${mins} \u5206\u949F\u524D`:`${mins}m`;let hours=Math.floor(mins/60);if(hours<24)return isZh?`${hours} \u5C0F\u65F6\u524D`:hours===1?"1 hr":`${hours} hrs`;let days=Math.floor(hours/24);if(days<30)return isZh?`${days} \u5929\u524D`:days===1?"1 day":`${days} days`;let months=Math.floor(days/30);if(months<12)return isZh?`${months} \u4E2A\u6708\u524D`:months===1?"1 mo":`${months} mos`;let years=Math.floor(days/365);return isZh?`${years} \u5E74\u524D`:years===1?"1 yr":`${years} yrs`}function extractDiffSectionPath(sectionLines){let deletedFallback=null;for(let line of sectionLines){if(line.startsWith("rename to "))return unescapeGitQuotedPath(line.slice(10));if(line.startsWith("+++ ")){let target=line.slice(4).split("	")[0]?.trim()??"";if(target&&target!=="/dev/null")return stripDiffPrefix(target,"b/")}if(line.startsWith("--- ")){let source=line.slice(4).split("	")[0]?.trim()??"";source&&source!=="/dev/null"&&(deletedFallback=stripDiffPrefix(source,"a/"))}if(line.startsWith("Binary files ")){let binMatch=/^Binary files .+ and ("(?:\\.|[^"\\])*"|\S.+) differ$/u.exec(line);if(binMatch?.[1]&&binMatch[1]!=="/dev/null")return stripDiffPrefix(binMatch[1],"b/")}}if(deletedFallback)return deletedFallback;let header=sectionLines[0]??"",quotedHeaderMatch=/^diff --git (?:"(?:\\.|[^"\\])*"|\S+) ("(?:\\.|[^"\\])*")$/u.exec(header);if(quotedHeaderMatch?.[1])return stripDiffPrefix(quotedHeaderMatch[1],"b/");let gitMatch=/^diff --git a\/(.+?) b\/(.+)$/u.exec(header);return gitMatch?.[2]?stripDiffPrefix(gitMatch[2],"b/"):"unknown"}function splitUnifiedDiffByFile(rawDiff){let text=typeof rawDiff=="string"?rawDiff.replace(/\r\n/gu,`
`):"";if(!text.trim())return[];let lines=text.split(`
`),rawSections=[],current=[];for(let line of lines)line.startsWith("diff --git ")?(current.length>0&&rawSections.push(current),current=[line]):(current.length>0||line.startsWith("--- "))&&current.push(line);return current.length>0&&rawSections.push(current),rawSections.map(sectionLines=>{let additions=0,deletions=0,inHunk=!1,binary=!1;for(let line of sectionLines){if(/^(?:Binary files |GIT binary patch)/u.test(line)&&(binary=!0),line.startsWith("@@")){inHunk=!0;continue}inHunk&&(line.startsWith("+")?additions+=1:line.startsWith("-")?deletions+=1:!line.startsWith(" ")&&!line.startsWith("\\")&&line!==""&&(inHunk=!1))}return{path:extractDiffSectionPath(sectionLines),diff:sectionLines.join(`
`),additions,deletions,binary}})}var TIMELINE_HEIGHT_STORAGE_KEY="ce.timeline.height",TIMELINE_SCOPE_STORAGE_KEY="ce.timeline.scope",DEFAULT_TIMELINE_HEIGHT=220,MIN_TIMELINE_HEIGHT=80,FALLBACK_MAX_TIMELINE_HEIGHT=480;function clampTimelineHeight(value,maxHeight){let safeMax=Math.max(MIN_TIMELINE_HEIGHT,Math.round(maxHeight));return Math.max(MIN_TIMELINE_HEIGHT,Math.min(safeMax,Math.round(value)))}function readStoredTimelineHeight(){if(typeof window>"u")return DEFAULT_TIMELINE_HEIGHT;try{let raw=window.localStorage.getItem(TIMELINE_HEIGHT_STORAGE_KEY);if(!raw)return DEFAULT_TIMELINE_HEIGHT;let parsed=Number.parseInt(raw,10);return Number.isFinite(parsed)?clampTimelineHeight(parsed,FALLBACK_MAX_TIMELINE_HEIGHT):DEFAULT_TIMELINE_HEIGHT}catch{return DEFAULT_TIMELINE_HEIGHT}}function writeStoredTimelineHeight(height){if(!(typeof window>"u"))try{window.localStorage.setItem(TIMELINE_HEIGHT_STORAGE_KEY,String(Math.round(height)))}catch{}}function readStoredTimelineScope(){if(typeof window>"u")return"file";try{return window.localStorage.getItem(TIMELINE_SCOPE_STORAGE_KEY)==="workspace"?"workspace":"file"}catch{return"file"}}import{Fragment as Fragment16,jsx as jsx48,jsxs as jsxs43}from"react/jsx-runtime";function TimelineCommitList({listRef,bodyHeight,commits,loading,loadingMore,hasMore,error,safeActiveIndex,nowMs,onKeyDown,onSelectCommit,onLoadMore}){let{locale,t}=usePluginI18n();return jsx48("div",{role:"presentation",className:"ce-timeline-body",style:{height:`${bodyHeight}px`},onKeyDown,children:jsx48("div",{ref:listRef,className:"ce-timeline-list",role:"listbox","aria-label":t("timeline.title"),children:loading&&commits.length===0?jsx48("div",{className:"ce-timeline-empty",children:t("timeline.loading")}):error?jsx48("div",{className:"ce-timeline-empty ce-timeline-empty--error",children:error}):commits.length===0?jsx48("div",{className:"ce-timeline-empty",children:t("timeline.empty")}):jsxs43(Fragment16,{children:[commits.map((commit,idx)=>{let shortOid=commit.oid.slice(0,7),relTime=formatRelativeTimelineTime(commit.authoredAt,nowMs,locale),isActive=idx===safeActiveIndex,tooltip=`${shortOid} \xB7 ${commit.summary}
${commit.author} \xB7 ${commit.authoredAt}`;return jsx48(HostTooltip,{content:tooltip,children:jsxs43("button",{type:"button",role:"option","aria-selected":isActive,"data-active":isActive||void 0,className:"ce-timeline-item",onClick:()=>onSelectCommit(commit,idx),children:[jsx48(GitCommitHorizontal,{size:13,className:"ce-timeline-commit-icon","aria-hidden":"true"}),jsx48("span",{className:"ce-timeline-summary",children:commit.summary||shortOid}),jsx48("span",{className:"ce-timeline-meta",children:relTime||commit.author})]})},commit.oid)}),hasMore&&jsx48("button",{type:"button",className:"ce-timeline-load-more",disabled:loadingMore,onClick:onLoadMore,children:t(loadingMore?"timeline.loading":"timeline.loadMore")})]})})})}import{useCallback as useCallback27,useEffect as useEffect31,useRef as useRef26,useState as useState27}from"react";var KEYBOARD_RESIZE_STEP2=24;function useTimelineResize(sectionRef){let[bodyHeight,setBodyHeight]=useState27(()=>readStoredTimelineHeight()),[resizing,setResizing]=useState27(!1),bodyHeightRef=useRef26(bodyHeight);bodyHeightRef.current=bodyHeight;let resizeCleanupRef=useRef26(null);useEffect31(()=>()=>{resizeCleanupRef.current?.(),resizeCleanupRef.current=null},[]);let computeMaxHeight=useCallback27(()=>{let parentHeight=sectionRef.current?.parentElement?.clientHeight??0;return parentHeight>180?Math.max(MIN_TIMELINE_HEIGHT,Math.floor(parentHeight*.72)-32):FALLBACK_MAX_TIMELINE_HEIGHT},[sectionRef]),handleResizePointerDown=useCallback27(event=>{if(event.button!==0)return;event.preventDefault(),resizeCleanupRef.current?.();let startY=event.clientY,startHeight=bodyHeightRef.current,maxHeight=computeMaxHeight(),latestHeight=startHeight,prevCursor=typeof document<"u"?document.body.style.cursor:"",prevUserSelect=typeof document<"u"?document.body.style.userSelect:"";typeof document<"u"&&(document.body.style.cursor="row-resize",document.body.style.userSelect="none"),setResizing(!0);let handleMove=moveEvent=>{let deltaY=startY-moveEvent.clientY;latestHeight=clampTimelineHeight(startHeight+deltaY,maxHeight),setBodyHeight(latestHeight)},cleanup=()=>{window.removeEventListener("pointermove",handleMove),window.removeEventListener("pointerup",finish),window.removeEventListener("pointercancel",finish),typeof document<"u"&&(document.body.style.cursor=prevCursor,document.body.style.userSelect=prevUserSelect),resizeCleanupRef.current===cleanup&&(resizeCleanupRef.current=null)},finish=()=>{cleanup(),setResizing(!1),writeStoredTimelineHeight(latestHeight)};window.addEventListener("pointermove",handleMove),window.addEventListener("pointerup",finish),window.addEventListener("pointercancel",finish),resizeCleanupRef.current=cleanup},[computeMaxHeight]),handleResizeDoubleClick=useCallback27(()=>{let next=clampTimelineHeight(DEFAULT_TIMELINE_HEIGHT,computeMaxHeight());setBodyHeight(next),writeStoredTimelineHeight(next)},[computeMaxHeight]),handleResizeKeyDown=useCallback27(event=>{let maxHeight=computeMaxHeight(),next=null;event.key==="ArrowUp"?next=clampTimelineHeight(bodyHeightRef.current+KEYBOARD_RESIZE_STEP2,maxHeight):event.key==="ArrowDown"?next=clampTimelineHeight(bodyHeightRef.current-KEYBOARD_RESIZE_STEP2,maxHeight):event.key==="Home"?next=MIN_TIMELINE_HEIGHT:event.key==="End"?next=maxHeight:(event.key==="Enter"||event.key===" ")&&(next=clampTimelineHeight(DEFAULT_TIMELINE_HEIGHT,maxHeight)),next!==null&&(event.preventDefault(),setBodyHeight(next),writeStoredTimelineHeight(next))},[computeMaxHeight]);return{bodyHeight,resizing,computeMaxHeight,handleResizePointerDown,handleResizeDoubleClick,handleResizeKeyDown}}import{Fragment as Fragment17,jsx as jsx49,jsxs as jsxs44}from"react/jsx-runtime";var PAGE_SIZE=30;function TimelinePanel({activePath,sdk,projectId,onOpenFile}){let{t}=usePluginI18n(),[expanded,setExpanded]=useState28(!1),[preferredScope,setPreferredScope]=useState28(()=>readStoredTimelineScope()),[commits,setCommits]=useState28([]),[loading,setLoading]=useState28(!1),[loadingMore,setLoadingMore]=useState28(!1),[hasMore,setHasMore]=useState28(!1),[error,setError]=useState28(null),[activeIndex,setActiveIndex]=useState28(0),[nowMs,setNowMs]=useState28(()=>Date.now()),[diffModal,setDiffModal]=useState28(null),[expandedDiffFiles,setExpandedDiffFiles]=useState28(()=>new Set),sectionRef=useRef27(null),listRef=useRef27(null),reqGenRef=useRef27(0),diffReqGenRef=useRef27(0),{bodyHeight,resizing,computeMaxHeight,handleResizePointerDown,handleResizeDoubleClick,handleResizeKeyDown}=useTimelineResize(sectionRef);useEffect32(()=>{let timer=window.setInterval(()=>setNowMs(Date.now()),6e4);return()=>window.clearInterval(timer)},[]);let effectiveScope=resolveTimelineScope(preferredScope,activePath),queryPath=effectiveScope==="file"&&activePath?activePath:void 0,canUseFileScope=!!(activePath&&!activePath.startsWith("@external/")),closeDiffModal=useCallback28(()=>{diffReqGenRef.current+=1,setDiffModal(null),setExpandedDiffFiles(new Set)},[]);useEffect32(()=>()=>{reqGenRef.current+=1,diffReqGenRef.current+=1},[]),useEffect32(()=>{reqGenRef.current+=1,setCommits([]),setHasMore(!1),setError(null),setActiveIndex(0),setLoading(!1),setLoadingMore(!1)},[projectId,queryPath]),useEffect32(()=>{diffReqGenRef.current+=1,setDiffModal(null),setExpandedDiffFiles(new Set)},[projectId]);let fetchCommits=useCallback28(async opts=>{if(!projectId){setCommits([]),setHasMore(!1),setError(null);return}let append=!!opts?.append,skip=opts?.skip??0,gen=++reqGenRef.current;append?setLoadingMore(!0):setLoading(!0),setError(null);try{let res=await sdk.worker.call("git.log",{limit:PAGE_SIZE+1,...skip>0?{skip}:{},...queryPath?{path:queryPath}:{}},{projectId});if(reqGenRef.current!==gen)return;let rawList=Array.isArray(res?.commits)?res.commits:[],more=rawList.length>PAGE_SIZE,pageItems=more?rawList.slice(0,PAGE_SIZE):rawList;setHasMore(more),setCommits(prev=>append?[...prev,...pageItems]:pageItems),append||setActiveIndex(0)}catch(err){if(reqGenRef.current!==gen)return;setError(err instanceof Error?err.message:String(err)),append||(setCommits([]),setHasMore(!1))}finally{reqGenRef.current===gen&&(setLoading(!1),setLoadingMore(!1))}},[projectId,queryPath,sdk]);useEffect32(()=>{expanded&&fetchCommits({append:!1,skip:0})},[expanded,fetchCommits]);let handleToggleScope=useCallback28(()=>{canUseFileScope&&setPreferredScope(prev=>{let next=prev==="file"?"workspace":"file";try{window.localStorage.setItem(TIMELINE_SCOPE_STORAGE_KEY,next)}catch{}return next})},[canUseFileScope]),openCommitDiff=useCallback28(async(commit,scopePath,compareWithWorkingTree=!1)=>{if(!projectId)return;let gen=++diffReqGenRef.current;setDiffModal({commit,scopePath,compareWithWorkingTree,loading:!0,error:null,diff:"",files:[],binary:!1}),setExpandedDiffFiles(new Set);try{let res=await sdk.worker.call("git.commitDiff",{oid:commit.oid,...scopePath?{path:scopePath}:{},...scopePath&&compareWithWorkingTree?{compareWithWorkingTree:!0}:{}},{projectId});if(diffReqGenRef.current!==gen)return;let nextDiff=typeof res?.diff=="string"?res.diff:"",nextFiles=Array.isArray(res?.files)?res.files:[],nextBinary=!!res?.binary,sections=splitUnifiedDiffByFile(nextDiff);sections.length>0&&sections[0]&&setExpandedDiffFiles(new Set([`${sections[0].path}#0`])),setDiffModal({commit,scopePath,compareWithWorkingTree,loading:!1,error:null,diff:nextDiff,files:nextFiles,binary:nextBinary})}catch(err){if(diffReqGenRef.current!==gen)return;setDiffModal({commit,scopePath,compareWithWorkingTree,loading:!1,error:err instanceof Error?err.message:String(err),diff:"",files:[],binary:!1})}},[projectId,sdk]),safeActiveIndex=commits.length>0?Math.min(Math.max(activeIndex,0),commits.length-1):-1;useEffect32(()=>{if(!expanded||safeActiveIndex<0||!listRef.current)return;listRef.current.querySelector('[data-active="true"]')?.scrollIntoView({block:"nearest"})},[expanded,safeActiveIndex]);let handleTimelineKeyDown=useCallback28(event=>{let nav=resolveListNavigationKey(event.key,safeActiveIndex,commits.length);if(nav.action==="move")event.preventDefault(),setActiveIndex(nav.nextIndex);else if(nav.action==="select"){let target=commits[nav.nextIndex];target&&(event.preventDefault(),openCommitDiff(target,queryPath??null,!1))}else nav.action==="escape"&&(event.preventDefault(),focusMonacoEditorInput())},[commits,openCommitDiff,queryPath,safeActiveIndex]),handleToggleDiffFile=useCallback28(sectionKey=>{setExpandedDiffFiles(prev=>{let next=new Set(prev);return next.has(sectionKey)?next.delete(sectionKey):next.add(sectionKey),next})},[]),diffSections=useMemo16(()=>diffModal&&!diffModal.loading?splitUnifiedDiffByFile(diffModal.diff):[],[diffModal]),statusByPath=useMemo16(()=>{let map=new Map;for(let f of diffModal?.files??[])map.set(f.path,f.status);return map},[diffModal]),scopeLabel=effectiveScope==="file"&&activePath?basename(activePath):t("timeline.scopeWorkspace");return jsxs44("section",{ref:sectionRef,className:"ce-timeline-section","aria-label":t("timeline.title"),children:[expanded&&jsx49(HostTooltip,{content:t("timeline.resizeTitle"),children:jsx49("div",{role:"separator","aria-orientation":"horizontal","aria-label":t("timeline.resizeAria"),"aria-valuemin":MIN_TIMELINE_HEIGHT,"aria-valuemax":computeMaxHeight(),"aria-valuenow":bodyHeight,tabIndex:0,className:"ce-timeline-resizer","data-resizing":resizing||void 0,onPointerDown:handleResizePointerDown,onDoubleClick:handleResizeDoubleClick,onKeyDown:handleResizeKeyDown})}),jsxs44("div",{className:"ce-timeline-header-row",children:[jsxs44("button",{type:"button",className:"ce-timeline-header-toggle","aria-expanded":expanded,onClick:()=>setExpanded(prev=>!prev),children:[expanded?jsx49(ChevronDown,{size:12,"aria-hidden":"true"}):jsx49(ChevronRight,{size:12,"aria-hidden":"true"}),jsx49(RotateCcwClock,{size:12,"aria-hidden":"true"}),jsx49("span",{className:"ce-timeline-title",children:t("timeline.title")}),jsx49(HostTooltip,{content:queryPath||t("timeline.scopeWorkspace"),children:jsx49("span",{className:"ce-timeline-scope-tag",children:scopeLabel})})]}),jsxs44("div",{className:"ce-timeline-header-actions",children:[expanded&&jsxs44(Fragment17,{children:[canUseFileScope&&jsx49(HostTooltip,{content:t(effectiveScope==="file"?"timeline.switchToWorkspace":"timeline.switchToFile"),children:jsx49("button",{type:"button",className:"ce-timeline-action-btn","data-active":effectiveScope==="workspace"||void 0,"aria-label":t(effectiveScope==="file"?"timeline.switchToWorkspace":"timeline.switchToFile"),onClick:handleToggleScope,children:effectiveScope==="file"?jsx49(FolderGit2,{size:12,"aria-hidden":"true"}):jsx49(FileCodeCorner,{size:12,"aria-hidden":"true"})})}),jsx49(HostTooltip,{content:t("timeline.refresh"),children:jsx49("button",{type:"button",className:"ce-timeline-action-btn","aria-label":t("timeline.refresh"),disabled:loading,onClick:()=>{fetchCommits({append:!1,skip:0})},children:jsx49(RefreshCw,{size:12,className:loading?"ce-spin":void 0,"aria-hidden":"true"})})})]}),commits.length>0&&jsx49("span",{className:"ce-timeline-count",children:commits.length})]})]}),expanded&&jsx49(TimelineCommitList,{listRef,bodyHeight,commits,loading,loadingMore,hasMore,error,safeActiveIndex,nowMs,onKeyDown:handleTimelineKeyDown,onSelectCommit:(commit,idx)=>{setActiveIndex(idx),openCommitDiff(commit,queryPath??null,!1)},onLoadMore:()=>{fetchCommits({append:!0,skip:commits.length})}}),diffModal&&jsx49(CommitDiffModal,{diffModal,diffSections,statusByPath,expandedDiffFiles,sdk,onClose:closeDiffModal,onToggleCompareWorkingTree:()=>{openCommitDiff(diffModal.commit,diffModal.scopePath,!diffModal.compareWithWorkingTree)},onToggleDiffFile:handleToggleDiffFile,onOpenFile})]})}import{Fragment as Fragment18,jsx as jsx50,jsxs as jsxs45}from"react/jsx-runtime";function FileTreeSidebar({projectId,sdk,actions}){let[tab,setTab]=useState29("files"),[filter,setFilter]=useState29(""),[focusedPath,setFocusedPath]=useState29(null),[inlineEdit,setInlineEdit]=useState29(null),[inlineDraft,setInlineDraft]=useState29(""),[inlineError,setInlineError]=useState29(""),[contextMenu,setContextMenu]=useState29(null),[clipboard,setClipboard]=useState29(null),[selectedPaths,setSelectedPaths]=useState29(()=>new Set),[dropTargetDir,setDropTargetDir]=useState29(null),[compareAnchorPath,setCompareAnchorPath]=useState29(null),[compareModal,setCompareModal]=useState29(null),[pendingConfirm,setPendingConfirm]=useState29(null),[confirmError,setConfirmError]=useState29(""),[mutating,setMutating]=useState29(!1),[outlineFocusSeq,setOutlineFocusSeq]=useState29(0),selectionAnchorRef=useRef28(null),dragPathsRef=useRef28([]),compareReqSeqRef=useRef28(0),compareCloseBtnRef=useRef28(null),rowRefs=useRef28(new Map),inlineInputRef=useRef28(null),contextMenuRef=useRef28(null),confirmDialogRef=useRef28(null),confirmCancelRef=useRef28(null),lastTriggerPathRef=useRef28(null);useEffect33(()=>actions.subscribeFocusOutline(()=>{setTab("files"),setOutlineFocusSeq(seq=>seq+1)}),[actions]),useEffect33(()=>{setClipboard(null),setSelectedPaths(new Set),selectionAnchorRef.current=null,dragPathsRef.current=[],setDropTargetDir(null),setCompareAnchorPath(null),setCompareModal(null)},[projectId]);let[pinned,togglePin]=actions.usePinnedFiles(projectId),{diagnostics}=actions.useProjectDiagnostics(projectId),{locale,t}=usePluginI18n(),editorTabs=actions.useEditorTabs(projectId),workspaceSearch=actions.useWorkspaceSearch(projectId),aiTouchedFiles=actions.useAiTouchedFiles(projectId),aiTouchedSet=useMemo17(()=>new Set(aiTouchedFiles.map(item=>item.path)),[aiTouchedFiles]),activeFilePath=editorTabs.state.activePath,onResetOverlays=useCallback29(()=>{setInlineEdit(null),setContextMenu(null),setPendingConfirm(null),setConfirmError(""),setMutating(!1)},[]),onResetFocus=useCallback29(()=>setFocusedPath(null),[]),onCloseContextMenu=useCallback29(()=>setContextMenu(null),[]),{dirCache,setDirCache,dirCacheRef,expanded,setExpanded,loadingDirs,expandingAll,gitFiles,error,refreshGenRef,fetchDir,refreshGit,refreshAll,toggleFolder,expandFolder,collapseFolder,handleExpandSubfolders,handleCollapseSubfolders,handleRefreshFolder,handleExpandAll,handleCollapseAll}=useFileTreeData({projectId,sdk,onResetOverlays,onResetFocus,onCloseContextMenu,t}),treeDiagnostics=useMemo17(()=>aggregateDiagnosticsByTreePath(diagnostics),[diagnostics]),gitMap=useMemo17(()=>{let map=new Map;for(let f of gitFiles)f?.path&&map.set(normalizeTreePath(f.path),f);return map},[gitFiles]),dirtyDirs=useMemo17(()=>{let set=new Set;for(let f of gitFiles){let parts=normalizeTreePath(String(f?.path||"")).split("/");for(let i=1;i<parts.length;i+=1)set.add(parts.slice(0,i).join("/"))}return set},[gitFiles]),visibleNodes=useMemo17(()=>flattenVisibleTree(dirCache,expanded,filter),[dirCache,expanded,filter]),visibleNodeByPath=useMemo17(()=>{let map=new Map;for(let node of visibleNodes)map.set(node.path,node);return map},[visibleNodes]),focusTreeRow=useCallback29(targetPath=>{targetPath&&(setFocusedPath(targetPath),requestAnimationFrame(()=>{let el=rowRefs.current.get(targetPath);el&&(el.focus(),el.scrollIntoView?.({block:"nearest"}))}))},[]);useEffect33(()=>{inlineEdit&&requestAnimationFrame(()=>{let input=inlineInputRef.current;if(input){if(input.focus(),inlineEdit.mode==="rename"&&!inlineEdit.isDirectory){let dotIdx=inlineEdit.originalName.lastIndexOf(".");if(dotIdx>0){input.setSelectionRange(0,dotIdx);return}}input.select()}})},[inlineEdit]),useEffect33(()=>{pendingConfirm&&requestAnimationFrame(()=>confirmCancelRef.current?.focus())},[pendingConfirm]);let{openContextMenu}=useFileTreeContextMenuState({contextMenu,setContextMenu,contextMenuRef,rowRefs,lastTriggerPathRef,selectionAnchorRef,setFocusedPath,setSelectedPaths,focusTreeRow}),{startInlineCreate,startInlineRename,requestDelete,performRename,performDelete,submitInlineEdit}=useFileTreeCrud({projectId,sdk,actions,editorTabs,focusedPath,activeFilePath,visibleNodeByPath,dirCacheRef,refreshGenRef,lastTriggerPathRef,inlineEdit,inlineDraft,mutating,fetchDir,expandFolder,refreshGit,focusTreeRow,setTab,setFilter,setExpanded,setDirCache,setContextMenu,setInlineEdit,setInlineDraft,setInlineError,setPendingConfirm,setConfirmError,setMutating,setFocusedPath,t}),revealPathInTree=useCallback29(async targetPath=>{let clean=normalizeTreePath(targetPath);if(!clean)return;setTab("files"),setFilter("");let ancestors=getAncestorDirs(clean);for(let dir of ancestors)dirCacheRef.current[dir]||await fetchDir(dir);setExpanded(prev=>{let next=new Set(prev);for(let dir of ancestors)next.add(dir);return next}),setSelectedPaths(new Set([clean])),selectionAnchorRef.current=clean,focusTreeRow(clean)},[dirCacheRef,fetchDir,focusTreeRow,setExpanded]),handleRevealActiveFile=useCallback29(async()=>{activeFilePath&&await revealPathInTree(activeFilePath)},[activeFilePath,revealPathInTree]);useEffect33(()=>actions.subscribeRevealInExplorer(targetPath=>{revealPathInTree(targetPath)}),[actions,revealPathInTree]);let{handleBatchAddToChat,handleAskAiPrompt,handleRunTestInTerminal,handleOpenCompare,handleFindInFolder,handleRevealInFileManager,handleOpenInTerminal,handleAddToChat}=useFileTreeContextActions({projectId,sdk,actions,workspaceSearch,compareModal,compareReqSeqRef,compareCloseBtnRef,lastTriggerPathRef,focusTreeRow,setContextMenu,setCompareModal,locale,t}),{requestBatchDelete,performBatchDelete,handleDropOnDir,handleCut,handleCopy,handlePaste,handleDuplicate}=useFileTreeClipboard({projectId,sdk,actions,editorTabs,clipboard,mutating,dirCacheRef,refreshGenRef,dragPathsRef,lastTriggerPathRef,selectionAnchorRef,fetchDir,refreshGit,focusTreeRow,setContextMenu,setClipboard,setSelectedPaths,setDropTargetDir,setExpanded,setDirCache,setPendingConfirm,setConfirmError,setMutating,t}),handleTreeKeyDown=useFileTreeKeyboard({projectId,actions,visibleNodes,visibleNodeByPath,focusedPath,clipboard,inlineEdit,pendingConfirm,contextMenu,focusTreeRow,expandFolder,collapseFolder,toggleFolder,startInlineRename,requestDelete,handleCut,handleCopy,handlePaste}),needle=filter.trim().toLowerCase(),filteredPinned=useMemo17(()=>needle?pinned.filter(p=>p.toLowerCase().includes(needle)):pinned,[pinned,needle]),firstVisiblePath=visibleNodes[0]?.path??null,effectiveFocusPath=focusedPath&&visibleNodeByPath.has(focusedPath)?focusedPath:firstVisiblePath,portalRoot=typeof document<"u"?document.body:null;return jsxs45("div",{"data-plugin-id":PLUGIN_ID,className:"ce-sidebar",children:[jsx50(FileTreeHeader,{tab,setTab,pinnedCount:pinned.length,filter,setFilter,selectedCount:selectedPaths.size,activeFilePath,expandingAll,onOpenSearch:actions.openSearchSurface,onClearSelection:()=>{setSelectedPaths(new Set),selectionAnchorRef.current=null},onCreateFile:()=>{startInlineCreate("create-file")},onCreateFolder:()=>{startInlineCreate("create-dir")},onRevealActive:()=>{handleRevealActiveFile()},onExpandAll:()=>{handleExpandAll()},onCollapseAll:handleCollapseAll,onRefreshAll:refreshAll,t}),error&&jsx50("div",{className:"ce-error",children:error}),tab==="files"&&jsxs45(Fragment18,{children:[jsx50(FileTreeList,{projectId,actions,visibleNodes,loadingDirs,expandingAll,needle,activeFilePath,focusedPath,effectiveFocusPath,selectedPaths,dropTargetDir,clipboard,inlineEdit,inlineDraft,inlineError,mutating,pinned,gitMap,dirtyDirs,treeDiagnostics,aiTouchedSet,rowRefs,inlineInputRef,selectionAnchorRef,dragPathsRef,handleTreeKeyDown,handleDropOnDir,openContextMenu,focusTreeRow,toggleFolder,handleExpandSubfolders,handleCollapseSubfolders,startInlineCreate,startInlineRename,submitInlineEdit,togglePin,setFilter,setFocusedPath,setSelectedPaths,setDropTargetDir,setInlineEdit,setInlineDraft,setInlineError,t}),jsx50(OutlinePanel,{activePath:activeFilePath,activeContent:activeFilePath?editorTabs.state.tabs.find(item=>item.path===activeFilePath)?.draftContent??"":"",sdk,projectId,focusRequestSeq:outlineFocusSeq,onSelectSymbol:sym=>{activeFilePath&&actions.openFileSurface(activeFilePath,sym.line,sym.column,projectId)}}),jsx50(TimelinePanel,{activePath:activeFilePath,sdk,projectId,onOpenFile:targetPath=>actions.openFileSurface(targetPath,1,1,projectId)})]}),tab==="pinned"&&jsx50(PinnedFilesList,{filteredPinned,aiTouchedFiles,needle,activeFilePath,setFilter,projectId,actions,gitMap,onTogglePin:togglePin}),contextMenu&&portalRoot&&jsx50(FileTreeContextMenu,{contextMenu,portalRoot,contextMenuRef,sdk,actions,projectId,clipboard,gitMap,selectedPaths,dirCacheRef,pinned,mutating,expandingAll,compareAnchorPath,setContextMenu,setCompareAnchorPath,togglePin,startInlineCreate:(...args)=>{startInlineCreate(...args)},startInlineRename,requestDelete,requestBatchDelete,handleCut,handleCopy,handlePaste,handleDuplicate:(...args)=>{handleDuplicate(...args)},handleFindInFolder,handleRevealInFileManager:path=>{handleRevealInFileManager(path)},handleOpenInTerminal:(...args)=>{handleOpenInTerminal(...args)},handleAddToChat:(...args)=>{handleAddToChat(...args)},handleBatchAddToChat:(...args)=>{handleBatchAddToChat(...args)},handleAskAiPrompt,handleRunTestInTerminal:(...args)=>{handleRunTestInTerminal(...args)},handleOpenCompare:(...args)=>{handleOpenCompare(...args)},handleExpandSubfolders,handleCollapseSubfolders,handleRefreshFolder}),pendingConfirm&&portalRoot&&jsx50(FileTreeConfirmDialog,{pendingConfirm,portalRoot,mutating,confirmError,confirmDialogRef,confirmCancelRef,lastTriggerPathRef,setPendingConfirm,focusTreeRow,performDelete,performBatchDelete,performRename}),compareModal&&portalRoot&&jsx50(FileTreeCompareModal,{compareModal,portalRoot,sdk,compareCloseBtnRef,lastTriggerPathRef,focusTreeRow,setCompareModal,handleOpenCompare:(...args)=>{handleOpenCompare(...args)}})]})}import{useCallback as useCallback31,useEffect as useEffect35,useMemo as useMemo23,useRef as useRef32,useState as useState33}from"react";import{useCallback as useCallback30,useEffect as useEffect34,useMemo as useMemo21,useRef as useRef30,useState as useState31}from"react";import{useMemo as useMemo20,useState as useState30}from"react";import{useMemo as useMemo18}from"react";var JS_KEYWORDS=new Set(["as","async","await","break","case","catch","class","const","continue","debugger","default","delete","do","else","enum","export","extends","false","finally","for","from","function","if","implements","import","in","instanceof","interface","let","new","null","of","private","protected","public","readonly","return","static","super","switch","this","throw","true","try","type","typeof","undefined","var","void","while","yield"]),YAML_LITERALS=new Set(["true","false","null","~","yes","no"]),YAML_CODE_VALUE_KEYS=new Set(["pattern","fix","regex"]);function pushToken(tokens,kind,text){if(!text)return;let last=tokens[tokens.length-1];last&&last.kind===kind?tokens[tokens.length-1]={kind,text:last.text+text}:tokens.push({kind,text})}function tokenizeCode(source,language){let tokens=[],isMarkup=language==="html",isCss=language==="css",tokenRe=/(\/\/[^\n]*|\/\*[\s\S]*?\*\/|<!--[\s\S]*?-->|"(?:\\.|[^"\\\n])*"|'(?:\\.|[^'\\\n])*'|`(?:\\.|[^`\\])*`|\$\$\$[A-Z0-9_]*|\$[A-Z][A-Z0-9_]*|<\/?[A-Za-z][A-Za-z0-9.:-]*|\b\d+(?:\.\d+)?(?:px|rem|em|vh|vw|%|ms|s)?\b|\b[A-Za-z_$][A-Za-z0-9_$-]*\b(?=\s*\()|\b[A-Za-z_$][A-Za-z0-9_-]*\b|[{}()[\].,:;?!=<>+\-*/&|^~]+)/gu,lastIdx=0;for(let match of source.matchAll(tokenRe)){let idx=match.index??0;idx>lastIdx&&pushToken(tokens,"plain",source.slice(lastIdx,idx));let text=match[0],kind="plain";text.startsWith("//")||text.startsWith("/*")||text.startsWith("<!--")?kind="comment":text.startsWith('"')||text.startsWith("'")||text.startsWith("`")?kind="string":text.startsWith("$$$")||/^\$[A-Z]/u.test(text)?kind="metavar":text.startsWith("<")?kind="tag":/^\d/u.test(text)?kind="number":isCss&&/^[a-z-]+$/u.test(text)&&source[idx+text.length]===":"||isMarkup&&/^[A-Za-z-]+$/u.test(text)&&source[idx+text.length]==="="?kind="key":!isCss&&!isMarkup&&JS_KEYWORDS.has(text)?kind="keyword":!isCss&&!isMarkup&&/^[A-Za-z_$]/u.test(text)&&source[idx+text.length]==="("?kind="func":/^[{}()[\].,:;?!=<>+\-*/&|^~]+$/u.test(text)&&(kind="punct"),pushToken(tokens,kind,text),lastIdx=idx+text.length}return lastIdx<source.length&&pushToken(tokens,"plain",source.slice(lastIdx)),tokens}function tokenizeYamlLine(line){let tokens=[];if(/^\s*#/u.test(line))return[{kind:"comment",text:line}];if(/^\s*---\s*$/u.test(line))return[{kind:"punct",text:line}];let rest=line,matchedKey="",keyMatch=/^(\s*(?:-\s+)?)([A-Za-z0-9_.-]+)(:)(\s*)/u.exec(rest);if(keyMatch)matchedKey=keyMatch[2]??"",pushToken(tokens,"punct",keyMatch[1]??""),pushToken(tokens,"key",matchedKey),pushToken(tokens,"punct",(keyMatch[3]??"")+(keyMatch[4]??"")),rest=rest.slice(keyMatch[0].length);else{let listMatch=/^(\s*-\s+)/u.exec(rest);listMatch&&(pushToken(tokens,"punct",listMatch[1]??""),rest=rest.slice(listMatch[0].length))}if(!rest)return tokens;let trimmed=rest.trim();if(trimmed.startsWith("#"))return pushToken(tokens,"comment",rest),tokens;if(trimmed.startsWith("'")&&trimmed.endsWith("'")||trimmed.startsWith('"')&&trimmed.endsWith('"'))return pushToken(tokens,"string",rest),tokens;if(YAML_LITERALS.has(trimmed.toLowerCase()))return pushToken(tokens,"keyword",rest),tokens;if(/^-?\d+(?:\.\d+)?$/u.test(trimmed))return pushToken(tokens,"number",rest),tokens;if(YAML_CODE_VALUE_KEYS.has(matchedKey)){for(let tok of tokenizeCode(rest,"typescript"))pushToken(tokens,tok.kind,tok.text);return tokens}let metaRe=/(\$\$\$[A-Z0-9_]*|\$[A-Z][A-Z0-9_]*)/gu,lastIdx=0,hasMeta=!1;for(let match of rest.matchAll(metaRe)){hasMeta=!0;let idx=match.index??0;idx>lastIdx&&pushToken(tokens,"string",rest.slice(lastIdx,idx)),pushToken(tokens,"metavar",match[0]),lastIdx=idx+match[0].length}return lastIdx<rest.length&&pushToken(tokens,hasMeta||matchedKey?"string":"plain",rest.slice(lastIdx)),tokens}function tokenizeAstSnippet(source,language){if(!source)return[];if(language==="yaml"){let lines=source.split(`
`),tokens=[];for(let i=0;i<lines.length;i+=1){i>0&&pushToken(tokens,"plain",`
`);for(let tok of tokenizeYamlLine(lines[i]??""))pushToken(tokens,tok.kind,tok.text)}return tokens}return tokenizeCode(source,language)}function classifyTestOutputLine(line){let trimmed=line.trim();return trimmed?/^(?:FAIL|Error:)/u.test(trimmed)||/\[(?:Noisy|Missing)\]/u.test(trimmed)?"fail":/^(?:PASS|ok\b)/u.test(trimmed)||/\b0 failed\b/u.test(trimmed)?"pass":/^(?:Help:|See also:)/u.test(trimmed)?"meta":/warning/iu.test(trimmed)?"warn":"plain":"plain"}import{jsx as jsx51,jsxs as jsxs46}from"react/jsx-runtime";function splitTokensByLine(tokens){let currentLine=[],lines=[currentLine];for(let tok of tokens){if(!tok.text.includes(`
`)){currentLine.push(tok);continue}let parts=tok.text.split(`
`);for(let i=0;i<parts.length;i+=1){i>0&&(currentLine=[],lines.push(currentLine));let part=parts[i];part&&part.length>0&&currentLine.push({kind:tok.kind,text:part})}}return lines}function AstCodeBlock({code,language,showLineNumbers=!1,className=""}){let lines=useMemo18(()=>splitTokensByLine(tokenizeAstSnippet(code,language)),[code,language]);return jsx51("pre",{className:`ce-ast-codeblock ${className}`.trim(),"data-lang":language,children:jsx51("code",{children:lines.map((lineTokens,lineIdx)=>jsxs46("span",{className:"ce-ast-codeblock-line",children:[showLineNumbers&&jsx51("span",{className:"ce-ast-codeblock-ln","aria-hidden":"true",children:lineIdx+1}),jsx51("span",{className:"ce-ast-codeblock-content",children:lineTokens.length===0?" ":lineTokens.map((tok,tokIdx)=>tok.kind==="plain"?tok.text:jsx51("span",{className:`ce-tok ce-tok--${tok.kind}`,children:tok.text},tokIdx))})]},lineIdx))})})}import{useMemo as useMemo19,useRef as useRef29}from"react";import{Fragment as Fragment19,jsx as jsx52,jsxs as jsxs47}from"react/jsx-runtime";function AstCodeEditor({value,onChange,language,placeholder,ariaLabel,minHeight=68,className="",onSubmitShortcut}){let preRef=useRef29(null),tokens=useMemo19(()=>tokenizeAstSnippet(value,language),[value,language]),handleKeyDown=ev=>{(ev.metaKey||ev.ctrlKey)&&ev.key==="Enter"&&onSubmitShortcut&&(ev.preventDefault(),onSubmitShortcut())};return jsxs47("div",{className:`ce-ast-editor-shell ${className}`.trim(),style:{minHeight:`${minHeight}px`},"data-lang":language,children:[jsx52("pre",{ref:preRef,className:"ce-ast-editor-highlight","aria-hidden":"true",children:value?jsxs47(Fragment19,{children:[tokens.map((tok,idx)=>tok.kind==="plain"?tok.text:jsx52("span",{className:`ce-tok ce-tok--${tok.kind}`,children:tok.text},idx)),value.endsWith(`
`)?" ":null]}):jsx52("span",{className:"ce-ast-editor-placeholder",children:placeholder??""})}),jsx52(HostTextarea,{className:"ce-ast-editor-input",value,"aria-label":ariaLabel,placeholder:"",spellCheck:!1,autoComplete:"off",autoCorrect:"off",autoCapitalize:"off",onKeyDown:handleKeyDown,onScroll:ev=>{preRef.current&&(preRef.current.scrollTop=ev.currentTarget.scrollTop,preRef.current.scrollLeft=ev.currentTarget.scrollLeft)},onChange:ev=>onChange(ev.target.value)})]})}import{Fragment as Fragment20,jsx as jsx53,jsxs as jsxs48}from"react/jsx-runtime";var LANGUAGE_SHORT_LABELS={typescript:"TS",tsx:"TSX",javascript:"JS",jsx:"JSX",css:"CSS",html:"HTML"};function AstRuleBuilderTab({draft,setDraft,builderError,previewing,previewResult,isPreviewStale,copiedYaml,onCopyYaml,onRunPreview,t}){let[exampleTab,setExampleTab]=useState30("invalid"),invalidCount=useMemo20(()=>splitExamples(draft.invalidExamplesText).length,[draft.invalidExamplesText]),validCount=useMemo20(()=>splitExamples(draft.validExamplesText).length,[draft.validExamplesText]),previewTestOutput=previewResult?.testOutput,testOutputLines=useMemo20(()=>previewTestOutput?previewTestOutput.split(`
`):[],[previewTestOutput]),exampleResults=previewResult?.exampleResults??[];return jsxs48("div",{className:"ce-ast-builder-split",children:[jsxs48("div",{className:"ce-ast-builder-editor",children:[jsxs48("div",{className:"ce-ast-meta-grid",children:[jsxs48("label",{className:"ce-modal-field ce-ast-meta-id",children:[jsx53("span",{className:"ce-modal-label",children:t("astRules.fieldId")}),jsx53("input",{type:"text",className:"ce-input ce-ast-mono-input",placeholder:"no-raw-eval",spellCheck:!1,value:draft.id,onChange:ev=>setDraft(prev=>({...prev,id:ev.target.value}))})]}),jsxs48("div",{className:"ce-modal-field ce-ast-meta-sev",children:[jsx53("span",{className:"ce-modal-label",children:t("astRules.fieldSeverity")}),jsx53("div",{className:"ce-ast-segmented",role:"radiogroup","aria-label":t("astRules.fieldSeverity"),children:["warning","error"].map(sev=>jsx53("button",{type:"button",role:"radio","aria-checked":draft.severity===sev,className:"ce-ast-seg-btn","data-active":draft.severity===sev,"data-tone":sev,onClick:()=>setDraft(prev=>({...prev,severity:sev})),children:sev},sev))})]})]}),jsxs48("div",{className:"ce-modal-field",children:[jsx53("span",{className:"ce-modal-label",children:t("astRules.fieldLanguage")}),jsx53("div",{className:"ce-ast-segmented ce-ast-segmented--langs",role:"radiogroup","aria-label":t("astRules.fieldLanguage"),children:AST_RULE_LANGUAGES.map(lang=>jsx53(HostTooltip,{content:lang,children:jsx53("button",{type:"button",role:"radio","aria-checked":draft.language===lang,className:"ce-ast-seg-btn","data-active":draft.language===lang,onClick:()=>setDraft(prev=>({...prev,language:lang})),children:LANGUAGE_SHORT_LABELS[lang]})},lang))})]}),jsxs48("label",{className:"ce-modal-field",children:[jsx53("span",{className:"ce-modal-label",children:t("astRules.fieldMessage")}),jsx53("input",{type:"text",className:"ce-input",placeholder:t("astRules.messagePlaceholder"),value:draft.message,onChange:ev=>setDraft(prev=>({...prev,message:ev.target.value}))})]}),jsxs48("div",{className:"ce-modal-field",children:[jsxs48("div",{className:"ce-ast-field-label-row",children:[jsx53("span",{className:"ce-modal-label",children:t("astRules.fieldBeforeCode")}),jsx53("span",{className:"ce-ast-field-hint",children:t("astRules.metavarHint")})]}),jsx53(AstCodeEditor,{value:draft.beforeCode,onChange:next=>setDraft(prev=>({...prev,beforeCode:next})),language:draft.language,placeholder:t("astRules.beforePlaceholder"),ariaLabel:t("astRules.fieldBeforeCode"),minHeight:60,onSubmitShortcut:onRunPreview})]}),jsxs48("div",{className:"ce-modal-field",children:[jsxs48("div",{className:"ce-ast-field-label-row",children:[jsx53("span",{className:"ce-modal-label",children:t("astRules.fieldAfterCode")}),jsxs48("button",{type:"button",role:"switch","aria-checked":draft.removeMatch,className:"ce-ast-remove-toggle","data-active":draft.removeMatch,onClick:()=>setDraft(prev=>({...prev,removeMatch:!prev.removeMatch})),children:[jsx53(Trash,{size:11,"aria-hidden":"true"}),jsx53("span",{children:t("astRules.removeMatchToggle")})]})]}),draft.removeMatch?jsxs48("div",{className:"ce-ast-remove-mode-box",children:[jsx53(Trash,{size:13,"aria-hidden":"true"}),jsx53("span",{children:t("astRules.removeMatchHint")})]}):jsx53(AstCodeEditor,{value:draft.afterCode,onChange:next=>setDraft(prev=>({...prev,afterCode:next,removeMatch:!1})),language:draft.language,placeholder:t("astRules.afterPlaceholder"),ariaLabel:t("astRules.fieldAfterCode"),minHeight:48,onSubmitShortcut:onRunPreview})]}),jsxs48("div",{className:"ce-ast-examples-box",children:[jsx53("div",{className:"ce-ast-examples-head",children:jsxs48("div",{className:"ce-ast-example-tabs",role:"tablist","aria-label":t("astRules.testExamplesSection"),onKeyDown:ev=>{(ev.key==="ArrowLeft"||ev.key==="ArrowRight")&&(ev.preventDefault(),setExampleTab(prev=>prev==="invalid"?"valid":"invalid"))},children:[jsxs48("button",{type:"button",role:"tab","aria-selected":exampleTab==="invalid",className:"ce-ast-example-tab","data-active":exampleTab==="invalid",onClick:()=>setExampleTab("invalid"),children:[jsx53("span",{className:"ce-ast-dot ce-ast-dot--invalid","aria-hidden":"true"}),jsx53("span",{children:t("astRules.invalidExamplesTitle")}),jsx53("span",{className:"ce-ast-tab-count",children:invalidCount})]}),jsxs48("button",{type:"button",role:"tab","aria-selected":exampleTab==="valid",className:"ce-ast-example-tab","data-active":exampleTab==="valid",onClick:()=>setExampleTab("valid"),children:[jsx53("span",{className:"ce-ast-dot ce-ast-dot--valid","aria-hidden":"true"}),jsx53("span",{children:t("astRules.validExamplesTitle")}),jsx53("span",{className:"ce-ast-tab-count",children:validCount})]})]})}),exampleTab==="invalid"?jsx53(AstCodeEditor,{value:draft.invalidExamplesText,onChange:next=>setDraft(prev=>({...prev,invalidExamplesText:next})),language:draft.language,placeholder:t("astRules.beforePlaceholder"),ariaLabel:t("astRules.fieldInvalidExamples"),minHeight:96,onSubmitShortcut:onRunPreview}):jsx53(AstCodeEditor,{value:draft.validExamplesText,onChange:next=>setDraft(prev=>({...prev,validExamplesText:next})),language:draft.language,placeholder:t("astRules.examplesPlaceholder"),ariaLabel:t("astRules.fieldValidExamples"),minHeight:96,onSubmitShortcut:onRunPreview})]})]}),jsxs48("div",{className:"ce-ast-builder-preview-pane",children:[builderError&&jsx53("div",{className:"ce-ext-error-note",role:"alert",children:builderError}),previewing?jsx53("div",{className:"ce-ast-preview-empty",children:jsx53("span",{children:t("astRules.previewRunningHint")})}):previewResult?jsxs48("div",{className:"ce-ast-preview-card",children:[jsxs48("div",{className:"ce-ast-preview-head",children:[jsxs48("div",{className:"ce-ast-preview-status",children:[previewResult.testPassed?jsx53(CircleCheck,{size:15,className:"ce-ast-status-icon ce-ast-status-icon--pass","aria-hidden":"true"}):jsx53(CircleX,{size:15,className:"ce-ast-status-icon ce-ast-status-icon--fail","aria-hidden":"true"}),jsx53("strong",{children:t("astRules.previewTestLabel")}),jsx53("span",{className:`ce-ast-badge ${previewResult.testPassed?"ce-ast-badge--zero":"ce-ast-badge--error"}`,children:previewResult.testPassed?t("astRules.testPassed"):t("astRules.testFailed")}),jsx53("span",{className:`ce-ast-badge ${previewResult.blastRadiusWarning?"ce-ast-badge--warning":""}`,children:t("astRules.blastRadiusCount",{count:previewResult.blastRadiusCount})})]}),jsxs48("button",{type:"button",className:"ce-btn ce-btn-outline",onClick:onCopyYaml,children:[copiedYaml?jsx53(Check,{size:12,"aria-hidden":"true"}):jsx53(Copy,{size:12,"aria-hidden":"true"}),jsx53("span",{children:t(copiedYaml?"extensions.copied":"astRules.copyYaml")})]})]}),isPreviewStale&&jsxs48("div",{className:"ce-ast-stale-banner",role:"status",children:[jsx53("span",{children:t("astRules.previewStaleHint")}),jsxs48("button",{type:"button",className:"ce-ast-stale-refresh",onClick:onRunPreview,children:[jsx53(RefreshCw,{size:11,"aria-hidden":"true"}),jsx53("span",{children:t("astRules.refreshPreview")})]})]}),previewResult.blastRadiusWarning&&jsxs48("div",{className:"ce-ast-blast-warning",role:"alert",children:[jsx53(TriangleExclamationPoint,{size:14,className:"ce-ast-blast-warning-icon","aria-hidden":"true"}),jsx53("span",{children:t("astRules.blastRadiusWarning",{count:previewResult.blastRadiusCount,threshold:AST_RULES_BLAST_RADIUS_THRESHOLD})})]}),exampleResults.length>0&&jsxs48("div",{className:"ce-ast-output-card",children:[jsxs48("div",{className:"ce-ast-output-card-head",children:[jsx53("span",{className:"ce-ast-output-card-title",children:t("astRules.exampleRewriteTitle")}),jsx53("span",{className:"ce-ast-badge",children:exampleResults.length})]}),jsx53("div",{className:"ce-ast-example-results",children:exampleResults.map((item,idx)=>{let statusBadge=item.matched?item.after===null?{cls:"",text:t("astRules.exampleMatchedNoFix")}:item.changed?{cls:"ce-ast-badge--zero",text:t("astRules.exampleRewritten")}:{cls:"ce-ast-badge--warning",text:t("astRules.exampleUnchanged")}:{cls:"ce-ast-badge--error",text:t("astRules.exampleNotMatched")};return jsxs48("div",{className:"ce-ast-example-result-item",children:[jsxs48("div",{className:"ce-ast-example-result-head",children:[jsxs48("span",{className:"ce-ast-example-index",children:["#",idx+1]}),jsx53("span",{className:`ce-ast-badge ${statusBadge.cls}`,children:statusBadge.text})]}),jsxs48("div",{className:"ce-ast-diff-block ce-ast-diff-block--before",children:[jsx53("span",{className:"ce-ast-diff-tag",children:"Before"}),jsx53(AstCodeBlock,{code:item.before,language:draft.language,className:"ce-ast-diff-code"})]}),item.matched&&item.after!==null?jsxs48(Fragment20,{children:[jsx53("div",{className:"ce-ast-diff-arrow","aria-hidden":"true",children:jsx53(ArrowDown,{size:11})}),jsxs48("div",{className:"ce-ast-diff-block ce-ast-diff-block--after",children:[jsx53("span",{className:"ce-ast-diff-tag",children:"After"}),item.after.trim()===""?jsx53("span",{className:"ce-ast-diff-deleted",children:t("astRules.exampleDeleted")}):jsx53(AstCodeBlock,{code:item.after,language:draft.language,className:"ce-ast-diff-code"})]})]}):item.matched?jsx53("p",{className:"ce-ast-diff-hint",children:t("astRules.exampleNoFixHint")}):null]},idx)})})]}),jsxs48("div",{className:"ce-ast-output-card",children:[jsxs48("div",{className:"ce-ast-output-card-head",children:[jsx53("span",{className:"ce-ast-output-card-title",children:t("astRules.ruleYamlTitle")}),jsx53("span",{className:"ce-ast-badge",children:"YAML"})]}),jsx53(AstCodeBlock,{code:previewResult.yaml,language:"yaml",showLineNumbers:!0,className:"ce-ast-yaml-preview"})]}),testOutputLines.length>0&&jsxs48("details",{className:"ce-ast-output-card ce-ast-output-card--test","data-status":previewResult.testPassed?"pass":"fail",open:!previewResult.testPassed,children:[jsx53("summary",{className:"ce-ast-output-card-head ce-ast-output-card-summary",children:jsx53("span",{className:"ce-ast-output-card-title",children:t("astRules.testOutputTitle")})}),jsx53("pre",{className:"ce-ast-test-output",children:testOutputLines.map((line,idx)=>jsx53("span",{className:`ce-ast-test-line ce-ast-test-line--${classifyTestOutputLine(line)}`,children:line||" "},idx))})]}),previewResult.sampleMatches.length>0&&jsxs48("div",{className:"ce-ast-output-card",children:[jsxs48("div",{className:"ce-ast-output-card-head",children:[jsx53("span",{className:"ce-ast-output-card-title",children:t("astRules.sampleMatchesLabel")}),jsx53("span",{className:"ce-ast-badge",children:previewResult.sampleMatches.length})]}),jsx53("div",{className:"ce-ast-samples-list",children:previewResult.sampleMatches.map((match,idx)=>jsxs48("div",{className:"ce-ast-sample-item",children:[jsxs48("div",{className:"ce-ast-sample-loc-row",children:[jsx53("span",{className:"ce-ast-sample-file",children:match.filePath}),jsxs48("span",{className:"ce-ast-sample-line",children:[":",match.line]})]}),jsx53(AstCodeBlock,{code:match.snippet,language:draft.language,className:"ce-ast-sample-code"})]},`${match.filePath}:${match.line}:${idx}`))})]})]}):jsxs48("div",{className:"ce-ast-preview-empty",children:[jsx53(Play,{size:18,"aria-hidden":"true"}),jsx53("span",{children:t("astRules.previewEmptyHint")})]})]})]})}import{jsx as jsx54,jsxs as jsxs49}from"react/jsx-runtime";function AstRuleCard({rule,enabled,localNote,noteValue,isSaving,expanded,onToggleExpanded,onToggleEnabled,onChangeNote,onSaveNote,onLoadInBuilder,t}){let invalidExamples=rule.examples?.invalid??[],validExamples=rule.examples?.valid??[],hasExamples=invalidExamples.length>0||validExamples.length>0,hasNote=localNote.trim().length>0;return jsxs49("div",{className:"ce-ast-rule-card","data-enabled":enabled,"data-expanded":expanded,children:[jsxs49("div",{className:"ce-ast-rule-head",children:[jsxs49("div",{className:"ce-ast-rule-meta",children:[jsx54("span",{className:"ce-ast-rule-id",children:rule.id}),jsx54("span",{className:"ce-ast-badge",children:rule.language}),jsx54("span",{className:`ce-ast-badge ${rule.severity==="error"?"ce-ast-badge--error":"ce-ast-badge--warning"}`,children:rule.severity}),jsx54("span",{className:`ce-ast-badge ${rule.fixStrategy==="deterministic"?"ce-ast-badge--zero":"ce-ast-badge--ai"}`,children:rule.fixStrategy==="deterministic"?t("astRules.badgeZeroToken"):t("astRules.badgeAiFix")}),hasNote&&!expanded&&jsx54(HostTooltip,{content:localNote,children:jsxs49("span",{className:"ce-ast-badge ce-ast-badge--note",children:[jsx54(StickyNote,{size:10,"aria-hidden":"true"}),jsx54("span",{className:"ce-ast-note-chip-text",children:localNote})]})})]}),jsx54("button",{type:"button",role:"switch","aria-checked":enabled,"aria-label":t("astRules.toggleRuleAria",{id:rule.id}),disabled:isSaving,className:"ce-ext-switch","data-checked":enabled,onClick:onToggleEnabled,children:jsx54("span",{className:"ce-ext-switch-thumb"})})]}),jsxs49("div",{className:"ce-ast-rule-body-row",children:[jsx54("p",{className:"ce-ast-rule-msg",children:rule.message}),jsxs49("div",{className:"ce-ast-rule-actions",children:[jsxs49("button",{type:"button",className:"ce-ast-inline-btn","aria-expanded":expanded,onClick:onToggleExpanded,children:[expanded?jsx54(ChevronUp,{size:12,"aria-hidden":"true"}):jsx54(ChevronDown,{size:12,"aria-hidden":"true"}),jsx54("span",{children:t(expanded?"astRules.hideExamples":"astRules.showExamples")})]}),jsxs49("button",{type:"button",className:"ce-ast-inline-btn",onClick:()=>onLoadInBuilder(rule),children:[jsx54(Sparkles,{size:11,"aria-hidden":"true"}),jsx54("span",{children:t("astRules.loadInBuilder")})]})]})]}),expanded&&jsxs49("div",{className:"ce-ast-example-panel",children:[jsxs49("div",{className:"ce-ast-detail-meta",children:[rule.note&&jsx54("p",{className:"ce-ast-rule-note",children:rule.note}),jsx54("span",{className:"ce-ast-rule-source",children:rule.sourcePath})]}),hasExamples&&jsxs49("div",{className:"ce-ast-examples-grid",children:[invalidExamples.length>0&&jsxs49("div",{className:"ce-ast-example-box ce-ast-example-box--invalid",children:[jsx54("div",{className:"ce-ast-example-title",children:t("astRules.invalidExamplesTitle")}),jsx54("div",{className:"ce-ast-example-list",children:invalidExamples.map((snippet,idx)=>jsx54(AstCodeBlock,{code:snippet,language:rule.language,className:"ce-ast-example-code"},`inv-${idx}`))})]}),validExamples.length>0&&jsxs49("div",{className:"ce-ast-example-box ce-ast-example-box--valid",children:[jsx54("div",{className:"ce-ast-example-title",children:t("astRules.validExamplesTitle")}),jsx54("div",{className:"ce-ast-example-list",children:validExamples.map((snippet,idx)=>jsx54(AstCodeBlock,{code:snippet,language:rule.language,className:"ce-ast-example-code"},`val-${idx}`))})]})]}),rule.yamlSnippet&&jsxs49("details",{className:"ce-ast-yaml-details",children:[jsx54("summary",{className:"ce-ast-yaml-summary",children:t("astRules.ruleYamlTitle")}),jsx54(AstCodeBlock,{code:rule.yamlSnippet,language:"yaml",showLineNumbers:!0,className:"ce-ast-yaml-preview"})]}),jsxs49("div",{className:"ce-ast-note-row",children:[jsx54("input",{type:"text",className:"ce-input",placeholder:t("astRules.localNotePlaceholder"),"aria-label":t("astRules.localNoteAria",{id:rule.id}),value:noteValue,maxLength:500,onChange:ev=>onChangeNote(ev.target.value)}),jsx54("button",{type:"button",className:"ce-btn ce-btn-outline",disabled:isSaving||noteValue===localNote,onClick:onSaveNote,children:t(isSaving?"customLsp.saving":"extensions.save")})]})]})]})}import{Fragment as Fragment21,jsx as jsx55,jsxs as jsxs50}from"react/jsx-runtime";function AstRulesModal({projectId,onClose,initialTab="rules",initialDraft}){let{t}=usePluginI18n(),[activeTab,setActiveTab]=useState31(initialTab),[rules,setRules]=useState31([]),[configSource,setConfigSource]=useState31("builtin"),[preferences,setPreferences]=useState31([]),[loading,setLoading]=useState31(!1),[loadError,setLoadError]=useState31(""),[savingRuleIds,setSavingRuleIds]=useState31(()=>new Set),[expandedRuleIds,setExpandedRuleIds]=useState31(()=>new Set),[saveError,setSaveError]=useState31(""),[noteDrafts,setNoteDrafts]=useState31({}),[searchQuery,setSearchQuery]=useState31(""),[filterMode,setFilterMode]=useState31("all"),[draft,setDraft]=useState31(()=>({...createEmptyRuleBuilderDraft(),...initialDraft??{}})),[builderError,setBuilderError]=useState31(""),[previewing,setPreviewing]=useState31(!1),[previewResult,setPreviewResult]=useState31(null),[lastPreviewedDraftJson,setLastPreviewedDraftJson]=useState31(null),[copiedYaml,setCopiedYaml]=useState31(!1),mountedRef=useRef30(!0),loadAbortRef=useRef30(null),previewAbortRef=useRef30(null),copiedTimerRef=useRef30(null);useEffect34(()=>(mountedRef.current=!0,()=>{mountedRef.current=!1,loadAbortRef.current?.abort(),previewAbortRef.current?.abort(),copiedTimerRef.current!==null&&(clearTimeout(copiedTimerRef.current),copiedTimerRef.current=null)}),[]);let loadRulesAndPrefs=useCallback30(async()=>{if(!projectId)return;loadAbortRef.current?.abort();let controller=new AbortController;loadAbortRef.current=controller,setLoading(!0),setLoadError("");try{let[catalog,prefsResp]=await Promise.all([fetchAstRulesCatalog(projectId,controller.signal),fetchAstRulePreferences(projectId,controller.signal)]);if(controller.signal.aborted||!mountedRef.current)return;setRules(catalog.rules),setConfigSource(catalog.configSource),setPreferences(prefsResp.preferences);let nextDrafts={};for(let pref of prefsResp.preferences)nextDrafts[pref.ruleId]=pref.localNote;setNoteDrafts(nextDrafts)}catch(err){if(controller.signal.aborted||!mountedRef.current)return;setLoadError(err instanceof Error?err.message:t("astRules.loadFailed"))}finally{!controller.signal.aborted&&mountedRef.current&&setLoading(!1)}},[projectId,t]);useEffect34(()=>{loadRulesAndPrefs()},[loadRulesAndPrefs]),useEffect34(()=>{let onKeyDown=ev=>{ev.isComposing||ev.defaultPrevented||ev.key==="Escape"&&(ev.preventDefault(),onClose())};return window.addEventListener("keydown",onKeyDown),()=>window.removeEventListener("keydown",onKeyDown)},[onClose]);let mergedRules=useMemo21(()=>mergeRulesWithPreferences(rules,preferences),[rules,preferences]),filteredRules=useMemo21(()=>{let needle=searchQuery.trim().toLowerCase();return mergedRules.filter(({rule,enabled,localNote})=>filterMode==="deterministic"&&rule.fixStrategy!=="deterministic"||filterMode==="ai-assisted"&&rule.fixStrategy!=="ai-assisted"||filterMode==="disabled"&&enabled?!1:needle?rule.id.toLowerCase().includes(needle)||rule.message.toLowerCase().includes(needle)||rule.language.toLowerCase().includes(needle)||localNote.toLowerCase().includes(needle):!0)},[mergedRules,searchQuery,filterMode]),isPreviewStale=useMemo21(()=>!!previewResult&&lastPreviewedDraftJson!==JSON.stringify(draft),[draft,lastPreviewedDraftJson,previewResult]),persistPreference=useCallback30(async(ruleId,enabled,localNote)=>{if(projectId){setSavingRuleIds(prev=>{let next=new Set(prev);return next.add(ruleId),next}),setSaveError("");try{let saved=await upsertAstRulePreference(projectId,ruleId,{enabled,localNote});if(!mountedRef.current)return;setPreferences(prev=>prev.some(item=>item.ruleId===saved.ruleId)?prev.map(item=>item.ruleId===saved.ruleId?saved:item):[...prev,saved]),setNoteDrafts(prev=>({...prev,[saved.ruleId]:saved.localNote}))}catch(err){if(!mountedRef.current)return;setSaveError(err instanceof Error?err.message:t("astRules.saveFailed"))}finally{mountedRef.current&&setSavingRuleIds(prev=>{if(!prev.has(ruleId))return prev;let next=new Set(prev);return next.delete(ruleId),next})}}},[projectId,t]),handleTestAndPreview=useCallback30(async()=>{if(!projectId||previewing)return;let validation=validateAstRuleBuilderInput(draft);if(!validation.ok){let errorMap={invalidId:t("astRules.errInvalidId"),requiredFields:t("astRules.errMessageRequired"),beforeCodeRequired:t("astRules.errBeforeCodeRequired")};setBuilderError(errorMap[validation.error]);return}previewAbortRef.current?.abort();let controller=new AbortController;previewAbortRef.current=controller;let draftSnapshot=JSON.stringify(draft);setBuilderError(""),setPreviewing(!0);try{let result=await previewAstRule(projectId,validation.payload,controller.signal);if(controller.signal.aborted||!mountedRef.current)return;setPreviewResult(result),setLastPreviewedDraftJson(draftSnapshot)}catch(err){if(controller.signal.aborted||!mountedRef.current)return;setBuilderError(err instanceof Error?err.message:t("astRules.previewFailed"))}finally{!controller.signal.aborted&&mountedRef.current&&setPreviewing(!1)}},[draft,previewing,projectId,t]),handleToggleRuleExpanded=useCallback30(ruleId=>{setExpandedRuleIds(prev=>{let next=new Set(prev);return next.has(ruleId)?next.delete(ruleId):next.add(ruleId),next})},[]),handleLoadRuleInBuilder=useCallback30(rule=>{let invalidList=rule.examples?.invalid??[],validList=rule.examples?.valid??[];setDraft({id:`${rule.id}-custom`,language:rule.language,severity:rule.severity==="error"?"error":"warning",message:rule.message,beforeCode:rule.rulePattern??invalidList[0]??"",afterCode:rule.ruleFix??"",removeMatch:rule.ruleFix==="",validExamplesText:validList.join(`

`),invalidExamplesText:invalidList.join(`

`)}),setBuilderError(""),setPreviewResult(null),setLastPreviewedDraftJson(null),setActiveTab("builder")},[]),handleCopyYaml=useCallback30(async()=>{if(previewResult?.yaml)try{if(await copyText(previewResult.yaml),!mountedRef.current)return;setCopiedYaml(!0),copiedTimerRef.current!==null&&clearTimeout(copiedTimerRef.current),copiedTimerRef.current=setTimeout(()=>{copiedTimerRef.current=null,mountedRef.current&&setCopiedYaml(!1)},1600)}catch{}},[previewResult]);return jsx55("div",{className:"ce-modal-backdrop","data-plugin-id":PLUGIN_ID,role:"presentation",onMouseDown:ev=>{ev.target===ev.currentTarget&&onClose()},children:jsxs50("div",{className:"ce-modal-dialog ce-modal-dialog--ast-rules",role:"dialog","aria-modal":"true","aria-label":t("astRules.modalTitle"),children:[jsxs50("div",{className:"ce-modal-header ce-ast-header",children:[jsxs50("div",{className:"ce-modal-title-group",children:[jsx55(Sparkles,{size:15,className:"ce-ext-card-icon","aria-hidden":"true"}),jsx55("h3",{className:"ce-modal-title",children:t("astRules.modalTitle")}),jsx55("span",{className:"ce-ast-badge",children:configSource})]}),jsxs50("div",{className:"ce-ast-header-tabs",role:"tablist","aria-label":t("astRules.tabsAria"),onKeyDown:ev=>{(ev.key==="ArrowRight"||ev.key==="ArrowLeft")&&(ev.preventDefault(),setActiveTab(prev=>prev==="rules"?"builder":"rules"))},children:[jsxs50("button",{type:"button",role:"tab","aria-selected":activeTab==="rules",tabIndex:activeTab==="rules"?0:-1,className:"ce-ast-header-tab","data-active":activeTab==="rules",onClick:()=>setActiveTab("rules"),children:[jsx55("span",{children:t("astRules.tabRules")}),mergedRules.length>0&&jsx55("span",{className:"ce-ast-tab-count",children:mergedRules.length})]}),jsx55("button",{type:"button",role:"tab","aria-selected":activeTab==="builder",tabIndex:activeTab==="builder"?0:-1,className:"ce-ast-header-tab","data-active":activeTab==="builder",onClick:()=>setActiveTab("builder"),children:jsx55("span",{children:t("astRules.tabBuilder")})})]}),jsxs50("div",{className:"ce-ast-header-actions",children:[activeTab==="rules"&&jsx55(HostTooltip,{content:t("astRules.refresh"),children:jsx55("button",{type:"button",className:"ce-icon-btn",disabled:loading||!projectId,onClick:()=>{loadRulesAndPrefs()},"aria-label":t("astRules.refresh"),children:jsx55(RefreshCw,{size:13,"aria-hidden":"true"})})}),jsx55("button",{type:"button",className:"ce-icon-btn",onClick:onClose,"aria-label":t("astRules.close"),children:jsx55(X,{size:14,"aria-hidden":"true"})})]})]}),jsx55("div",{className:`ce-modal-body ${activeTab==="builder"?"ce-modal-body--split":""}`,children:projectId?activeTab==="rules"?jsxs50(Fragment21,{children:[jsxs50("div",{className:"ce-ast-toolbar",children:[jsxs50("div",{className:"ce-ast-search-wrap",children:[jsx55(Search,{size:13,className:"ce-ast-search-icon","aria-hidden":"true"}),jsx55("input",{type:"search",className:"ce-input ce-ast-search-input",placeholder:t("astRules.searchPlaceholder"),"aria-label":t("astRules.searchPlaceholder"),value:searchQuery,onChange:ev=>setSearchQuery(ev.target.value)})]}),jsx55("div",{className:"ce-ast-pills",role:"radiogroup","aria-label":t("astRules.filterAria"),children:[["all",t("astRules.filterAll")],["deterministic",t("astRules.badgeZeroToken")],["ai-assisted",t("astRules.badgeAiFix")],["disabled",t("astRules.filterDisabled")]].map(([mode,label])=>jsx55("button",{type:"button",role:"radio","aria-checked":filterMode===mode,className:"ce-ast-pill","data-active":filterMode===mode,onClick:()=>setFilterMode(mode),children:label},mode))}),jsxs50("span",{className:"ce-ast-count",children:[filteredRules.length," / ",mergedRules.length]})]}),loadError&&jsx55("div",{className:"ce-ext-error-note",role:"alert",children:loadError}),saveError&&jsx55("div",{className:"ce-ext-error-note",role:"alert",children:saveError}),loading?jsx55("div",{className:"ce-problems-empty",children:t("astRules.loading")}):mergedRules.length===0?jsx55("div",{className:"ce-problems-empty",children:t("astRules.emptyRules")}):filteredRules.length===0?jsx55("div",{className:"ce-problems-empty",children:t("astRules.noMatchingRules")}):jsx55("div",{className:"ce-ast-rules-list",children:filteredRules.map(({rule,enabled,localNote})=>{let noteValue=noteDrafts[rule.id]??localNote,isSaving=savingRuleIds.has(rule.id);return jsx55(AstRuleCard,{rule,enabled,localNote,noteValue,isSaving,expanded:expandedRuleIds.has(rule.id),onToggleExpanded:()=>handleToggleRuleExpanded(rule.id),onToggleEnabled:()=>{persistPreference(rule.id,!enabled,noteValue)},onChangeNote:next=>setNoteDrafts(prev=>({...prev,[rule.id]:next})),onSaveNote:()=>{persistPreference(rule.id,enabled,noteValue)},onLoadInBuilder:handleLoadRuleInBuilder,t},rule.id)})})]}):jsx55(AstRuleBuilderTab,{draft,setDraft,builderError,previewing,previewResult,isPreviewStale,copiedYaml,onCopyYaml:()=>{handleCopyYaml()},onRunPreview:()=>{handleTestAndPreview()},t}):jsx55("div",{className:"ce-problems-empty",children:t("astRules.noProject")})}),jsxs50("div",{className:"ce-modal-footer ce-ast-footer",children:[activeTab==="builder"?jsxs50("div",{className:"ce-ast-footer-primary",children:[jsxs50("button",{type:"button",className:"ce-btn ce-btn-primary",disabled:previewing||!projectId,onClick:()=>{handleTestAndPreview()},children:[jsx55(Play,{size:12,"aria-hidden":"true"}),jsx55("span",{children:t(previewing?"astRules.previewing":"astRules.testAndPreview")})]}),jsx55("kbd",{className:"ce-ast-kbd",children:"Ctrl+Enter"})]}):jsx55("span",{className:"ce-ast-footer-hint",children:t("astRules.localPrefsCaption")}),jsx55("div",{className:"ce-modal-footer-right",children:jsx55("button",{type:"button",className:"ce-btn ce-btn-outline",onClick:onClose,children:t("astRules.close")})})]})]})})}function classifyDiagnosticSource(diag){let src=(diag.source??"").toLowerCase(),srv=(diag.serverId??"").toLowerCase();return src==="oxc"||src==="oxlint"||srv==="oxlint"||srv==="oxlint-workspace"?"oxlint":src==="ast-grep"||srv==="ast-grep"?"ast-grep":src==="ts"||src==="typescript"||srv==="typescript"?"typescript":"other"}function filterDiagnostics(diagnostics,criteria){let q=criteria.query.trim().toLowerCase();return diagnostics.filter(item=>!(criteria.severity!=="all"&&item.severity!==criteria.severity||criteria.source!=="all"&&classifyDiagnosticSource(item)!==criteria.source||q&&!`${item.path} ${item.code??""} ${item.source??""} ${item.message}`.toLowerCase().includes(q)))}function splitDirAndName(filePath){let normalized=filePath.replace(/\\/gu,"/"),slashIdx=normalized.lastIndexOf("/");return slashIdx<0?{dir:"",name:normalized}:{dir:normalized.slice(0,slashIdx+1),name:normalized.slice(slashIdx+1)}}function formatRuleGroupKey(item){let src=item.source?.trim()||item.serverId?.trim()||"",code=item.code!==void 0?String(item.code).trim():"";return src&&code?`${src} \xB7 ${code}`:code||src||"diagnostic"}function groupDiagnostics(diagnostics,options){let map=new Map;if(options.groupBy==="file"){for(let item of diagnostics){let list=map.get(item.path)??[];list.push(item),map.set(item.path,list)}return[...map.entries()].sort(([a],[b])=>a===options.currentFilePath?-1:b===options.currentFilePath?1:a.localeCompare(b)).map(([path,items])=>{let{dir,name}=splitDirAndName(path);return{key:path,label:name,dir,items}})}for(let item of diagnostics){let ruleKey=formatRuleGroupKey(item),list=map.get(ruleKey)??[];list.push(item),map.set(ruleKey,list)}return[...map.entries()].sort(([keyA,listA],[keyB,listB])=>listB.length!==listA.length?listB.length-listA.length:keyA.localeCompare(keyB)).map(([ruleKey,items])=>({key:ruleKey,label:ruleKey,items}))}function extractSurroundingLines(content,targetLine,radius=10){if(!content||targetLine<1)return null;let lines=content.replace(/\r\n?/gu,`
`).split(`
`);if(lines.length===0)return null;let clamped=Math.min(lines.length,Math.max(1,Math.trunc(targetLine))),start=Math.max(1,clamped-radius),end=Math.min(lines.length,clamped+radius),width=String(end).length,out=[];for(let lineNo=start;lineNo<=end;lineNo+=1){let marker=lineNo===clamped?"> ":"  ";out.push(`${marker}${String(lineNo).padStart(width," ")} | ${lines[lineNo-1]??""}`)}let joined=out.join(`
`);return joined.length>2400?`${joined.slice(0,2400)}
// ... (truncated)`:joined}function buildProblemsAiFixPrompt(diagnostics,tabContentByPath,locale="zh",maxItems=20){if(diagnostics.length===0)return"";let isZh=locale==="zh",firstDiag=diagnostics[0];if(diagnostics.length===1&&firstDiag){let diag=firstDiag,loc=`${diag.path}:${diag.line}:${diag.column}`,meta=[diag.source,diag.code!==void 0?String(diag.code):"",diag.severity].filter(Boolean).join(" \xB7 "),snippet=extractSurroundingLines(tabContentByPath?.get(diag.path),diag.line),fence=snippet?.includes("```")?"~~~~":"```",parts=isZh?["\u8BF7\u4FEE\u590D\u4EE5\u4E0B\u8BCA\u65AD\u95EE\u9898\uFF1A",`- \u4F4D\u7F6E\uFF1A\`${loc}\``,`- \u6765\u6E90/\u89C4\u5219\uFF1A\`${meta}\``,`- \u62A5\u9519\u4FE1\u606F\uFF1A${diag.message}`]:["Please fix the following diagnostic issue:",`- Location: \`${loc}\``,`- Source/Rule: \`${meta}\``,`- Message: ${diag.message}`];return snippet&&parts.push(isZh?`
\u5F53\u524D\u7F16\u8F91\u5668\u4E0A\u4E0B\u6587\u4EE3\u7801\uFF08\u542B\u672A\u4FDD\u5B58\u4FEE\u6539\uFF09\uFF1A
${fence}
${snippet}
${fence}`:`
Surrounding editor code (including unsaved edits):
${fence}
${snippet}
${fence}`),parts.push(isZh?"\n\u8981\u6C42\uFF1A\u8BF7\u6309\u4ED3\u5E93 `.oxlintrc.json` \u4E0E\u65E2\u6709\u4EE3\u7801\u89C4\u8303\u6839\u6CBB\u6B64\u95EE\u9898\uFF0C\u76F4\u63A5\u5E94\u7528\u6700\u5C0F\u6539\u52A8\uFF0C\u7981\u6B62\u901A\u8FC7 `// oxlint-disable` \u6216 `// eslint-disable` \u6CE8\u91CA\u7ED5\u8FC7\u3002":"\nConstraints: Fix the root cause cleanly following `.oxlintrc.json` and project conventions. Apply minimal edits directly and do NOT bypass with `// oxlint-disable` or `// eslint-disable` comments."),parts.join(`
`)}let shown=diagnostics.slice(0,maxItems),overflow=diagnostics.length-shown.length,header=isZh?`\u8BF7\u6279\u91CF\u4FEE\u590D\u4EE5\u4E0B ${diagnostics.length} \u6761\u8BCA\u65AD\u95EE\u9898\uFF1A`:`Please batch-fix the following ${diagnostics.length} diagnostic issues:`,rows=shown.map((diag,idx)=>{let meta=[diag.source,diag.code!==void 0?String(diag.code):"",diag.severity].filter(Boolean).join(" \xB7 ");return`${idx+1}. \`${diag.path}:${diag.line}:${diag.column}\` [${meta}] \u2014 ${diag.message}`});overflow>0&&rows.push(isZh?`\uFF08\u53E6\u6709 ${overflow} \u6761\u540C\u7C7B\u95EE\u9898\u672A\u5C55\u5F00\uFF0C\u8BF7\u4E00\u5E76\u68C0\u67E5\uFF09`:`(... and ${overflow} more related issues; please check them as well)`);let footer=isZh?"\n\u8981\u6C42\uFF1A\u8BF7\u6309\u4ED3\u5E93 `.oxlintrc.json` \u4E0E\u65E2\u6709\u4EE3\u7801\u89C4\u8303\u6839\u6CBB\u4EE5\u4E0A\u95EE\u9898\uFF0C\u76F4\u63A5\u5E94\u7528\u6700\u5C0F\u5B89\u5168\u6539\u52A8\uFF0C\u7981\u6B62\u4F7F\u7528 `// oxlint-disable` \u6216 `// eslint-disable` \u6CE8\u91CA\u7ED5\u8FC7\u3002":"\nConstraints: Fix the root causes cleanly following `.oxlintrc.json` and project conventions. Apply minimal safe edits directly and do NOT bypass with `// oxlint-disable` or `// eslint-disable` comments.";return[header,...rows,footer].join(`
`)}function formatDurationMs(ms){return ms<1e3?`${ms}ms`:`${(ms/1e3).toFixed(1)}s`}var splitLinesCache=new WeakMap;function extractLineSnippet(tabContentByPath,filePath,lineNumber){if(!tabContentByPath||lineNumber<1)return null;let content=tabContentByPath.get(filePath);if(!content)return null;let perMap=splitLinesCache.get(tabContentByPath);perMap||(perMap=new Map,splitLinesCache.set(tabContentByPath,perMap));let lines=perMap.get(filePath);lines||(lines=content.split(/\r?\n/),perMap.set(filePath,lines));let raw=lines[lineNumber-1];if(typeof raw!="string")return null;let trimmed=raw.trim();return trimmed.length>0?trimmed.slice(0,160):null}import{useMemo as useMemo22,useRef as useRef31,useState as useState32}from"react";import{jsx as jsx56,jsxs as jsxs51}from"react/jsx-runtime";var DRAWER_TABS=["problems","references"],FILTER_ORDER=["all","error","warning"],SOURCE_ORDER=["all","oxlint","typescript","ast-grep"];function ProblemsDrawer({activeTab,onChangeTab,diagnostics,diagnosticsTruncated=!1,currentFilePath,referencesState,tabContentByPath,aiAssistedRuleIds,scanningWorkspace=!1,workspaceScanMeta=null,onScanOxlintWorkspace,onClearOxlintWorkspace,onSelectDiagnostic,onSelectReference,onSendDiagnosticsToAi,onRequestAiInlineFix,onOpenAstRules,onClose,embedded=!1}){let{t}=usePluginI18n(),[severityFilter,setSeverityFilter]=useState32("all"),[sourceFilter,setSourceFilter]=useState32("all"),[searchQuery,setSearchQuery]=useState32(""),[groupBy,setGroupBy]=useState32("file"),drawerTabRefs=useRef31({problems:null,references:null}),filterTabRefs=useRef31({all:null,error:null,warning:null}),hasWorkspaceResults=useMemo22(()=>!!workspaceScanMeta||diagnostics.some(item=>item.serverId==="oxlint-workspace"),[diagnostics,workspaceScanMeta]),counts=useMemo22(()=>{let errors=0,warnings=0;for(let item of diagnostics)item.severity==="error"?errors+=1:item.severity==="warning"&&(warnings+=1);return{total:diagnostics.length,errors,warnings}},[diagnostics]),groupedDiagnostics=useMemo22(()=>{let filtered=filterDiagnostics(diagnostics,{severity:severityFilter,source:sourceFilter,query:searchQuery});return groupDiagnostics(filtered,{groupBy,currentFilePath})},[currentFilePath,diagnostics,groupBy,searchQuery,severityFilter,sourceFilter]),groupedReferences=useMemo22(()=>{let locs=referencesState?.locations??[],map=new Map;for(let loc of locs){let list=map.get(loc.path)??[];list.push(loc),map.set(loc.path,list)}return[...map.entries()].sort(([a],[b])=>a===currentFilePath?-1:b===currentFilePath?1:a.localeCompare(b))},[currentFilePath,referencesState]),handleDrawerTabKeyDown=event=>{let currentIndex=DRAWER_TABS.indexOf(activeTab);if(currentIndex<0)return;let nextIndex=null;if(event.key==="ArrowRight"?nextIndex=(currentIndex+1)%DRAWER_TABS.length:event.key==="ArrowLeft"?nextIndex=(currentIndex-1+DRAWER_TABS.length)%DRAWER_TABS.length:event.key==="Home"?nextIndex=0:event.key==="End"&&(nextIndex=DRAWER_TABS.length-1),nextIndex!==null){event.preventDefault();let nextTab=DRAWER_TABS[nextIndex];nextTab&&(onChangeTab(nextTab),drawerTabRefs.current[nextTab]?.focus())}},handleFilterKeyDown=event=>{let currentIndex=FILTER_ORDER.indexOf(severityFilter);if(currentIndex<0)return;let nextIndex=null;if(event.key==="ArrowRight"?nextIndex=(currentIndex+1)%FILTER_ORDER.length:event.key==="ArrowLeft"?nextIndex=(currentIndex-1+FILTER_ORDER.length)%FILTER_ORDER.length:event.key==="Home"?nextIndex=0:event.key==="End"&&(nextIndex=FILTER_ORDER.length-1),nextIndex!==null){event.preventDefault();let nextFilter=FILTER_ORDER[nextIndex];nextFilter&&(setSeverityFilter(nextFilter),filterTabRefs.current[nextFilter]?.focus())}},refCount=referencesState?.locations.length??0,problemTotalLabel=diagnosticsTruncated?`${counts.total}+`:String(counts.total),filterLabels={all:t("problems.filterAll",{count:problemTotalLabel}),error:t("problems.filterErrors",{count:counts.errors}),warning:t("problems.filterWarnings",{count:counts.warnings})},sourceLabels={all:t("problems.sourceAll"),oxlint:t("problems.sourceOxlint"),typescript:t("problems.sourceTypeScript"),"ast-grep":t("problems.sourceAstGrep")};return jsxs51("section",{className:embedded?"ce-problems-drawer ce-problems-drawer--embedded":"ce-problems-drawer","aria-label":t("problems.ariaLabel"),onKeyDown:event=>{!embedded&&onClose&&event.key==="Escape"&&(event.stopPropagation(),onClose())},children:[jsxs51("div",{className:"ce-problems-header",children:[jsxs51("div",{className:"ce-toolbar-group",children:[jsxs51("div",{className:"ce-tabs",role:"tablist","aria-label":t("problems.viewTabsAria"),onKeyDown:handleDrawerTabKeyDown,children:[jsx56("button",{ref:el=>{drawerTabRefs.current.problems=el},type:"button",role:"tab",id:"ce-drawer-tab-problems","aria-selected":activeTab==="problems","aria-controls":"ce-drawer-tabpanel",tabIndex:activeTab==="problems"?0:-1,className:"ce-btn","data-active":activeTab==="problems",onClick:()=>onChangeTab("problems"),children:t("problems.tabProblems",{count:problemTotalLabel})}),jsx56("button",{ref:el=>{drawerTabRefs.current.references=el},type:"button",role:"tab",id:"ce-drawer-tab-references","aria-selected":activeTab==="references","aria-controls":"ce-drawer-tabpanel",tabIndex:activeTab==="references"?0:-1,className:"ce-btn","data-active":activeTab==="references",onClick:()=>onChangeTab("references"),children:t("problems.tabReferences",{count:refCount})})]}),activeTab==="problems"&&jsx56("span",{className:"ce-problems-scan-meta",children:workspaceScanMeta?t("problems.scanSummary",{duration:formatDurationMs(workspaceScanMeta.durationMs),files:workspaceScanMeta.totalFiles}):t("problems.scopeOpenFilesOnly")}),activeTab==="references"&&referencesState&&jsx56(HostTooltip,{content:`${referencesState.path}:${referencesState.line}:${referencesState.column}`,children:jsx56("span",{className:"ce-problems-origin",children:`${basename(referencesState.path)}:${referencesState.line}:${referencesState.column}`})})]}),jsxs51("div",{className:"ce-problems-header-actions",children:[activeTab==="problems"&&onScanOxlintWorkspace?jsxs51("button",{type:"button",className:"ce-btn ce-btn-outline ce-problems-scan-btn",disabled:scanningWorkspace,onClick:onScanOxlintWorkspace,children:[scanningWorkspace?jsx56(LoaderCircle,{size:12,className:"ce-spin","aria-hidden":"true"}):hasWorkspaceResults?jsx56(RefreshCw,{size:12,"aria-hidden":"true"}):jsx56(ScanSearch,{size:12,"aria-hidden":"true"}),jsx56("span",{children:t(scanningWorkspace?"problems.scanningWorkspace":hasWorkspaceResults?"problems.rescanWorkspaceBtn":"problems.scanWorkspaceBtn")})]}):null,activeTab==="problems"&&hasWorkspaceResults&&onClearOxlintWorkspace?jsxs51("button",{type:"button",className:"ce-btn ce-btn-outline",disabled:scanningWorkspace,onClick:onClearOxlintWorkspace,children:[jsx56(Trash,{size:11,"aria-hidden":"true"}),jsx56("span",{children:t("problems.clearWorkspaceScanBtn")})]}):null,onOpenAstRules?jsx56(HostTooltip,{content:t("problems.astRulesTitle"),children:jsxs51("button",{type:"button",className:"ce-btn ce-btn-outline",onClick:onOpenAstRules,children:[jsx56(Sparkles,{size:12,"aria-hidden":"true"}),jsx56("span",{children:t("problems.astRulesBtn")})]})}):null,!embedded&&onClose?jsx56(HostTooltip,{content:t("problems.closePanelTitle"),children:jsx56("button",{type:"button",className:"ce-icon-btn",onClick:onClose,"aria-label":t("problems.closePanel"),children:jsx56(X,{size:12,"aria-hidden":"true"})})}):null]})]}),activeTab==="problems"&&jsxs51("div",{className:"ce-problems-subbar",children:[jsxs51("div",{className:"ce-problems-subbar-left",children:[jsx56("div",{className:"ce-tabs",role:"tablist","aria-label":t("problems.filterAria"),onKeyDown:handleFilterKeyDown,children:FILTER_ORDER.map(tab=>{let active=severityFilter===tab;return jsx56("button",{ref:el=>{filterTabRefs.current[tab]=el},type:"button",role:"tab",id:`ce-problems-tab-${tab}`,"aria-selected":active,"aria-controls":"ce-drawer-tabpanel",tabIndex:active?0:-1,className:"ce-btn","data-active":active,onClick:()=>setSeverityFilter(tab),children:filterLabels[tab]},tab)})}),jsx56("div",{className:"ce-tabs",role:"group","aria-label":t("problems.sourceAria"),children:SOURCE_ORDER.map(src=>jsx56("button",{type:"button",className:"ce-btn","data-active":sourceFilter===src,onClick:()=>setSourceFilter(src),children:sourceLabels[src]},src))})]}),jsxs51("div",{className:"ce-problems-subbar-right",children:[jsx56("input",{type:"search",className:"ce-problems-search",value:searchQuery,onChange:ev=>setSearchQuery(ev.target.value),placeholder:t("problems.searchPlaceholder"),"aria-label":t("problems.searchAria")}),jsxs51("div",{className:"ce-tabs",role:"group","aria-label":t("problems.groupByAria"),children:[jsx56("button",{type:"button",className:"ce-btn","data-active":groupBy==="file",onClick:()=>setGroupBy("file"),children:t("problems.groupByFile")}),jsx56("button",{type:"button",className:"ce-btn","data-active":groupBy==="rule",onClick:()=>setGroupBy("rule"),children:t("problems.groupByRule")})]})]})]}),jsx56("div",{id:"ce-drawer-tabpanel",role:"tabpanel","aria-labelledby":activeTab==="problems"?"ce-drawer-tab-problems":"ce-drawer-tab-references",className:"ce-problems-list",children:activeTab==="problems"?groupedDiagnostics.length===0?jsx56("div",{className:"ce-problems-empty",children:t("problems.noProblemsInFilter")}):groupedDiagnostics.map(group=>jsxs51("div",{className:"ce-problems-group",children:[jsx56(HostTooltip,{content:group.key,children:jsxs51("div",{className:"ce-problems-group-header",children:[jsxs51("span",{className:"ce-problems-path",children:[jsx56("span",{className:"ce-problems-path-name",children:group.label}),group.dir&&jsx56("span",{className:"ce-problems-path-dir",children:group.dir})]}),jsxs51("div",{className:"ce-problems-group-actions",children:[onSendDiagnosticsToAi&&group.items.length>0?jsx56(HostTooltip,{content:t("problems.batchAiFixTitle"),children:jsxs51("button",{type:"button",className:"ce-btn ce-btn-outline ce-problems-batch-ai-btn",onClick:ev=>{ev.stopPropagation(),onSendDiagnosticsToAi(group.items)},children:[jsx56(Sparkles,{size:10,"aria-hidden":"true"}),jsx56("span",{children:t("problems.batchAiFixBtn",{count:group.items.length})})]})}):null,jsx56("span",{className:"ce-pill ce-pill--muted",children:group.items.length})]})]})}),group.items.map((item,idx)=>{let ruleCode=item.code!==void 0?String(item.code):"",isAstGrep=item.source==="ast-grep",canAstInlineFix=!!onRequestAiInlineFix&&isAstGrep&&!!(aiAssistedRuleIds&&ruleCode&&aiAssistedRuleIds.has(ruleCode));return jsxs51("div",{className:"ce-problems-row",children:[jsxs51("button",{type:"button",className:"ce-problems-item",onClick:()=>onSelectDiagnostic(item),children:[jsx56("span",{className:`ce-problems-icon ce-problems-icon--${item.severity}`,"aria-hidden":"true",children:item.severity==="error"?jsx56(CircleExclamationPoint,{size:13}):item.severity==="warning"?jsx56(TriangleExclamationPoint,{size:13}):jsx56(Info,{size:13})}),jsx56("span",{className:"ce-problems-message",children:item.message}),groupBy==="rule"?jsx56(HostTooltip,{content:item.path,children:jsx56("span",{className:"ce-problems-file-tag",children:basename(item.path)})}):(item.source||item.code!==void 0)&&jsx56("span",{className:"ce-problems-code",children:[item.source,ruleCode].filter(Boolean).join(" ")}),jsx56("span",{className:"ce-problems-loc",children:`${item.line}:${item.column}`})]}),jsxs51("div",{className:"ce-problems-row-actions",children:[canAstInlineFix&&jsx56(HostTooltip,{content:t("problems.aiFixTitle"),children:jsxs51("button",{type:"button",className:"ce-btn ce-problems-aifix-btn",onClick:ev=>{ev.stopPropagation(),onRequestAiInlineFix?.(item.path,item)},children:[jsx56(Sparkles,{size:10,"aria-hidden":"true"}),jsx56("span",{children:t("problems.aiFixBtn")})]})}),onSendDiagnosticsToAi&&jsx56(HostTooltip,{content:t("problems.sendToAiTitle"),children:jsxs51("button",{type:"button",className:"ce-btn ce-problems-aifix-btn",onClick:ev=>{ev.stopPropagation(),onSendDiagnosticsToAi([item])},children:[jsx56(Sparkles,{size:10,"aria-hidden":"true"}),jsx56("span",{children:t("problems.sendToAiBtn")})]})})]})]},`${item.path}:${item.line}:${item.column}:${idx}`)})]},group.key)):referencesState?referencesState.loading?jsx56("div",{className:"ce-problems-empty",children:t("problems.searchingReferences")}):referencesState.error?jsx56("div",{className:"ce-problems-empty",children:referencesState.error}):groupedReferences.length===0?jsx56("div",{className:"ce-problems-empty",children:t("problems.noReferences")}):groupedReferences.map(([path,locs])=>{let{dir,name}=splitDirAndName(path);return jsxs51("div",{className:"ce-problems-group",children:[jsx56(HostTooltip,{content:path,children:jsxs51("div",{className:"ce-problems-group-header",children:[jsxs51("span",{className:"ce-problems-path",children:[jsx56("span",{className:"ce-problems-path-name",children:name}),dir&&jsx56("span",{className:"ce-problems-path-dir",children:dir})]}),jsx56("span",{className:"ce-pill ce-pill--muted",children:locs.length})]})}),locs.map((loc,idx)=>{let snippet=extractLineSnippet(tabContentByPath,loc.path,loc.line);return jsxs51("button",{type:"button",className:"ce-ref-item",onClick:()=>onSelectReference(loc),children:[jsx56(Crosshair,{size:12,className:"ce-ref-icon","aria-hidden":"true"}),snippet?jsx56("span",{className:"ce-ref-snippet",children:snippet}):jsx56("span",{className:"ce-ref-fallback",children:`Line ${loc.line}, Col ${loc.column}`}),jsx56("span",{className:"ce-problems-loc",children:`${loc.line}:${loc.column}`})]},`${loc.path}:${loc.line}:${loc.column}:${idx}`)})]},path)}):jsx56("div",{className:"ce-problems-empty",children:t("problems.referencesHint")})})]})}import{jsx as jsx57,jsxs as jsxs52}from"react/jsx-runtime";function ProblemsPanelSlot({projectId,sdk,actions}){let{t,locale}=usePluginI18n(),{diagnostics,truncated}=actions.useProjectDiagnostics(projectId),editorTabs=actions.useEditorTabs(projectId),referencesPanel=actions.useReferencesPanel(projectId),[astRulesOpen,setAstRulesOpen]=useState33(!1),[aiAssistedRuleIds,setAiAssistedRuleIds]=useState33(null),[scanningWorkspace,setScanningWorkspace]=useState33(!1),[workspaceScanMeta,setWorkspaceScanMeta]=useState33(null),pendingFixTimerRef=useRef32(null);useEffect35(()=>{if(setWorkspaceScanMeta(null),setScanningWorkspace(!1),!projectId){setAiAssistedRuleIds(null);return}setAiAssistedRuleIds(null);let controller=new AbortController;return fetchAstRulesCatalog(projectId,controller.signal).then(catalog=>{let next=new Set;for(let rule of catalog.rules)rule.fixStrategy==="ai-assisted"&&(next.add(rule.id),next.add(rule.canonicalId));setAiAssistedRuleIds(next)}).catch(()=>{}),()=>controller.abort()},[projectId]);let tabContentByPath=useMemo23(()=>{let map=new Map;for(let tab of editorTabs.state.tabs)tab.loaded&&map.set(tab.path,tab.draftContent);return map},[editorTabs.state.tabs]),handleSelectDiagnostic=useCallback31(diag=>{actions.openFileSurface(diag.path,diag.line,diag.column,projectId)},[actions,projectId]),handleSelectReference=useCallback31(loc=>{actions.openFileSurface(loc.path,loc.line,loc.column,projectId)},[actions,projectId]),handleScanOxlintWorkspace=useCallback31(()=>{if(!projectId||scanningWorkspace)return;let scanFn=sdk.workbench?.diagnostics?.scanOxlintWorkspace;scanFn&&(setScanningWorkspace(!0),scanFn({projectId}).then(res=>{if(!res.ok){sdk.ui.toast({message:t("problems.scanFailed",{message:res.message||res.reason}),tone:"warning",durationMs:3200});return}setWorkspaceScanMeta({totalFiles:res.data.totalFiles,durationMs:res.data.durationMs})}).catch(err=>{sdk.ui.toast({message:t("problems.scanFailed",{message:err instanceof Error?err.message:String(err)}),tone:"warning",durationMs:3200})}).finally(()=>{setScanningWorkspace(!1)}))},[projectId,scanningWorkspace,sdk,t]),handleClearOxlintWorkspace=useCallback31(()=>{if(!projectId||scanningWorkspace)return;let clearFn=sdk.workbench?.diagnostics?.clearOxlintWorkspace;clearFn&&clearFn({projectId}).then(res=>{if(!res.ok){sdk.ui.toast({message:t("problems.clearFailed",{message:res.message||res.reason}),tone:"warning",durationMs:3200});return}setWorkspaceScanMeta(null)}).catch(err=>{sdk.ui.toast({message:t("problems.clearFailed",{message:err instanceof Error?err.message:String(err)}),tone:"warning",durationMs:3200})})},[projectId,scanningWorkspace,sdk,t]),handleSendDiagnosticsToAi=useCallback31(items=>{if(items.length===0)return;let prompt=buildProblemsAiFixPrompt(items,tabContentByPath,locale==="zh"?"zh":"en");if(!prompt.trim())return;let contextPaths=[...new Set(items.map(d=>d.path))].slice(0,10);sdk.workbench.chat.insertToComposer({text:prompt,contextPaths,mode:"replace",focus:!0,submit:!0}).then(res=>{sdk.ui.toast({message:res.ok?t("problems.sentToAiToast"):res.message||t("problems.sendToAiFailed"),tone:res.ok?"success":"warning",durationMs:res.ok?2e3:2800})}).catch(()=>{sdk.ui.toast({message:t("problems.sendToAiFailed"),tone:"warning",durationMs:2800})})},[locale,sdk,t,tabContentByPath]);useEffect35(()=>()=>{pendingFixTimerRef.current!==null&&(clearTimeout(pendingFixTimerRef.current),pendingFixTimerRef.current=null)},[]);let handleRequestAiInlineFix=useCallback31((filePath,diagnostic)=>{actions.openFileSurface(filePath,diagnostic.line,diagnostic.column,projectId),pendingFixTimerRef.current!==null&&clearTimeout(pendingFixTimerRef.current),pendingFixTimerRef.current=setTimeout(()=>{pendingFixTimerRef.current=null,actions.requestAiInlineFix(projectId,filePath,diagnostic)},0)},[actions,projectId]);return jsxs52("div",{"data-plugin-id":PLUGIN_ID,className:"ce-bottom-slot",children:[jsx57(ProblemsDrawer,{embedded:!0,activeTab:referencesPanel.activeTab,onChangeTab:referencesPanel.setActiveTab,diagnostics,diagnosticsTruncated:truncated,currentFilePath:editorTabs.state.activePath??"",referencesState:referencesPanel.referencesState,tabContentByPath,aiAssistedRuleIds,scanningWorkspace,workspaceScanMeta,onScanOxlintWorkspace:handleScanOxlintWorkspace,onClearOxlintWorkspace:handleClearOxlintWorkspace,onSelectDiagnostic:handleSelectDiagnostic,onSelectReference:handleSelectReference,onSendDiagnosticsToAi:handleSendDiagnosticsToAi,onRequestAiInlineFix:handleRequestAiInlineFix,onOpenAstRules:()=>setAstRulesOpen(!0)}),astRulesOpen&&jsx57(AstRulesModal,{projectId,onClose:()=>setAstRulesOpen(!1)})]})}import{useCallback as useCallback32,useEffect as useEffect36,useMemo as useMemo24,useRef as useRef33,useState as useState34}from"react";import{createPortal as createPortal6}from"react-dom";function parseQuickOpenQuery(raw){let trimmed=raw.trim();if(!trimmed)return{fileQuery:""};if(trimmed.startsWith("@"))return{fileQuery:"",symbolQuery:trimmed.slice(1).trim()};let match=/^(.*?):(\d+)(?::(\d+))?$/u.exec(trimmed);if(!match)return{fileQuery:trimmed};let fileQuery=(match[1]??"").trim(),parsedLine=Number(match[2]),parsedCol=match[3]!==void 0?Number(match[3]):void 0,line=Number.isFinite(parsedLine)&&parsedLine>=1?Math.trunc(parsedLine):void 0,column=parsedCol!==void 0&&Number.isFinite(parsedCol)&&parsedCol>=1?Math.trunc(parsedCol):void 0;return{fileQuery,...line!==void 0?{line}:{},...column!==void 0?{column}:{}}}function isWordBoundary(target,index){if(index===0)return!0;let prev=target.charCodeAt(index-1);if(prev===47||prev===92||prev===46||prev===45||prev===95||prev===32)return!0;let curr=target.charCodeAt(index);return prev>=97&&prev<=122&&curr>=65&&curr<=90}function fuzzyMatchPath(query,targetPath){let q=query.trim().toLowerCase();if(!q)return{score:0,matchedIndices:[]};let tLower=targetPath.toLowerCase();if(q.length>tLower.length)return null;let slashIdx=targetPath.lastIndexOf("/"),baseStart=slashIdx>=0?slashIdx+1:0,baseLower=tLower.slice(baseStart),matchFrom=startOffset=>{let indices=[],qi=0,score=0,prevMatch=-2;for(let ti=startOffset;ti<tLower.length&&qi<q.length;ti+=1)tLower.charCodeAt(ti)===q.charCodeAt(qi)&&(indices.push(ti),score+=10,ti===prevMatch+1&&(score+=12),isWordBoundary(targetPath,ti)&&(score+=15),ti>=baseStart&&(score+=8),prevMatch=ti,qi+=1);return qi<q.length?null:(baseLower===q?score+=80:baseLower.startsWith(q)?score+=45:baseLower.includes(q)&&(score+=20),score-=Math.min(30,targetPath.length*.15),{score,matchedIndices:indices})},baseResult=matchFrom(baseStart);return baseResult?{score:baseResult.score+25,matchedIndices:baseResult.matchedIndices}:matchFrom(0)}function splitHighlightSegments(text,matchedIndices){if(!text)return[];if(matchedIndices.length===0)return[{text,hit:!1}];let hitSet=new Set(matchedIndices),segments=[],buf="",currentHit=hitSet.has(0);for(let i=0;i<text.length;i+=1){let isHit=hitSet.has(i);isHit!==currentHit?(buf&&segments.push({text:buf,hit:currentHit}),buf=text[i]??"",currentHit=isHit):buf+=text[i]??""}return buf&&segments.push({text:buf,hit:currentHit}),segments}function rankQuickOpenCandidates(input){let limit=Math.max(1,Math.min(200,input.limit??60)),openRank=new Map;input.openPaths.forEach((p,idx)=>{p&&!openRank.has(p)&&openRank.set(p,idx)});let pinnedSet=new Set(input.pinnedPaths),uniquePaths=new Set;for(let p of input.openPaths)p&&uniquePaths.add(p);for(let p of input.pinnedPaths)p&&uniquePaths.add(p);for(let p of input.gitStatusByPath.keys())p&&uniquePaths.add(p);for(let p of input.files)p&&uniquePaths.add(p);let fileQuery=parseQuickOpenQuery(input.query).fileQuery,scored=[];for(let fullPath of uniquePaths){let slashIdx=fullPath.lastIndexOf("/"),baseStart=slashIdx>=0?slashIdx+1:0,base=fullPath.slice(baseStart),dir=slashIdx>=0?fullPath.slice(0,slashIdx):"",isOpen=openRank.has(fullPath),isActive=input.activePath===fullPath,isDirty=input.dirtyPaths.has(fullPath),isPinned=pinnedSet.has(fullPath),gitStatus=input.gitStatusByPath.get(fullPath);if(!fileQuery){let emptyScore=0;isActive?emptyScore+=1e3:isOpen&&(emptyScore+=800-(openRank.get(fullPath)??0)),isDirty&&(emptyScore+=40),isPinned&&(emptyScore+=300),gitStatus&&(emptyScore+=150),scored.push({path:fullPath,basename:base,dirPath:dir,score:emptyScore,basenameMatchedIndices:[],dirMatchedIndices:[],isOpen,isActive,isDirty,isPinned,...gitStatus?{gitStatus}:{}});continue}let match=fuzzyMatchPath(fileQuery,fullPath);if(!match)continue;let finalScore=match.score;isOpen&&(finalScore+=25),isPinned&&(finalScore+=15),gitStatus&&(finalScore+=8);let dirIndices=[],baseIndices=[];for(let idx of match.matchedIndices)idx<slashIdx?dirIndices.push(idx):idx>=baseStart&&baseIndices.push(idx-baseStart);scored.push({path:fullPath,basename:base,dirPath:dir,score:finalScore,basenameMatchedIndices:baseIndices,dirMatchedIndices:dirIndices,isOpen,isActive,isDirty,isPinned,...gitStatus?{gitStatus}:{}})}return scored.sort((a,b)=>b.score!==a.score?b.score-a.score:a.path.localeCompare(b.path)),scored.slice(0,limit)}function rankQuickOpenSymbols(symbols,symbolQuery,limit=100){let cappedLimit=Math.max(1,Math.min(250,limit)),q=symbolQuery.trim();if(!q)return symbols.slice(0,cappedLimit).map(symbol=>({symbol,score:0,matchedIndices:[]}));let scored=[];for(let symbol of symbols){let match=fuzzyMatchPath(q,symbol.name);match&&scored.push({symbol,score:match.score,matchedIndices:match.matchedIndices})}return scored.sort((a,b)=>b.score!==a.score?b.score-a.score:a.symbol.line!==b.symbol.line?a.symbol.line-b.symbol.line:a.symbol.name.localeCompare(b.symbol.name)),scored.slice(0,cappedLimit)}import{jsx as jsx58}from"react/jsx-runtime";var SYMBOL_KIND_BADGE={function:"fn",class:"cls",interface:"iface",type:"type",enum:"enum",method:"mtd",const:"const",heading:"H",property:"prop"};function isWorkbenchVisibleInDom2(){return typeof document>"u"?!1:!!document.querySelector('[data-workbench-shell="true"][data-workbench-visible="true"]')}function renderHighlighted(text,indices){return splitHighlightSegments(text,indices).map((seg,i)=>seg.hit?jsx58("mark",{className:"ce-qo-hit",children:seg.text},i):jsx58("span",{children:seg.text},i))}import{jsx as jsx59,jsxs as jsxs53}from"react/jsx-runtime";function QuickOpenResultList({listRef,isSymbolMode,isLinePromptOnly,activeTab,activePath,symbolItems,items,parsedQuery,loading,safeActiveIndex,onHoverIndex,onSelectItem,onSelectSymbol}){let{t}=usePluginI18n();return jsx59("div",{ref:listRef,id:"ce-qo-listbox",className:"ce-qo-list",role:"listbox","aria-label":"Matching files",children:isSymbolMode?activeTab?symbolItems.length===0?jsx59("div",{className:"ce-qo-empty",role:"status",children:t("quickOpen.symbolsEmpty")}):symbolItems.map((symItem,idx)=>{let selected=idx===safeActiveIndex;return jsxs53("button",{id:`ce-qo-opt-${idx}`,type:"button",role:"option","aria-selected":selected,"data-selected":selected?"true":void 0,className:"ce-qo-item",onMouseEnter:()=>onHoverIndex(idx),onClick:()=>onSelectSymbol(symItem),children:[jsx59("span",{className:"ce-qo-sym-kind","data-kind":symItem.symbol.kind,children:SYMBOL_KIND_BADGE[symItem.symbol.kind]}),jsx59("span",{className:"ce-qo-item-main",children:jsx59("span",{className:"ce-qo-item-name",children:renderHighlighted(symItem.symbol.name,symItem.matchedIndices)})}),jsxs53("span",{className:"ce-qo-sym-line",children:[":",symItem.symbol.line]})]},`${symItem.symbol.kind}:${symItem.symbol.name}:${symItem.symbol.line}`)}):jsx59("div",{className:"ce-qo-empty",role:"status",children:t("quickOpen.symbolsNoFile")}):isLinePromptOnly&&activePath?jsx59("div",{className:"ce-qo-empty",role:"status",children:t("quickOpen.goToLinePrompt",{path:activePath})}):loading&&items.length===0?jsx59("div",{className:"ce-qo-empty",role:"status",children:t("quickOpen.indexing")}):items.length===0?jsx59("div",{className:"ce-qo-empty",role:"status",children:parsedQuery.line&&!parsedQuery.fileQuery&&activePath?t("quickOpen.jumpActive",{line:parsedQuery.line,path:activePath}):t("quickOpen.noMatches")}):items.map((item,idx)=>{let selected=idx===safeActiveIndex;return jsxs53("button",{id:`ce-qo-opt-${idx}`,type:"button",role:"option","aria-selected":selected,"data-selected":selected?"true":void 0,className:"ce-qo-item",onMouseEnter:()=>onHoverIndex(idx),onClick:()=>onSelectItem(item),children:[jsx59(FileCode,{size:13,className:"ce-qo-item-icon","aria-hidden":"true"}),jsxs53("span",{className:"ce-qo-item-main",children:[jsx59("span",{className:"ce-qo-item-name",children:renderHighlighted(item.basename,item.basenameMatchedIndices)}),item.dirPath&&jsx59("span",{className:"ce-qo-item-dir",children:renderHighlighted(item.dirPath,item.dirMatchedIndices)})]}),jsxs53("span",{className:"ce-qo-item-badges",children:[item.isDirty&&jsx59("span",{className:"ce-pill ce-pill--dirty",children:t("quickOpen.unsaved")}),item.isOpen&&!item.isDirty&&jsx59("span",{className:"ce-pill ce-pill--muted",children:t("quickOpen.open")}),item.isPinned&&jsx59(Pin,{size:11,className:"ce-qo-pin-icon","aria-label":"Pinned"}),item.gitStatus&&jsx59("span",{className:"ce-qo-git-badge",children:item.gitStatus})]})]},item.path)})})}import{jsx as jsx60,jsxs as jsxs54}from"react/jsx-runtime";var workspaceIndexCache=new Map,IS_MAC=typeof navigator<"u"&&/Mac|iPhone|iPad|iPod/iu.test(navigator.platform||"");function QuickOpenPalette({projectId,sdk,actions}){let{t}=usePluginI18n(),[open,setOpen]=useState34(!1),[query,setQuery]=useState34(""),[files,setFiles]=useState34([]),[truncated,setTruncated]=useState34(!1),[loading,setLoading]=useState34(!1),[error,setError]=useState34(""),[gitMap,setGitMap]=useState34(()=>new Map),[activeIndex,setActiveIndex]=useState34(0),triggerRef=useRef33(null),inputRef=useRef33(null),listRef=useRef33(null),fetchGenRef=useRef33(0),prevProjectRef=useRef33(projectId),editorTabs=actions.useEditorTabs(projectId),[pinnedPaths]=actions.usePinnedFiles(projectId);useEffect36(()=>{prevProjectRef.current!==projectId&&(prevProjectRef.current=projectId,fetchGenRef.current+=1,setOpen(!1),setLoading(!1),setFiles([]),setTruncated(!1),setGitMap(new Map),setError(""),setQuery(""),setActiveIndex(0))},[projectId]);let loadWorkspaceIndex=useCallback32(async()=>{let gen=++fetchGenRef.current,cached=projectId?workspaceIndexCache.get(projectId):void 0;cached?(setFiles([...cached.files]),setTruncated(cached.truncated),setLoading(!1)):setLoading(!0),setError(""),sdk.worker.call("git.status",{},{projectId}).then(gitRes=>{if(gen!==fetchGenRef.current)return;let nextGit=new Map;if(Array.isArray(gitRes?.files))for(let entry of gitRes.files){let p=String(entry?.path||"").trim(),st=String(entry?.workingTreeStatus||entry?.indexStatus||"").trim();p&&st&&nextGit.set(p,st)}setGitMap(nextGit)}).catch(()=>{});try{let filesRes=await sdk.worker.call("fs.listAllFiles",{maxFiles:5e3},{projectId});if(gen!==fetchGenRef.current)return;let nextFiles=Array.isArray(filesRes?.files)?filesRes.files:[],nextTruncated=!!filesRes?.truncated;if(setFiles(nextFiles),setTruncated(nextTruncated),projectId&&(workspaceIndexCache.delete(projectId),workspaceIndexCache.set(projectId,{files:nextFiles,truncated:nextTruncated}),workspaceIndexCache.size>16)){let oldestKey=workspaceIndexCache.keys().next().value;oldestKey!==void 0&&workspaceIndexCache.delete(oldestKey)}}catch(err){if(gen!==fetchGenRef.current)return;cached||setError(err instanceof Error?err.message:t("quickOpen.listFilesFailed"))}finally{gen===fetchGenRef.current&&setLoading(!1)}},[projectId,sdk,t]),openPalette=useCallback32((initialQuery="")=>{setOpen(!0),setQuery(initialQuery),setActiveIndex(0),loadWorkspaceIndex()},[loadWorkspaceIndex]),closePalette=useCallback32(restoreFocus=>{setOpen(!1),restoreFocus&&queueMicrotask(()=>triggerRef.current?.focus())},[]);useEffect36(()=>actions.subscribeQuickOpen(()=>{openPalette()}),[actions,openPalette]),useEffect36(()=>{let onKeyDown=event=>{if((event.metaKey||event.ctrlKey)&&!event.altKey&&!event.shiftKey&&event.key.toLowerCase()==="p"){if(!isWorkbenchVisibleInDom2())return;event.preventDefault(),event.stopPropagation(),open?closePalette(!0):openPalette("");return}if(isGoToLineShortcut(event)){if(!isWorkbenchVisibleInDom2())return;event.preventDefault(),event.stopPropagation(),openPalette(":")}};return window.addEventListener("keydown",onKeyDown,!0),()=>window.removeEventListener("keydown",onKeyDown,!0)},[closePalette,open,openPalette]),useEffect36(()=>{if(!open)return;let id=requestAnimationFrame(()=>{let el=inputRef.current;el&&(el.focus(),el.value===":"||el.value==="@"?el.setSelectionRange(el.value.length,el.value.length):el.select())});return()=>cancelAnimationFrame(id)},[open]);let openPaths=useMemo24(()=>editorTabs.state.tabs.map(tab=>tab.path),[editorTabs.state.tabs]),dirtyPaths=useMemo24(()=>{let set=new Set;for(let tab of editorTabs.state.tabs)tab.isDirty&&set.add(tab.path);return set},[editorTabs.state.tabs]),parsedQuery=useMemo24(()=>parseQuickOpenQuery(query),[query]),isSymbolMode=parsedQuery.symbolQuery!==void 0,isLinePromptOnly=!isSymbolMode&&query.trim()===":",activeTab=useMemo24(()=>editorTabs.state.tabs.find(tab=>tab.path===editorTabs.state.activePath)??null,[editorTabs.state.activePath,editorTabs.state.tabs]),activeSymbols=useMemo24(()=>!isSymbolMode||!activeTab?[]:extractDocumentSymbols(activeTab.draftContent||activeTab.savedContent,activeTab.path),[activeTab,isSymbolMode]),symbolItems=useMemo24(()=>isSymbolMode?rankQuickOpenSymbols(activeSymbols,parsedQuery.symbolQuery??"",100):[],[activeSymbols,isSymbolMode,parsedQuery.symbolQuery]),items=useMemo24(()=>isSymbolMode||isLinePromptOnly?[]:rankQuickOpenCandidates({files,openPaths,activePath:editorTabs.state.activePath,dirtyPaths,pinnedPaths,gitStatusByPath:gitMap,query,limit:60}),[isSymbolMode,isLinePromptOnly,files,openPaths,editorTabs.state.activePath,dirtyPaths,pinnedPaths,gitMap,query]);useEffect36(()=>{setActiveIndex(0)},[query]);let resultCount=isSymbolMode?symbolItems.length:items.length,safeActiveIndex=resultCount>0?Math.min(activeIndex,resultCount-1):0;useEffect36(()=>{if(!open||!listRef.current)return;listRef.current.querySelector('[data-selected="true"]')?.scrollIntoView({block:"nearest"})},[activeIndex,open]);let handleSelectItem=useCallback32(item=>{actions.openFileSurface(item.path,parsedQuery.line,parsedQuery.column,projectId),closePalette(!1)},[actions,closePalette,parsedQuery.column,parsedQuery.line,projectId]),handleSelectSymbol=useCallback32(item=>{activeTab&&(actions.openFileSurface(activeTab.path,item.symbol.line,item.symbol.column,projectId),closePalette(!1))},[actions,activeTab,closePalette,projectId]),handleConfirm=useCallback32(()=>{if(isSymbolMode){let targetSym=symbolItems[safeActiveIndex]??symbolItems[0];targetSym&&handleSelectSymbol(targetSym);return}if(!parsedQuery.fileQuery&&parsedQuery.line&&editorTabs.state.activePath){actions.openFileSurface(editorTabs.state.activePath,parsedQuery.line,parsedQuery.column,projectId),closePalette(!1);return}let target=items[safeActiveIndex]??items[0];target&&handleSelectItem(target)},[actions,safeActiveIndex,closePalette,editorTabs.state.activePath,handleSelectItem,handleSelectSymbol,isSymbolMode,items,parsedQuery.column,parsedQuery.fileQuery,parsedQuery.line,projectId,symbolItems]),handleDialogKeyDown=event=>{if(event.key==="Tab"){let focusable=Array.from(event.currentTarget.querySelectorAll('input:not([disabled]), button:not([disabled]), [tabindex]:not([tabindex="-1"])'));if(focusable.length===0)return;let first=focusable[0],last=focusable[focusable.length-1],active=document.activeElement;event.shiftKey?(!active||active===first||!event.currentTarget.contains(active))&&(event.preventDefault(),last?.focus()):(!active||active===last||!event.currentTarget.contains(active))&&(event.preventDefault(),first?.focus());return}if(event.key==="Escape"){event.preventDefault(),event.stopPropagation(),closePalette(!0);return}if(event.key==="ArrowDown"){event.preventDefault(),resultCount>0&&setActiveIndex((safeActiveIndex+1)%resultCount);return}if(event.key==="ArrowUp"){event.preventDefault(),resultCount>0&&setActiveIndex((safeActiveIndex-1+resultCount)%resultCount);return}if(event.key==="Home"){resultCount>0&&(event.preventDefault(),setActiveIndex(0));return}if(event.key==="End"){resultCount>0&&(event.preventDefault(),setActiveIndex(resultCount-1));return}event.key==="Enter"&&(event.preventDefault(),handleConfirm())},shortcutLabel=IS_MAC?"\u2318P":"Ctrl+P";return jsxs54("div",{"data-plugin-id":PLUGIN_ID,className:"ce-qo-anchor",children:[jsx60(HostTooltip,{content:`${t("quickOpen.title")} (${shortcutLabel})`,children:jsxs54("button",{ref:triggerRef,type:"button",className:"ce-qo-trigger",onClick:()=>openPalette(""),"aria-haspopup":"dialog","aria-expanded":open,children:[jsx60(Search,{size:12,"aria-hidden":"true"}),jsx60("span",{className:"ce-qo-trigger-label",children:t("quickOpen.trigger")}),jsx60("kbd",{className:"ce-qo-kbd",children:shortcutLabel})]})}),open&&typeof document<"u"&&createPortal6(jsx60("div",{"data-plugin-id":PLUGIN_ID,role:"presentation",className:"ce-qo-backdrop",onMouseDown:event=>{event.target===event.currentTarget&&closePalette(!0)},children:jsxs54("div",{className:"ce-qo-dialog",role:"dialog","aria-modal":"true","aria-label":t("quickOpen.title"),onKeyDown:handleDialogKeyDown,children:[jsxs54("div",{className:"ce-qo-input-wrap",children:[jsx60(Search,{size:14,className:"ce-qo-input-icon","aria-hidden":"true"}),jsx60("input",{ref:inputRef,type:"text",className:"ce-qo-input",value:query,onChange:e=>setQuery(e.target.value),placeholder:t("quickOpen.placeholder"),role:"combobox","aria-expanded":open,"aria-autocomplete":"list","aria-label":t("quickOpen.title"),"aria-controls":"ce-qo-listbox","aria-activedescendant":resultCount>0?`ce-qo-opt-${safeActiveIndex}`:void 0,spellCheck:!1}),query&&jsx60(HostTooltip,{content:t("quickOpen.clearQuery"),children:jsx60("button",{type:"button",className:"ce-icon-btn ce-icon-btn--sm",onClick:()=>{setQuery(""),inputRef.current?.focus()},"aria-label":t("quickOpen.clearQuery"),children:jsx60(X,{size:12,"aria-hidden":"true"})})})]}),error?jsx60("div",{className:"ce-qo-status ce-qo-status--error",role:"alert",children:error}):jsx60(QuickOpenResultList,{listRef,isSymbolMode,isLinePromptOnly,activeTab,activePath:editorTabs.state.activePath,symbolItems,items,parsedQuery,loading,safeActiveIndex,onHoverIndex:setActiveIndex,onSelectItem:handleSelectItem,onSelectSymbol:handleSelectSymbol}),jsxs54("div",{className:"ce-qo-footer",children:[jsx60("span",{children:isSymbolMode?t("quickOpen.symbolsShown",{count:symbolItems.length}):parsedQuery.line?t("quickOpen.jumpLine",{line:`${parsedQuery.line}${parsedQuery.column?`:${parsedQuery.column}`:""}`}):`${t("quickOpen.shown",{count:items.length})}${truncated?t("quickOpen.capped"):""}`}),jsxs54("span",{className:"ce-qo-footer-hints",children:[jsx60("kbd",{className:"ce-qo-kbd",children:"\u2191\u2193"})," ",t("quickOpen.hintNav")," \xB7"," ",jsx60("kbd",{className:"ce-qo-kbd",children:"\u21B5"})," ",t("quickOpen.hintOpen")," \xB7"," ",jsx60("kbd",{className:"ce-qo-kbd",children:"Esc"})," ",t("quickOpen.hintClose")]})]})]})}),document.body)]})}import{useEffect as useEffect37,useState as useState35}from"react";function createAiTouchedRuntime(sdk,syncOpenTabsFromDisk){let aiTouchedStore=new ProjectScopedStore([]),aiTouchedFetchedScopes=new Set,aiTouchedSubscribedScopes=new Set,aiTouchedRevisions=new Map,aiTouchedUnsubscribers=new Map,bumpAiTouchedRev=key=>{let next=(aiTouchedRevisions.get(key)??0)+1;return aiTouchedRevisions.set(key,next),next},ensureAiTouchedChannel=projectId=>{let key=scopeKey(projectId);if(!aiTouchedFetchedScopes.has(key)){aiTouchedFetchedScopes.add(key);let fetchRev=aiTouchedRevisions.get(key)??0;sdk.worker.call("activity.getAiTouchedFiles",{},{projectId}).then(res=>{if(!aiTouchedFetchedScopes.has(key)||(aiTouchedRevisions.get(key)??0)!==fetchRev)return;let files=res?.files;Array.isArray(files)&&aiTouchedStore.update(projectId,()=>files)}).catch(()=>{aiTouchedFetchedScopes.delete(key)})}aiTouchedSubscribedScopes.has(key)||(aiTouchedSubscribedScopes.add(key),sdk.worker.onEvent(evt=>{if(evt.event==="workspace.aiTouched"){let payload=evt.payload,files=payload?.files;Array.isArray(files)&&(bumpAiTouchedRev(key),aiTouchedStore.update(projectId,()=>files));let latestPaths=payload?.latestPaths;Array.isArray(latestPaths)&&latestPaths.length>0&&syncOpenTabsFromDisk(projectId,latestPaths);return}if(evt.event==="workspace.filesChanged"){let changedPaths=(evt.payload?.changes??[]).map(item=>item?.path).filter(p=>typeof p=="string"&&p.length>0);changedPaths.length>0&&syncOpenTabsFromDisk(projectId,changedPaths)}},{projectId}).then(unsub=>{if(!aiTouchedSubscribedScopes.has(key)){unsub();return}aiTouchedUnsubscribers.get(key)?.(),aiTouchedUnsubscribers.set(key,unsub)}).catch(()=>{aiTouchedSubscribedScopes.delete(key)}))};return{ensureAiTouchedChannel,useAiTouchedFiles:projectId=>{let key=scopeKey(projectId),[entry,setEntry]=useState35(()=>({scope:key,value:aiTouchedStore.get(projectId)})),files=entry.scope===key?entry.value:aiTouchedStore.get(projectId);return useEffect37(()=>(ensureAiTouchedChannel(projectId),setEntry({scope:key,value:aiTouchedStore.get(projectId)}),aiTouchedStore.subscribe((changedScope,next)=>{changedScope===key&&setEntry({scope:key,value:next})})),[key,projectId]),files},clearAiTouchedFiles:async projectId=>{let key=scopeKey(projectId);bumpAiTouchedRev(key),aiTouchedStore.update(projectId,()=>[]);try{await sdk.worker.call("activity.clearAiTouchedFiles",{},{projectId})}catch{aiTouchedFetchedScopes.delete(key)}},dispose(){for(let unsub of aiTouchedUnsubscribers.values())try{unsub()}catch{}aiTouchedUnsubscribers.clear(),aiTouchedFetchedScopes.clear(),aiTouchedSubscribedScopes.clear(),aiTouchedRevisions.clear(),aiTouchedStore.clear()}}}import{useEffect as useEffect38,useState as useState36}from"react";var EMPTY_DIAGNOSTICS={diagnostics:[],lspDiagnostics:[],truncated:!1};function diagnosticsListEqual(a,b){if(a.length!==b.length)return!1;for(let i=0;i<a.length;i+=1){let x=a[i],y=b[i];if(!x||!y||x.path!==y.path||x.line!==y.line||x.column!==y.column||x.endLine!==y.endLine||x.endColumn!==y.endColumn||x.severity!==y.severity||x.message!==y.message||x.source!==y.source||x.code!==y.code)return!1}return!0}function createDiagnosticsRuntime(sdk){let diagChannels=new Map;function publishDiagChannel(channel){channel.snapshot={diagnostics:buildMergedProjectDiagnostics(channel.lspDiagnostics,channel.editorDiagnosticsByPath),lspDiagnostics:channel.lspDiagnostics,truncated:channel.truncated};for(let listener of channel.listeners)listener(channel.snapshot)}function getOrCreateDiagChannel(projectId){let existing=diagChannels.get(projectId);if(existing)return existing;let channel={lspDiagnostics:[],editorDiagnosticsByPath:new Map,truncated:!1,snapshot:EMPTY_DIAGNOSTICS,listeners:new Set,unsubscribe:null,disposed:!1};diagChannels.set(projectId,channel);let diagApi=sdk.workbench?.diagnostics;if(diagApi){let pushedPaths=new Set;diagApi.list({projectId,limit:2e3}).then(res=>{if(channel.disposed||!res.ok)return;let preserved=pushedPaths.size>0?channel.lspDiagnostics.filter(item=>pushedPaths.has(item.path)):[],freshFromList=pushedPaths.size>0?res.data.diagnostics.filter(item=>!pushedPaths.has(item.path)):res.data.diagnostics;channel.lspDiagnostics=[...freshFromList,...preserved],channel.truncated=!!res.data.truncated,publishDiagChannel(channel)}).catch(()=>{}),channel.unsubscribe=diagApi.onDidChange(event=>{channel.disposed||(pushedPaths.add(event.path),channel.lspDiagnostics=mergeFileDiagnostics(channel.lspDiagnostics,event.path,event.diagnostics),publishDiagChannel(channel))},{projectId})}return channel}function reportEditorDiagnostics(projectId,filePath,diagnostics){if(!projectId||!filePath)return;let channel=getOrCreateDiagChannel(projectId),prev=channel.editorDiagnosticsByPath.get(filePath)??[];diagnosticsListEqual(prev,diagnostics)||(diagnostics.length===0?channel.editorDiagnosticsByPath.delete(filePath):channel.editorDiagnosticsByPath.set(filePath,diagnostics),publishDiagChannel(channel))}function releaseDiagChannelIfIdle(projectId){let channel=diagChannels.get(projectId);!channel||channel.listeners.size>0||(channel.disposed=!0,channel.unsubscribe?.(),channel.unsubscribe=null,diagChannels.delete(projectId))}function useProjectDiagnostics(projectId){let scope=scopeKey(projectId),readCurrent=()=>projectId?diagChannels.get(projectId)?.snapshot??EMPTY_DIAGNOSTICS:EMPTY_DIAGNOSTICS,[entry,setEntry]=useState36(()=>({scope,value:readCurrent()})),snapshot=entry.scope===scope?entry.value:readCurrent();return useEffect38(()=>{if(!projectId){setEntry({scope,value:EMPTY_DIAGNOSTICS});return}let channel=getOrCreateDiagChannel(projectId);setEntry({scope,value:channel.snapshot});let listener=next=>setEntry({scope,value:next});return channel.listeners.add(listener),()=>{channel.listeners.delete(listener),releaseDiagChannelIfIdle(projectId)}},[projectId,scope]),snapshot}return{useProjectDiagnostics,reportEditorDiagnostics,dispose(){for(let ch of diagChannels.values()){ch.disposed=!0;try{ch.unsubscribe?.()}catch{}ch.listeners.clear()}diagChannels.clear()}}}import{useEffect as useEffect39,useMemo as useMemo25,useState as useState37}from"react";function createEditorGroupsRuntime(sdk,onEnsureAiTouchedChannel){let externalSyncGens=new Map,watchSyncTimers=new Map,groupsByProject=new Map,tabsListeners=new Set,tabsHydratedScopes=new Set,tabsAutoOpenedScopes=new Set,tabsLoadPromises=new Map,tabsStoreDisposed=!1;function getGroupsState(projectId){return groupsByProject.get(scopeKey(projectId))??createEmptyEditorGroupsState()}function projectGroupsToTabsState(groupsState){let activeGroup=getActiveGroup(groupsState),tabs=getGroupTabEntries(groupsState,activeGroup);return groupsState.recentlyClosed&&groupsState.recentlyClosed.length>0?{tabs,activePath:activeGroup.activePath,recentlyClosed:groupsState.recentlyClosed}:{tabs,activePath:activeGroup.activePath}}function persistGroupsState(scope,state){if(tabsStoreDisposed)return;let payload=serializeEditorGroups(state);Promise.resolve(sdk.storage?.put?.(OPEN_TABS_STORAGE_KEY,payload,scope)).catch(()=>{})}function loadPersistedTabs(projectId){let scope=scopeKey(projectId);if(tabsHydratedScopes.has(scope))return Promise.resolve();let existingPromise=tabsLoadPromises.get(scope);if(existingPromise)return existingPromise;let task=(async()=>{try{let item=await sdk.storage?.get?.(OPEN_TABS_STORAGE_KEY,scope);if(tabsStoreDisposed)return;let persisted=parsePersistedEditorGroups(item?.value);tabsHydratedScopes.add(scope);let current=groupsByProject.get(scope)??createEmptyEditorGroupsState(),currentOpenPaths=getAllOpenPaths(current);if(persisted){let merged=hydrateEditorGroups(current,persisted),mergedOpenPaths=getAllOpenPaths(merged);if(merged!==current){groupsByProject.set(scope,merged);for(let listener of tabsListeners)listener(scope,merged)}if(currentOpenPaths.length>0)persistGroupsState(scope,merged);else{let activePath=getActiveGroup(merged).activePath;activePath&&mergedOpenPaths.length>0&&!tabsAutoOpenedScopes.has(scope)&&(tabsAutoOpenedScopes.add(scope),sdk.ui.openSurface({surfaceId:"code-viewer",resourceKey:CODE_EDITOR_RESOURCE_KEY,title:"Code Editor",params:{path:activePath,...projectId?{projectId}:{}}}))}}else currentOpenPaths.length>0&&persistGroupsState(scope,current)}catch{tabsHydratedScopes.add(scope)}finally{tabsLoadPromises.delete(scope)}})();return tabsLoadPromises.set(scope,task),task}function updateGroupsState(projectId,updater){let scope=scopeKey(projectId),prev=groupsByProject.get(scope)??createEmptyEditorGroupsState(),next=updater(prev);if(next!==prev){groupsByProject.set(scope,next);for(let listener of tabsListeners)listener(scope,next);editorGroupsPersistenceKey(prev)!==editorGroupsPersistenceKey(next)&&(scheduleWatchPathsSync(projectId,next),tabsHydratedScopes.has(scope)?persistGroupsState(scope,next):loadPersistedTabs(projectId))}}function useEditorTabs(projectId){let scope=scopeKey(projectId),[entry,setEntry]=useState37(()=>({scope,value:getGroupsState(projectId)})),groupsState=entry.scope===scope?entry.value:getGroupsState(projectId),state=useMemo25(()=>projectGroupsToTabsState(groupsState),[groupsState]);return useEffect39(()=>{let alive=!0;setEntry({scope,value:getGroupsState(projectId)});let listener=(changedScope,next)=>{alive&&changedScope===scope&&setEntry({scope,value:next})};return tabsListeners.add(listener),loadPersistedTabs(projectId),onEnsureAiTouchedChannel(projectId),scheduleWatchPathsSync(projectId,getGroupsState(projectId)),()=>{alive=!1,tabsListeners.delete(listener)}},[projectId,scope]),useMemo25(()=>({state,groupsState,getBuffer:path=>getGroupsState(projectId).buffers[path],updateBuffer:(path,change)=>updateGroupsState(projectId,prev=>{let current=prev.buffers[path];if(!current)return prev;let next=change(current);return next===current?prev:{...prev,buffers:{...prev.buffers,[path]:next}}}),openTab:(filePath,revealLine,revealColumn,range)=>updateGroupsState(projectId,prev=>openFileInGroup(prev,filePath,{revealLine,revealColumn,range})),setActiveTab:filePath=>updateGroupsState(projectId,prev=>openFileInGroup(prev,filePath)),clearExternalChange:filePath=>updateGroupsState(projectId,prev=>clearBufferExternalChange(prev,filePath)),markLoaded:(filePath,content,options)=>updateGroupsState(projectId,prev=>markBufferLoaded(prev,filePath,content,options)),updateStat:(filePath,options)=>updateGroupsState(projectId,prev=>updateBufferStat(prev,filePath,options)),updateDraft:(filePath,nextDraft)=>updateGroupsState(projectId,prev=>updateBufferDraft(prev,filePath,nextDraft)),markSaved:(filePath,savedContent,options)=>updateGroupsState(projectId,prev=>markBufferSaved(prev,filePath,savedContent,options)),closeTab:(filePath,cursor)=>updateGroupsState(projectId,prev=>closeTabInGroup(prev,prev.activeGroupId,filePath,cursor)),reopenLastClosedTab:()=>{let reopenedPath=null;return updateGroupsState(projectId,prev=>{let res=reopenLastClosedTabInActiveGroup(prev);return reopenedPath=res.reopenedPath,res.state}),reopenedPath},cycleTab:direction=>updateGroupsState(projectId,prev=>cycleTabInActiveGroup(prev,direction)),activateTabByIndex:oneBasedIndex=>updateGroupsState(projectId,prev=>activateTabByIndexInActiveGroup(prev,oneBasedIndex)),closeOtherTabs:keepPath=>updateGroupsState(projectId,prev=>closeOtherTabsInGroup(prev,prev.activeGroupId,keepPath)),closeTabsToRight:anchorPath=>updateGroupsState(projectId,prev=>closeTabsToRightInGroup(prev,prev.activeGroupId,anchorPath)),closeCleanTabs:()=>updateGroupsState(projectId,prev=>closeCleanTabsInGroup(prev,prev.activeGroupId)),renamePath:(fromPath,toPath)=>{updateGroupsState(projectId,prev=>renamePathAcrossGroups(prev,fromPath,toPath)),navHistoryStore.remapPath(projectId,fromPath,toPath)},closeByPrefix:targetPath=>{updateGroupsState(projectId,prev=>closePathsByPrefixAcrossGroups(prev,targetPath)),navHistoryStore.prunePath(projectId,targetPath)},findDirtyByPrefix:targetPath=>findDirtyBuffersByPrefix(getGroupsState(projectId),targetPath).map(buf=>({...buf,revealSeq:0})),focusGroup:groupId=>updateGroupsState(projectId,prev=>focusGroup(prev,groupId)),focusAdjacentGroup:direction=>updateGroupsState(projectId,prev=>focusAdjacentGroup(prev,direction)),splitGroup:(groupId,orientation,filePath)=>updateGroupsState(projectId,prev=>splitGroup(prev,groupId,orientation,filePath)),closeGroup:groupId=>updateGroupsState(projectId,prev=>closeGroup(prev,groupId)),openTabInGroup:(groupId,filePath,revealLine,revealColumn,range)=>updateGroupsState(projectId,prev=>openFileInGroup(prev,filePath,{groupId,revealLine,revealColumn,range})),closeTabInGroup:(groupId,filePath,cursor)=>updateGroupsState(projectId,prev=>closeTabInGroup(prev,groupId,filePath,cursor)),closeOtherTabsInGroup:(groupId,keepPath)=>updateGroupsState(projectId,prev=>closeOtherTabsInGroup(prev,groupId,keepPath)),closeTabsToRightInGroup:(groupId,anchorPath)=>updateGroupsState(projectId,prev=>closeTabsToRightInGroup(prev,groupId,anchorPath)),closeCleanTabsInGroup:groupId=>updateGroupsState(projectId,prev=>closeCleanTabsInGroup(prev,groupId)),moveTabBetweenGroups:(fromGroupId,toGroupId,filePath,targetIndex)=>updateGroupsState(projectId,prev=>moveTabBetweenGroups(prev,fromGroupId,toGroupId,filePath,targetIndex)),resizeBranch:(branchId,sizes)=>updateGroupsState(projectId,prev=>resizeBranch(prev,branchId,sizes))}),[groupsState,projectId,state])}let navHistoryStore=createEditorNavigationHistoryStore();function useNavigationHistory(projectId){let scope=scopeKey(projectId),[entry,setEntry]=useState37(()=>({scope,value:navHistoryStore.getState(projectId)})),state=entry.scope===scope?entry.value:navHistoryStore.getState(projectId);return useEffect39(()=>{let alive=!0;setEntry({scope,value:navHistoryStore.getState(projectId)});let unsub=navHistoryStore.subscribe((changedScope,next)=>{alive&&changedScope===scope&&setEntry({scope,value:next})});return()=>{alive=!1,unsub()}},[projectId,scope]),useMemo25(()=>({state,backTarget:peekBackTarget(state),forwardTarget:peekForwardTarget(state),recordOrigin:(origin,target)=>navHistoryStore.recordOrigin(projectId,origin,target),goBack:current=>navHistoryStore.goBack(projectId,current),goForward:current=>navHistoryStore.goForward(projectId,current),prunePath:deletedPath=>navHistoryStore.prunePath(projectId,deletedPath),remapPath:(fromPath,toPath)=>navHistoryStore.remapPath(projectId,fromPath,toPath),rollbackOrigin:(direction,originPath)=>navHistoryStore.rollbackOrigin(projectId,direction,originPath),isRecordingSuppressed:()=>navHistoryStore.isRecordingSuppressed(),runWithoutRecording:fn=>navHistoryStore.runWithoutRecording(fn)}),[projectId,state])}let scheduleWatchPathsSync=(projectId,state)=>{if(tabsStoreDisposed)return;let key=scopeKey(projectId),prevTimer=watchSyncTimers.get(key);prevTimer&&clearTimeout(prevTimer);let paths=getAllOpenPaths(state),timer=setTimeout(()=>{watchSyncTimers.delete(key),!tabsStoreDisposed&&sdk.worker.call("fs.setWatchedFiles",{paths},{projectId}).catch(()=>{})},120);watchSyncTimers.set(key,timer)};return{useEditorTabs,useNavigationHistory,openFileInProjectGroup(projectId,filePath,revealLine,revealColumn){updateGroupsState(projectId,prev=>openFileInGroup(prev,filePath,{revealLine,revealColumn}))},syncOpenTabsFromDisk:(projectId,rawPaths)=>{if(tabsStoreDisposed||!Array.isArray(rawPaths)||rawPaths.length===0)return;let key=scopeKey(projectId),uniquePaths=new Set;for(let raw of rawPaths){if(typeof raw!="string")continue;let normalized=raw.replace(/\\/gu,"/").replace(/^\/+|\/+$/gu,"");normalized&&uniquePaths.add(normalized)}if(uniquePaths.size===0)return;let currentGroups=getGroupsState(projectId);for(let filePath of uniquePaths){if(!currentGroups.buffers[filePath])continue;let genKey=`${key}::${filePath}`,nextGen=(externalSyncGens.get(genKey)??0)+1;externalSyncGens.set(genKey,nextGen),sdk.worker.call("fs.stat",{path:filePath},{projectId}).then(async st=>{if(tabsStoreDisposed||(externalSyncGens.get(genKey)??0)!==nextGen)return;let liveBuf=getGroupsState(projectId).buffers[filePath];if(!liveBuf)return;let mtimeMs=typeof st?.mtimeMs=="number"&&Number.isFinite(st.mtimeMs)?st.mtimeMs:void 0,fileSize=st?.size!==void 0&&Number(st.size)||0;if(liveBuf.loaded&&mtimeMs!==void 0&&liveBuf.mtimeMs!==void 0&&Math.abs(mtimeMs-liveBuf.mtimeMs)<1)return;if(liveBuf.binary||liveBuf.isDirty||fileSize>2097152){updateGroupsState(projectId,prev=>markBufferExternalChange(prev,filePath,"modified"));return}let readRes=await sdk.worker.call("fs.readFile",{path:filePath},{projectId});if(tabsStoreDisposed||(externalSyncGens.get(genKey)??0)!==nextGen)return;let freshContent=String(readRes?.content??"");updateGroupsState(projectId,prev=>{let latest=prev.buffers[filePath];return latest?latest.binary||latest.isDirty?markBufferExternalChange(prev,filePath,"modified"):latest.loaded&&latest.savedContent===freshContent&&mtimeMs===latest.mtimeMs?prev:markBufferLoaded(prev,filePath,freshContent,{mtimeMs,fileSize,forceReload:!1}):prev})},()=>{tabsStoreDisposed||(externalSyncGens.get(genKey)??0)!==nextGen||updateGroupsState(projectId,prev=>markBufferExternalChange(prev,filePath,"deleted"))})}},dispose(){tabsStoreDisposed=!0;for(let timer of watchSyncTimers.values())clearTimeout(timer);watchSyncTimers.clear(),externalSyncGens.clear(),groupsByProject.clear(),tabsListeners.clear(),tabsHydratedScopes.clear(),tabsAutoOpenedScopes.clear(),tabsLoadPromises.clear()}}}var tokens_layout_default=`/**
 * @file examples/plugins/code-explorer-ide/src/client/styles/tokens-layout.css
 * @implementation Code Explorer IDE \u8BBE\u8BA1\u4EE4\u724C\uFF08--ce-*\uFF09\u4E0E\u57FA\u7840\u5E03\u5C40\u6837\u5F0F\u3002
 * @updated 2026-12-26
 */

[data-plugin-id='community.code-explorer-ide'] {
  --ce-radius: var(--radius-sm, 6px);
  --ce-bg: var(--ui-background);
  --ce-fg: var(--ui-foreground);
  --ce-card: var(--ui-card, var(--ui-background));
  --ce-sidebar: var(--ui-sidebar, var(--ui-background));
  --ce-muted: var(--ui-muted);
  --ce-muted-fg: var(--ui-muted-foreground);
  --ce-hover: var(--ui-accent);
  --ce-active: var(--ui-selected);
  --ce-primary: var(--ui-primary);
  --ce-accent: var(--ui-primary);
  --ce-surface: var(--ui-card, var(--ui-background));
  --ce-surface-hover: var(--ui-accent);
  --ce-surface-muted: var(--ui-muted);
  --ce-surface-elevated: var(--ui-popover, var(--ce-card));
  --ce-text: var(--ui-foreground);
  --ce-primary-fg: var(--ui-primary-foreground);
  --ce-border: var(--ui-border);
  --ce-success: var(--ui-success);
  --ce-warning: var(--ui-warning);
  --ce-destructive: var(--ui-destructive);
  --ce-info: var(--ui-info);
  --ce-font-body: var(--font-body, system-ui, -apple-system, sans-serif);
  --ce-font-mono: var(
    --font-mono,
    ui-monospace,
    SFMono-Regular,
    Menlo,
    Monaco,
    Consolas,
    monospace
  );

  color: var(--ce-fg);
  font-family: var(--ce-font-body);
}

/* \u2500\u2500 Shared Controls \u2500\u2500 */
[data-plugin-id='community.code-explorer-ide'] .ce-btn {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: 4px;
  border: 1px solid transparent;
  background: transparent;
  color: inherit;
  border-radius: var(--ce-radius);
  padding: 2px 7px;
  height: 24px;
  font-size: 11px;
  font-weight: 450;
  line-height: 1.3;
  cursor: pointer;
  transition:
    background-color 120ms ease,
    border-color 120ms ease,
    color 120ms ease;
  white-space: nowrap;
}

[data-plugin-id='community.code-explorer-ide'] .ce-btn:hover:not(:disabled) {
  background: var(--ce-hover);
}

[data-plugin-id='community.code-explorer-ide'] .ce-btn:disabled {
  opacity: 0.55;
  cursor: default;
}

[data-plugin-id='community.code-explorer-ide'] .ce-btn[data-active='true'] {
  background: var(--ce-active);
  border-color: color-mix(in srgb, var(--ce-primary) 28%, transparent);
  color: var(--ce-fg);
  font-weight: 550;
}

[data-plugin-id='community.code-explorer-ide'] .ce-btn-outline {
  border-color: var(--ce-border);
  background: var(--ce-card);
}

[data-plugin-id='community.code-explorer-ide'] .ce-btn-primary {
  background: var(--ce-primary);
  color: var(--ce-primary-fg);
  border-color: var(--ce-primary);
  font-weight: 550;
}

[data-plugin-id='community.code-explorer-ide'] .ce-btn-primary:hover:not(:disabled) {
  background: color-mix(in srgb, var(--ce-primary) 88%, var(--ce-bg));
}

[data-plugin-id='community.code-explorer-ide'] .ce-icon-btn {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 22px;
  height: 22px;
  border: none;
  background: transparent;
  color: var(--ce-muted-fg);
  border-radius: 5px;
  cursor: pointer;
  padding: 0;
  flex-shrink: 0;
  transition:
    background-color 120ms ease,
    color 120ms ease;
}

[data-plugin-id='community.code-explorer-ide'] .ce-icon-btn:hover {
  background: var(--ce-hover);
  color: var(--ce-fg);
}

[data-plugin-id='community.code-explorer-ide'] .ce-icon-btn--sm {
  width: 18px;
  height: 18px;
}

[data-plugin-id='community.code-explorer-ide'] .ce-icon-btn[data-pinned='true'] {
  color: var(--ce-primary);
}

[data-plugin-id='community.code-explorer-ide'] .ce-input {
  width: 100%;
  min-width: 0;
  height: 26px;
  padding: 0 8px;
  border-radius: var(--ce-radius);
  border: 1px solid var(--ce-border);
  background: var(--ce-card);
  color: var(--ce-fg);
  font-size: 11px;
  font-family: var(--ce-font-body);
  outline: none;
  transition:
    border-color 120ms ease,
    box-shadow 120ms ease;
}

[data-plugin-id='community.code-explorer-ide'] .ce-input::placeholder {
  color: var(--ce-muted-fg);
}

[data-plugin-id='community.code-explorer-ide'] .ce-input:focus {
  border-color: var(--ce-primary);
}

[data-plugin-id='community.code-explorer-ide'] .ce-input--clearable {
  padding-right: 22px;
}

[data-plugin-id='community.code-explorer-ide'] .ce-input--find {
  width: 148px;
  height: 24px;
}

[data-plugin-id='community.code-explorer-ide'] .ce-input--search {
  flex: 1;
  height: 28px;
  font-size: 12px;
}

[data-plugin-id='community.code-explorer-ide'] .ce-tabs {
  display: inline-flex;
  align-items: center;
  gap: 2px;
  padding: 2px;
  border-radius: calc(var(--ce-radius) + 1px);
  background: var(--ce-muted);
  border: 1px solid var(--ce-border);
}

[data-plugin-id='community.code-explorer-ide'] .ce-tabs .ce-btn {
  height: 20px;
  padding: 0 7px;
  border-radius: calc(var(--ce-radius) - 2px);
  color: var(--ce-muted-fg);
}

[data-plugin-id='community.code-explorer-ide'] .ce-tabs .ce-btn[data-active='true'] {
  background: var(--ce-card);
  border-color: var(--ce-border);
  color: var(--ce-fg);
  font-weight: 550;
  box-shadow: 0 1px 2px var(--ui-shadow, rgb(0 0 0 / 0.06));
}
`;var rows_tree_default=`/**
 * @file examples/plugins/code-explorer-ide/src/client/styles/rows-tree.css
 * @implementation Code Explorer IDE \u884C\u5143\u7D20\u3001\u5FBD\u7AE0\u3001\u6587\u4EF6\u6811\u8282\u70B9\u4E0E\u56FE\u6807\u914D\u8272\u6837\u5F0F\u3002
 * @updated 2026-12-26
 */

/* \u2500\u2500 Rows & Tree \u2500\u2500 */
[data-plugin-id='community.code-explorer-ide'] .ce-row {
  display: flex;
  align-items: center;
  gap: 5px;
  width: 100%;
  min-width: 0;
  padding: 3px 6px;
  border: none;
  border-radius: 5px;
  background: transparent;
  color: inherit;
  font-size: 12px;
  line-height: 1.35;
  text-align: left;
  cursor: pointer;
  transition: background-color 100ms ease;
}

[data-plugin-id='community.code-explorer-ide'] .ce-row:hover {
  background: var(--ce-hover);
}

[data-plugin-id='community.code-explorer-ide'] .ce-row[data-active='true'] {
  background: var(--ce-active);
  font-weight: 500;
}

[data-plugin-id='community.code-explorer-ide'] .ce-row-label {
  flex: 1;
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

[data-plugin-id='community.code-explorer-ide'] .ce-row-label--compact {
  font-size: 11px;
}

[data-plugin-id='community.code-explorer-ide'] .ce-row-actions {
  opacity: 0;
  transition: opacity 100ms ease;
  display: inline-flex;
  align-items: center;
  gap: 2px;
  flex-shrink: 0;
}

[data-plugin-id='community.code-explorer-ide'] .ce-row:hover .ce-row-actions,
[data-plugin-id='community.code-explorer-ide'] .ce-row:focus-within .ce-row-actions {
  opacity: 1;
}

/* \u2500\u2500 Pills, Badges & Dots \u2500\u2500 */
[data-plugin-id='community.code-explorer-ide'] .ce-pill {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  border-radius: 999px;
  padding: 0 5px;
  min-width: 16px;
  height: 16px;
  font-size: 10px;
  font-family: var(--ce-font-mono);
  font-weight: 600;
  flex-shrink: 0;
}

[data-plugin-id='community.code-explorer-ide'] .ce-pill--muted {
  background: var(--ce-hover);
  color: var(--ce-muted-fg);
}

[data-plugin-id='community.code-explorer-ide'] .ce-pill--active {
  background: var(--ce-active);
  color: var(--ce-fg);
}

[data-plugin-id='community.code-explorer-ide'] .ce-pill--success {
  color: var(--ce-success);
  background: color-mix(in srgb, var(--ce-success) 15%, transparent);
}

[data-plugin-id='community.code-explorer-ide'] .ce-pill--warning {
  color: var(--ce-warning);
  background: color-mix(in srgb, var(--ce-warning) 16%, transparent);
}

[data-plugin-id='community.code-explorer-ide'] .ce-pill--destructive {
  color: var(--ce-destructive);
  background: color-mix(in srgb, var(--ce-destructive) 15%, transparent);
}

[data-plugin-id='community.code-explorer-ide'] .ce-pill--info {
  color: var(--ce-info);
  background: color-mix(in srgb, var(--ce-info) 15%, transparent);
}

[data-plugin-id='community.code-explorer-ide'] .ce-dot {
  width: 6px;
  height: 6px;
  border-radius: 999px;
  flex-shrink: 0;
}

[data-plugin-id='community.code-explorer-ide'] .ce-dot--warning {
  background: var(--ce-warning);
}

[data-plugin-id='community.code-explorer-ide'] .ce-dot--success {
  background: var(--ce-success);
}

/* \u2500\u2500 File & Folder Icon Accents \u2500\u2500 */
[data-plugin-id='community.code-explorer-ide'] .ce-icon-muted {
  color: var(--ce-muted-fg);
  flex-shrink: 0;
}

[data-plugin-id='community.code-explorer-ide'] .ce-folder-icon {
  color: var(--ce-info);
  flex-shrink: 0;
}

[data-plugin-id='community.code-explorer-ide'] .ce-file-icon {
  flex-shrink: 0;
}

[data-plugin-id='community.code-explorer-ide'] .ce-file-icon--ts {
  color: var(--ce-info);
}

[data-plugin-id='community.code-explorer-ide'] .ce-file-icon--js,
[data-plugin-id='community.code-explorer-ide'] .ce-file-icon--json {
  color: var(--ce-warning);
}

[data-plugin-id='community.code-explorer-ide'] .ce-file-icon--css {
  color: color-mix(in srgb, var(--ce-info) 65%, var(--ce-destructive));
}

[data-plugin-id='community.code-explorer-ide'] .ce-file-icon--py {
  color: var(--ce-success);
}

[data-plugin-id='community.code-explorer-ide'] .ce-file-icon--rs {
  color: var(--ce-destructive);
}

[data-plugin-id='community.code-explorer-ide'] .ce-file-icon--md,
[data-plugin-id='community.code-explorer-ide'] .ce-file-icon--default {
  color: var(--ce-muted-fg);
}
`;var sidebar_explorer_default=`/**
 * @file examples/plugins/code-explorer-ide/src/client/styles/sidebar-explorer.css
 * @implementation Code Explorer IDE \u6587\u4EF6\u8D44\u6E90\u7BA1\u7406\u5668\u4FA7\u8FB9\u680F\u5BB9\u5668\u6837\u5F0F\u3002
 * @updated 2026-12-26
 */

/* \u2500\u2500 Sidebar Explorer \u2500\u2500 */
[data-plugin-id='community.code-explorer-ide'].ce-sidebar {
  display: flex;
  flex-direction: column;
  gap: 6px;
  width: 100%;
  height: 100%;
  min-width: 0;
  min-height: 0;
}

[data-plugin-id='community.code-explorer-ide'] .ce-sidebar-sticky {
  position: sticky;
  top: 0;
  z-index: 2;
  background: var(--ce-sidebar);
  padding: 2px 0 6px;
  border-bottom: 1px solid var(--ce-border);
  display: flex;
  flex-direction: column;
  gap: 5px;
}

[data-plugin-id='community.code-explorer-ide'] .ce-sidebar-bar {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 4px;
}

[data-plugin-id='community.code-explorer-ide'] .ce-sidebar-actions {
  display: inline-flex;
  align-items: center;
  gap: 2px;
}

[data-plugin-id='community.code-explorer-ide'] .ce-filter-wrap {
  position: relative;
  display: flex;
  align-items: center;
}

[data-plugin-id='community.code-explorer-ide'] .ce-filter-clear {
  position: absolute;
  right: 3px;
}

[data-plugin-id='community.code-explorer-ide'] .ce-list {
  display: flex;
  flex-direction: column;
  gap: 1px;
  padding-top: 2px;
}

[data-plugin-id='community.code-explorer-ide'] .ce-loading-row {
  font-size: 11px;
  color: var(--ce-muted-fg);
  padding-block: 2px;
}

[data-plugin-id='community.code-explorer-ide'] .ce-empty {
  font-size: 11px;
  color: var(--ce-muted-fg);
  padding: 8px 4px;
}

[data-plugin-id='community.code-explorer-ide'] .ce-error {
  font-size: 11px;
  color: var(--ce-destructive);
  padding: 2px 4px;
}
`;var surfaces_search_default=`/**
 * @file examples/plugins/code-explorer-ide/src/client/styles/surfaces-search.css
 * @implementation Code Explorer IDE \u5DE5\u4F5C\u533A\u4E3B\u9762\u677F\u3001\u57FA\u7840\u641C\u7D22\u4E0E\u72B6\u6001\u680F\u6837\u5F0F\u3002
 * @updated 2026-12-29T20:48:00-08:00
 */

/* \u2500\u2500 Surfaces (CodeViewer, Search) \u2500\u2500 */
[data-plugin-id='community.code-explorer-ide'].ce-surface {
  display: flex;
  flex-direction: column;
  gap: 8px;
  width: 100%;
  height: 100%;
  min-width: 0;
  min-height: 0;
  overflow: hidden;
  box-sizing: border-box;
}

[data-plugin-id='community.code-explorer-ide'] .ce-toolbar {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  padding: 2px 0;
}

[data-plugin-id='community.code-explorer-ide'] .ce-toolbar-group {
  display: flex;
  align-items: center;
  gap: 6px;
  flex-wrap: wrap;
  min-width: 0;
}

[data-plugin-id='community.code-explorer-ide'] .ce-meta-mono {
  font-size: 11px;
  color: var(--ce-muted-fg);
  font-family: var(--ce-font-mono);
}

/* \u2500\u2500 Workspace Search \u2500\u2500 */
[data-plugin-id='community.code-explorer-ide'] .ce-search-form {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 6px;
  min-width: 0;
}

[data-plugin-id='community.code-explorer-ide'] .ce-search-controls {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  flex-shrink: 0;
}

[data-plugin-id='community.code-explorer-ide'].ce-surface--sidebar-search {
  padding: 6px 8px;
  min-width: 0;
  width: 100%;
  box-sizing: border-box;
  overflow-x: hidden;
}

[data-plugin-id='community.code-explorer-ide'].ce-surface--sidebar-search .ce-search-form {
  flex-direction: column;
  align-items: stretch;
  min-width: 0;
  width: 100%;
}

[data-plugin-id='community.code-explorer-ide'].ce-surface--sidebar-search .ce-input--search {
  flex: 1 1 0;
  width: 0;
  min-width: 0;
}

[data-plugin-id='community.code-explorer-ide'].ce-surface--sidebar-search .ce-search-controls {
  justify-content: space-between;
}

[data-plugin-id='community.code-explorer-ide'] .ce-search-summary {
  font-size: 11px;
  color: var(--ce-muted-fg);
  flex-shrink: 0;
}

[data-plugin-id='community.code-explorer-ide'] .ce-search-results {
  display: flex;
  flex-direction: column;
  gap: 8px;
  flex: 1 1 0;
  min-width: 0;
  min-height: 0;
  overflow-y: auto;
  overflow-x: hidden;
  overscroll-behavior: contain;
  padding-right: 2px;
  padding-bottom: 12px;
}

[data-plugin-id='community.code-explorer-ide'] .ce-search-group-path {
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  min-width: 0;
}

[data-plugin-id='community.code-explorer-ide'] .ce-search-group {
  flex-shrink: 0;
  border: 1px solid var(--ce-border);
  border-radius: var(--ce-radius);
  overflow: hidden;
  background: var(--ce-card);
}

[data-plugin-id='community.code-explorer-ide'] .ce-search-group-hdr {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 6px;
  padding: 4px 8px;
  background: var(--ce-muted);
  font-size: 11px;
  font-family: var(--ce-font-mono);
  font-weight: 600;
}

[data-plugin-id='community.code-explorer-ide'] .ce-search-match {
  border-radius: 0;
  padding: 3px 8px;
  font-family: var(--ce-font-mono);
  font-size: 11px;
}

[data-plugin-id='community.code-explorer-ide'] .ce-search-line {
  color: var(--ce-muted-fg);
  min-width: 34px;
  text-align: right;
  flex-shrink: 0;
}

/* \u2500\u2500 Status Bar \u2500\u2500 */
[data-plugin-id='community.code-explorer-ide'].ce-status-bar {
  display: inline-flex;
  align-items: center;
  gap: 6px;
}

[data-plugin-id='community.code-explorer-ide'] .ce-status-branch {
  font-family: var(--ce-font-mono);
  font-weight: 500;
}

[data-plugin-id='community.code-explorer-ide'] .ce-status-dirty {
  color: var(--ce-warning);
  font-weight: 600;
}

[data-plugin-id='community.code-explorer-ide'] .ce-status-tools {
  display: inline-flex;
  align-items: center;
  gap: 3px;
  font-size: 11px;
  color: var(--ce-muted-fg);
  padding-left: 2px;
}
`;var monaco_problems_default=`/**
 * @file examples/plugins/code-explorer-ide/src/client/styles/monaco-problems.css
 * @implementation Code Explorer IDE Monaco \u53EF\u7F16\u8F91\u9762\u677F\u3001\u51B2\u7A81\u6A2A\u5E45\u4E0E\u95EE\u9898\u62BD\u5C49\u6837\u5F0F\u3002
 * @updated 2026-12-26
 */

/* \u2500\u2500 Monaco Editable Surface, Conflict Banner & Problems Drawer \u2500\u2500 */
[data-plugin-id='community.code-explorer-ide'].ce-surface--editor {
  gap: 4px;
}

[data-plugin-id='community.code-explorer-ide'] .ce-editor-shell {
  position: relative;
  flex: 1 1 0;
  min-height: 0;
  border: 1px solid var(--ce-border);
  border-radius: var(--ce-radius);
  overflow: hidden;
  background: var(--ce-bg);
}

[data-plugin-id='community.code-explorer-ide'] .ce-meta-mono,
[data-plugin-id='community.code-explorer-ide'] .ce-diag-count,
[data-plugin-id='community.code-explorer-ide'] .ce-problems-loc,
[data-plugin-id='community.code-explorer-ide'] .ce-pill {
  font-variant-numeric: tabular-nums;
}

[data-plugin-id='community.code-explorer-ide'] .ce-btn:focus-visible,
[data-plugin-id='community.code-explorer-ide'] .ce-icon-btn:focus-visible,
[data-plugin-id='community.code-explorer-ide'] .ce-problems-item:focus-visible {
  outline: 2px solid var(--ce-primary);
  outline-offset: 1px;
}

[data-plugin-id='community.code-explorer-ide'] .ce-btn-danger {
  background: var(--ce-destructive);
  color: var(--ui-destructive-foreground);
  border-color: var(--ce-destructive);
  font-weight: 550;
}

[data-plugin-id='community.code-explorer-ide'] .ce-btn-danger:hover:not(:disabled) {
  opacity: 0.9;
}

[data-plugin-id='community.code-explorer-ide'] .ce-dirty-pill {
  display: inline-flex;
  align-items: center;
  gap: 5px;
  padding: 1px 7px;
  height: 20px;
  border-radius: 999px;
  font-size: 11px;
  font-weight: 550;
  white-space: nowrap;
  flex-shrink: 0;
  background: color-mix(in srgb, var(--ce-warning) 16%, transparent);
  color: var(--ce-warning);
  border: 1px solid color-mix(in srgb, var(--ce-warning) 35%, transparent);
}

[data-plugin-id='community.code-explorer-ide'] .ce-dirty-dot {
  width: 6px;
  height: 6px;
  border-radius: 50%;
  background: var(--ce-warning);
}

[data-plugin-id='community.code-explorer-ide'] .ce-diag-trigger,
[data-plugin-id='community.code-explorer-ide'] .ce-status-diag {
  display: inline-flex;
  align-items: center;
  gap: 7px;
  white-space: nowrap;
  flex-shrink: 0;
}

[data-plugin-id='community.code-explorer-ide'] .ce-status-diag {
  padding: 0 6px;
  font-size: 11px;
  color: var(--ce-muted-fg);
}

[data-plugin-id='community.code-explorer-ide'] .ce-diag-count {
  display: inline-flex;
  align-items: center;
  gap: 3px;
  font-family: var(--ce-font-mono);
  font-size: 11px;
  color: var(--ce-muted-fg);
}

[data-plugin-id='community.code-explorer-ide'] .ce-diag-count--error {
  color: var(--ce-destructive);
  font-weight: 600;
}

[data-plugin-id='community.code-explorer-ide'] .ce-diag-count--warning {
  color: var(--ce-warning);
  font-weight: 600;
}

[data-plugin-id='community.code-explorer-ide'] .ce-conflict-banner {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
  flex-wrap: wrap;
  padding: 7px 10px;
  margin-bottom: 8px;
  border-radius: var(--ce-radius);
  border: 1px solid color-mix(in srgb, var(--ce-warning) 45%, var(--ce-border));
  background: color-mix(in srgb, var(--ce-warning) 12%, var(--ce-card));
  color: var(--ce-fg);
  font-size: 12px;
}

[data-plugin-id='community.code-explorer-ide'] .ce-conflict-copy {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  min-width: 0;
  color: var(--ce-fg);
}

[data-plugin-id='community.code-explorer-ide'] .ce-conflict-copy svg {
  color: var(--ce-warning);
  flex-shrink: 0;
}

[data-plugin-id='community.code-explorer-ide'].ce-bottom-slot {
  display: flex;
  flex-direction: column;
  width: 100%;
  height: 100%;
  min-width: 0;
  min-height: 0;
}

[data-plugin-id='community.code-explorer-ide'] .ce-problems-drawer {
  display: flex;
  flex-direction: column;
  margin-top: 2px;
  max-height: 210px;
  border: 1px solid var(--ce-border);
  border-radius: var(--ce-radius);
  background: var(--ce-card);
  overflow: hidden;
  flex-shrink: 0;
}

[data-plugin-id='community.code-explorer-ide'] .ce-problems-drawer--embedded {
  margin-top: 0;
  max-height: none;
  flex: 1 1 auto;
  min-height: 0;
  height: 100%;
  width: 100%;
  border: none;
  border-radius: 0;
  background: transparent;
}

[data-plugin-id='community.code-explorer-ide'] .ce-problems-header {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  padding: 5px 8px;
  border-bottom: 1px solid var(--ce-border);
  background: var(--ce-muted);
}

[data-plugin-id='community.code-explorer-ide'] .ce-problems-title {
  font-size: 11px;
  font-weight: 600;
  color: var(--ce-fg);
  white-space: nowrap;
}

[data-plugin-id='community.code-explorer-ide'] .ce-problems-list {
  overflow-y: auto;
  padding: 4px;
}

[data-plugin-id='community.code-explorer-ide'] .ce-problems-empty {
  padding: 16px 12px;
  text-align: center;
  font-size: 12px;
  color: var(--ce-muted-fg);
}

[data-plugin-id='community.code-explorer-ide'] .ce-problems-group + .ce-problems-group {
  margin-top: 4px;
}

[data-plugin-id='community.code-explorer-ide'] .ce-problems-group-header {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 6px;
  padding: 3px 6px;
  font-size: 11px;
  font-weight: 550;
  color: var(--ce-muted-fg);
}

[data-plugin-id='community.code-explorer-ide'] .ce-problems-path {
  font-family: var(--ce-font-mono);
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

[data-plugin-id='community.code-explorer-ide'] .ce-problems-item {
  display: grid;
  grid-template-columns: 16px minmax(0, 1fr) auto auto;
  align-items: center;
  gap: 8px;
  width: 100%;
  padding: 4px 8px;
  border: none;
  border-radius: 5px;
  background: transparent;
  color: var(--ce-fg);
  font-size: 12px;
  line-height: 1.4;
  text-align: left;
  cursor: pointer;
}

[data-plugin-id='community.code-explorer-ide'] .ce-problems-item:hover {
  background: var(--ce-hover);
}

[data-plugin-id='community.code-explorer-ide'] .ce-problems-icon {
  display: inline-flex;
  align-items: center;
  justify-content: center;
}

[data-plugin-id='community.code-explorer-ide'] .ce-problems-icon--error {
  color: var(--ce-destructive);
}

[data-plugin-id='community.code-explorer-ide'] .ce-problems-icon--warning {
  color: var(--ce-warning);
}

[data-plugin-id='community.code-explorer-ide'] .ce-problems-icon--info,
[data-plugin-id='community.code-explorer-ide'] .ce-problems-icon--hint {
  color: var(--ce-info);
}

[data-plugin-id='community.code-explorer-ide'] .ce-problems-message {
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

[data-plugin-id='community.code-explorer-ide'] .ce-problems-code {
  font-family: var(--ce-font-mono);
  font-size: 11px;
  color: var(--ce-muted-fg);
  white-space: nowrap;
}

[data-plugin-id='community.code-explorer-ide'] .ce-problems-loc {
  font-family: var(--ce-font-mono);
  font-size: 11px;
  color: var(--ce-muted-fg);
  white-space: nowrap;
}

@media (prefers-reduced-motion: reduce) {
  [data-plugin-id='community.code-explorer-ide'] .ce-btn,
  [data-plugin-id='community.code-explorer-ide'] .ce-icon-btn,
  [data-plugin-id='community.code-explorer-ide'] .ce-row,
  [data-plugin-id='community.code-explorer-ide'] .ce-row-actions {
    transition: none;
  }
}

[data-plugin-id='community.code-explorer-ide'] .ce-problems-scan-meta {
  font-size: 11px;
  color: var(--ce-muted-fg);
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}

[data-plugin-id='community.code-explorer-ide'] .ce-problems-subbar {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  flex-wrap: wrap;
  padding: 4px 8px;
  border-bottom: 1px solid var(--ce-border);
  background: var(--ce-card);
}

[data-plugin-id='community.code-explorer-ide'] .ce-problems-subbar-left,
[data-plugin-id='community.code-explorer-ide'] .ce-problems-subbar-right {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  flex-wrap: wrap;
  min-width: 0;
}

[data-plugin-id='community.code-explorer-ide'] .ce-problems-search {
  height: 22px;
  width: 170px;
  max-width: 100%;
  padding: 0 7px;
  border-radius: var(--ce-radius);
  border: 1px solid var(--ce-border);
  background: var(--ce-bg);
  color: var(--ce-fg);
  font-size: 11px;
}

[data-plugin-id='community.code-explorer-ide'] .ce-problems-search:focus {
  outline: 1.5px solid var(--ce-primary);
  outline-offset: 0;
}

[data-plugin-id='community.code-explorer-ide'] .ce-problems-group-actions {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  flex-shrink: 0;
}

[data-plugin-id='community.code-explorer-ide'] .ce-problems-row-actions {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  flex-shrink: 0;
  opacity: 0.78;
  transition: opacity 120ms ease;
}

[data-plugin-id='community.code-explorer-ide'] .ce-problems-row:hover .ce-problems-row-actions,
[data-plugin-id='community.code-explorer-ide']
  .ce-problems-row:focus-within
  .ce-problems-row-actions {
  opacity: 1;
}

[data-plugin-id='community.code-explorer-ide'] .ce-problems-file-tag {
  font-family: var(--ce-font-mono);
  font-size: 10.5px;
  color: var(--ce-muted-fg);
  white-space: nowrap;
  max-width: 180px;
  overflow: hidden;
  text-overflow: ellipsis;
}

[data-plugin-id='community.code-explorer-ide'] .ce-problems-scan-btn {
  background: color-mix(in srgb, var(--ce-primary) 12%, var(--ce-card));
  border-color: color-mix(in srgb, var(--ce-primary) 40%, var(--ce-border));
  color: var(--ce-primary);
  font-weight: 550;
}

[data-plugin-id='community.code-explorer-ide'] .ce-problems-scan-btn:hover:not(:disabled) {
  background: color-mix(in srgb, var(--ce-primary) 20%, var(--ce-card));
}

[data-plugin-id='community.code-explorer-ide'] .ce-problems-batch-ai-btn {
  height: 20px;
  padding: 0 6px;
  font-size: 10.5px;
  color: var(--ce-primary);
}
`;var tabs_references_default=`/**
 * @file examples/plugins/code-explorer-ide/src/client/styles/tabs-references.css
 * @implementation Code Explorer IDE \u591A\u6807\u7B7E\u7F16\u8F91\u5668\u680F\u3001\u672A\u4FDD\u5B58\u5173\u95ED\u786E\u8BA4\u4E0E\u5F15\u7528\u9884\u89C8\u6837\u5F0F\u3002
 * @updated 2026-12-26
 */

/* \u2500\u2500 Phase 2B-3: Multi-tab Editor Bar, Dirty Close Confirm, References & Tree Diagnostics \u2500\u2500 */
[data-plugin-id='community.code-explorer-ide'] .ce-file-icon--go {
  color: var(--ui-info);
}

:is(.dark, [data-theme='dark'], [data-theme='midnight'])
  [data-plugin-id='community.code-explorer-ide']
  .ce-file-icon--go {
  color: var(--ui-info);
}

[data-plugin-id='community.code-explorer-ide'] .ce-editor-tabs-bar {
  display: flex;
  align-items: stretch;
  gap: 4px;
  min-width: 0;
  border-bottom: 1px solid var(--ce-border);
}

[data-plugin-id='community.code-explorer-ide'] .ce-nav-history-group {
  display: inline-flex;
  align-items: center;
  gap: 2px;
  padding: 0 4px 0 6px;
  flex-shrink: 0;
  border-right: 1px solid var(--ce-border);
}

[data-plugin-id='community.code-explorer-ide'] .ce-nav-history-btn {
  width: 22px;
  height: 22px;
  padding: 0;
}

[data-plugin-id='community.code-explorer-ide'] .ce-editor-tabs {
  display: flex;
  align-items: stretch;
  gap: 2px;
  flex: 1;
  min-width: 0;
  overflow-x: auto;
  overflow-y: hidden;
  padding: 2px 2px 0;
  scrollbar-width: none;
  -ms-overflow-style: none;
}

[data-plugin-id='community.code-explorer-ide'] .ce-editor-tab-wrap {
  display: inline-flex;
  align-items: center;
  flex-shrink: 0;
  border: 1px solid transparent;
  border-bottom: none;
  border-radius: 6px 6px 0 0;
  background: transparent;
  transition:
    background-color 120ms ease,
    border-color 120ms ease;
}

[data-plugin-id='community.code-explorer-ide'] .ce-editor-tab-wrap:hover {
  background: var(--ce-hover);
}

[data-plugin-id='community.code-explorer-ide'] .ce-editor-tab-wrap[data-active='true'] {
  background: var(--ce-card);
  border-color: var(--ce-border);
  box-shadow: inset 0 2px 0 var(--ce-primary);
}

[data-plugin-id='community.code-explorer-ide'] .ce-editor-tab {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  padding: 5px 6px 5px 9px;
  border: none;
  background: transparent;
  color: var(--ce-muted-fg);
  font-size: 12px;
  line-height: 1.3;
  white-space: nowrap;
  flex-shrink: 0;
  cursor: pointer;
}

[data-plugin-id='community.code-explorer-ide']
  .ce-editor-tab-wrap[data-active='true']
  .ce-editor-tab {
  color: var(--ce-fg);
  font-weight: 550;
}

[data-plugin-id='community.code-explorer-ide'] .ce-editor-tab-label {
  max-width: 160px;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

[data-plugin-id='community.code-explorer-ide'] .ce-tab-dirty-dot {
  width: 6px;
  height: 6px;
  border-radius: 999px;
  background: var(--ce-warning);
  flex-shrink: 0;
}

[data-plugin-id='community.code-explorer-ide'] .ce-tab-diag {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  min-width: 16px;
  height: 16px;
  padding: 0 4px;
  border-radius: 999px;
  font-size: 10px;
  font-weight: 600;
  font-variant-numeric: tabular-nums;
  line-height: 1;
}

[data-plugin-id='community.code-explorer-ide'] .ce-tab-diag--error,
[data-plugin-id='community.code-explorer-ide'] .ce-tree-diag-badge--error {
  background: color-mix(in srgb, var(--ce-destructive) 14%, transparent);
  color: var(--ui-destructive);
}

[data-plugin-id='community.code-explorer-ide'] .ce-tab-diag--warning,
[data-plugin-id='community.code-explorer-ide'] .ce-tree-diag-badge--warning {
  background: color-mix(in srgb, var(--ce-warning) 16%, transparent);
  color: var(--ui-warning);
}

:is(.dark, [data-theme='dark'], [data-theme='midnight'])
  [data-plugin-id='community.code-explorer-ide']
  .ce-tab-diag--error,
:is(.dark, [data-theme='dark'], [data-theme='midnight'])
  [data-plugin-id='community.code-explorer-ide']
  .ce-tree-diag-badge--error {
  color: var(--ui-destructive);
}

:is(.dark, [data-theme='dark'], [data-theme='midnight'])
  [data-plugin-id='community.code-explorer-ide']
  .ce-tab-diag--warning,
:is(.dark, [data-theme='dark'], [data-theme='midnight'])
  [data-plugin-id='community.code-explorer-ide']
  .ce-tree-diag-badge--warning {
  color: var(--ui-warning);
}

[data-plugin-id='community.code-explorer-ide'] .ce-editor-tab-close {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 18px;
  height: 18px;
  margin-right: 4px;
  border: none;
  border-radius: 4px;
  background: transparent;
  color: var(--ce-muted-fg);
  cursor: pointer;
}

[data-plugin-id='community.code-explorer-ide'] .ce-editor-tab-close:hover {
  background: var(--ce-muted);
  color: var(--ce-fg);
}

[data-plugin-id='community.code-explorer-ide'] .ce-close-confirm-bar {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  flex-wrap: wrap;
  padding: 6px 10px;
  margin-bottom: 8px;
  border: 1px solid color-mix(in srgb, var(--ce-warning) 45%, var(--ce-border));
  border-radius: var(--ce-radius);
  background: color-mix(in srgb, var(--ce-warning) 10%, var(--ce-card));
}

[data-plugin-id='community.code-explorer-ide'] .ce-empty-editor {
  display: flex;
  align-items: center;
  justify-content: center;
  flex: 1;
  min-height: 220px;
  font-size: 13px;
  color: var(--ce-muted-fg);
}

[data-plugin-id='community.code-explorer-ide'] .ce-problems-origin {
  font-family: var(--ce-font-mono);
  font-size: 11px;
  font-variant-numeric: tabular-nums;
  color: var(--ce-muted-fg);
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
  max-width: 280px;
}

[data-plugin-id='community.code-explorer-ide'] .ce-ref-item {
  display: grid;
  grid-template-columns: 16px minmax(0, 1fr) auto;
  align-items: center;
  gap: 8px;
  width: 100%;
  padding: 4px 8px;
  border: none;
  border-radius: 5px;
  background: transparent;
  color: var(--ce-fg);
  font-size: 12px;
  line-height: 1.4;
  text-align: left;
  cursor: pointer;
}

[data-plugin-id='community.code-explorer-ide'] .ce-ref-item:hover {
  background: var(--ce-hover);
}

[data-plugin-id='community.code-explorer-ide'] .ce-ref-icon {
  color: var(--ce-primary);
  flex-shrink: 0;
}

[data-plugin-id='community.code-explorer-ide'] .ce-tree-diag-badges {
  display: inline-flex;
  align-items: center;
  gap: 3px;
  flex-shrink: 0;
}

[data-plugin-id='community.code-explorer-ide'] .ce-tree-diag-badge {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  min-width: 16px;
  height: 15px;
  padding: 0 4px;
  border-radius: 999px;
  font-size: 10px;
  font-weight: 600;
  font-variant-numeric: tabular-nums;
  line-height: 1;
}

@media (prefers-reduced-motion: reduce) {
  [data-plugin-id='community.code-explorer-ide'] .ce-editor-tab-wrap {
    transition: none;
  }
}

[data-plugin-id='community.code-explorer-ide'] .ce-path {
  font-family: var(--ce-font-mono);
  font-size: 12px;
  font-weight: 550;
  color: var(--ce-fg);
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

[data-plugin-id='community.code-explorer-ide'] .ce-error-box {
  padding: 12px;
  border: 1px solid color-mix(in srgb, var(--ce-destructive) 40%, var(--ce-border));
  border-radius: var(--ce-radius);
  background: color-mix(in srgb, var(--ce-destructive) 10%, var(--ce-card));
  color: var(--ce-destructive);
  font-size: 12px;
}

[data-plugin-id='community.code-explorer-ide'] .ce-meta-row {
  display: flex;
  align-items: center;
  justify-content: space-between;
  flex-wrap: wrap;
  gap: 8px 12px;
  padding: 4px 2px 0;
  margin-top: 2px;
  border-top: 1px solid var(--ce-border);
  font-size: 11px;
  font-variant-numeric: tabular-nums;
  color: var(--ce-muted-fg);
}
`;var polish_a11y_default=`/**
 * @file examples/plugins/code-explorer-ide/src/client/styles/polish-a11y.css
 * @implementation Code Explorer IDE \u5DE5\u5177\u680F\u5C42\u7EA7\u3001\u6807\u7B7E\u6D88\u6B67\u3001\u5F15\u7528\u5217\u8868\u4E0E\u65E0\u969C\u788D\u6837\u5F0F\u3002
 * @updated 2026-12-26
 */

/* \u2500\u2500 UI Final Review Polish: Toolbar Hierarchy, Tab Disambiguation, Reference Previews & A11y \u2500\u2500 */
[data-plugin-id='community.code-explorer-ide'] .ce-btn-save-clean {
  color: var(--ce-muted-fg);
  border-color: var(--ce-border);
  background: transparent;
}

[data-plugin-id='community.code-explorer-ide'] .ce-icon-btn[data-copied='true'] {
  color: var(--ce-success);
}

[data-plugin-id='community.code-explorer-ide'] .ce-toolbar--editor {
  flex-wrap: nowrap;
  gap: 10px;
  padding: 2px 0;
}

[data-plugin-id='community.code-explorer-ide'] .ce-toolbar-path-group {
  display: flex;
  align-items: center;
  gap: 7px;
  min-width: 0;
  flex: 1 1 auto;
}

[data-plugin-id='community.code-explorer-ide'] .ce-path-dir {
  color: var(--ce-muted-fg);
  font-weight: 400;
}

[data-plugin-id='community.code-explorer-ide'] .ce-path-file {
  color: var(--ce-fg);
  font-weight: 600;
}

[data-plugin-id='community.code-explorer-ide'] .ce-toolbar-meta {
  font-family: var(--ce-font-mono);
  font-size: 11px;
  font-variant-numeric: tabular-nums;
  color: var(--ce-muted-fg);
  white-space: nowrap;
  flex-shrink: 0;
}

[data-plugin-id='community.code-explorer-ide'] .ce-toolbar-actions {
  display: inline-flex;
  align-items: center;
  gap: 3px;
  flex-shrink: 0;
}

[data-plugin-id='community.code-explorer-ide'] .ce-toolbar-divider {
  width: 1px;
  height: 14px;
  margin: 0 3px;
  background: var(--ce-border);
  flex-shrink: 0;
}

[data-plugin-id='community.code-explorer-ide'] .ce-editor-tab-dir {
  font-size: 10.5px;
  color: var(--ce-muted-fg);
  opacity: 0.85;
  max-width: 88px;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

[data-plugin-id='community.code-explorer-ide'] .ce-editor-tab-close {
  opacity: 0;
  transition:
    opacity 100ms ease,
    background-color 100ms ease,
    color 100ms ease;
}

[data-plugin-id='community.code-explorer-ide']
  .ce-editor-tab-wrap[data-active='true']
  .ce-editor-tab-close,
[data-plugin-id='community.code-explorer-ide']
  .ce-editor-tab-wrap[data-dirty='true']
  .ce-editor-tab-close,
[data-plugin-id='community.code-explorer-ide'] .ce-editor-tab-wrap:hover .ce-editor-tab-close,
[data-plugin-id='community.code-explorer-ide']
  .ce-editor-tab-wrap:focus-within
  .ce-editor-tab-close {
  opacity: 1;
}

[data-plugin-id='community.code-explorer-ide'] .ce-tabs-overflow {
  position: relative;
  display: inline-flex;
  align-items: center;
  padding: 0 2px;
  flex-shrink: 0;
}

[data-plugin-id='community.code-explorer-ide'] .ce-popover-menu {
  position: absolute;
  top: calc(100% + 4px);
  right: 0;
  z-index: 30;
  min-width: 176px;
  padding: 4px;
  border: 1px solid var(--ce-border);
  border-radius: var(--ce-radius);
  background: var(--ce-card);
  box-shadow: 0 6px 18px var(--ui-shadow, rgb(0 0 0 / 0.12));
  display: flex;
  flex-direction: column;
  gap: 2px;
}

[data-plugin-id='community.code-explorer-ide'] .ce-popover-header {
  padding: 3px 8px 4px;
  font-size: 10.5px;
  font-weight: 600;
  font-variant-numeric: tabular-nums;
  color: var(--ce-muted-fg);
  border-bottom: 1px solid var(--ce-border);
  margin-bottom: 2px;
}

[data-plugin-id='community.code-explorer-ide'] .ce-popover-item {
  display: flex;
  align-items: center;
  width: 100%;
  padding: 5px 8px;
  border: none;
  border-radius: 4px;
  background: transparent;
  color: var(--ce-fg);
  font-size: 11.5px;
  text-align: left;
  cursor: pointer;
  white-space: nowrap;
}

[data-plugin-id='community.code-explorer-ide'] .ce-popover-item:hover:not(:disabled) {
  background: var(--ce-hover);
}

[data-plugin-id='community.code-explorer-ide'] .ce-popover-item:disabled {
  opacity: 0.45;
  cursor: default;
}

[data-plugin-id='community.code-explorer-ide'] .ce-problems-path-name {
  color: var(--ce-fg);
  font-weight: 600;
  margin-right: 6px;
}

[data-plugin-id='community.code-explorer-ide'] .ce-problems-path-dir {
  color: var(--ce-muted-fg);
  font-weight: 400;
}

[data-plugin-id='community.code-explorer-ide'] .ce-ref-snippet {
  font-family: var(--ce-font-mono);
  font-size: 11.5px;
  color: var(--ce-fg);
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

[data-plugin-id='community.code-explorer-ide'] .ce-ref-fallback {
  font-size: 11.5px;
  color: var(--ce-muted-fg);
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

[data-plugin-id='community.code-explorer-ide'] .ce-meta-group {
  display: inline-flex;
  align-items: center;
  gap: 10px;
  flex-wrap: wrap;
}

[data-plugin-id='community.code-explorer-ide'] .ce-meta-trigger {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  height: 20px;
  padding: 0 6px;
  border: 1px solid transparent;
  border-radius: 4px;
  background: transparent;
  color: var(--ce-muted-fg);
  font-family: var(--ce-font-mono);
  font-size: 11px;
  font-variant-numeric: tabular-nums;
  cursor: pointer;
  white-space: nowrap;
  transition:
    background-color 100ms ease,
    color 100ms ease,
    border-color 100ms ease;
}

[data-plugin-id='community.code-explorer-ide'] .ce-meta-trigger:hover {
  background: var(--ce-hover);
  color: var(--ce-fg);
}

[data-plugin-id='community.code-explorer-ide'] .ce-meta-trigger[data-active='true'] {
  background: var(--ce-active);
  border-color: color-mix(in srgb, var(--ce-primary) 28%, transparent);
  color: var(--ce-fg);
}

[data-plugin-id='community.code-explorer-ide'] .ce-meta-sync {
  color: var(--ce-muted-fg);
}

[data-plugin-id='community.code-explorer-ide'] .ce-meta-sync--dirty {
  color: var(--ce-warning);
  font-weight: 550;
}

[data-plugin-id='community.code-explorer-ide'] .ce-row-item {
  display: flex;
  align-items: center;
  gap: 2px;
  width: 100%;
  min-width: 0;
  border-radius: 5px;
  transition: background-color 100ms ease;
}

[data-plugin-id='community.code-explorer-ide'] .ce-row-item:hover {
  background: var(--ce-hover);
}

[data-plugin-id='community.code-explorer-ide'] .ce-row-item[data-active='true'] {
  background: var(--ce-active);
}

[data-plugin-id='community.code-explorer-ide'] .ce-row-main {
  display: flex;
  align-items: center;
  gap: 5px;
  flex: 1;
  min-width: 0;
  padding: 3px 6px;
  border: none;
  border-radius: 5px;
  background: transparent;
  color: inherit;
  font-size: 12px;
  line-height: 1.35;
  text-align: left;
  cursor: pointer;
}

[data-plugin-id='community.code-explorer-ide'] .ce-row-item[data-active='true'] .ce-row-main {
  font-weight: 550;
}

[data-plugin-id='community.code-explorer-ide'] .ce-row-item .ce-row-actions {
  padding-right: 3px;
}

[data-plugin-id='community.code-explorer-ide'] .ce-row-item:hover .ce-row-actions,
[data-plugin-id='community.code-explorer-ide'] .ce-row-item:focus-within .ce-row-actions {
  opacity: 1;
}

[data-plugin-id='community.code-explorer-ide'] .ce-empty {
  display: flex;
  flex-direction: column;
  align-items: flex-start;
  gap: 6px;
}

[data-plugin-id='community.code-explorer-ide'] .ce-empty-reset {
  border-color: var(--ce-border);
  background: var(--ce-card);
  color: var(--ce-fg);
  height: 22px;
  font-size: 11px;
}

[data-plugin-id='community.code-explorer-ide'] .ce-ref-item:focus-visible,
[data-plugin-id='community.code-explorer-ide'] .ce-editor-tab:focus-visible,
[data-plugin-id='community.code-explorer-ide'] .ce-editor-tab-close:focus-visible,
[data-plugin-id='community.code-explorer-ide'] .ce-row-main:focus-visible,
[data-plugin-id='community.code-explorer-ide'] .ce-meta-trigger:focus-visible,
[data-plugin-id='community.code-explorer-ide'] .ce-popover-item:focus-visible {
  outline: 2px solid var(--ce-primary);
  outline-offset: 1px;
}

@media (max-width: 900px) {
  [data-plugin-id='community.code-explorer-ide'] .ce-toolbar--editor {
    flex-wrap: wrap;
  }
}

@media (prefers-reduced-motion: reduce) {
  [data-plugin-id='community.code-explorer-ide'] .ce-editor-tab-close,
  [data-plugin-id='community.code-explorer-ide'] .ce-meta-trigger,
  [data-plugin-id='community.code-explorer-ide'] .ce-row-item {
    transition: none;
  }
}

[data-plugin-id='community.code-explorer-ide'] .ce-editor-tabs::-webkit-scrollbar {
  display: none;
  width: 0;
  height: 0;
}
`;var tree_crud_default=`/**
 * @file examples/plugins/code-explorer-ide/src/client/styles/tree-crud.css
 * @implementation Code Explorer IDE \u6587\u4EF6\u6811\u589E\u5220\u6539\u67E5\u3001\u952E\u76D8\u5BFC\u822A\u4E0E\u8FDE\u63A5\u5F0F\u6807\u9898\u680F\u6837\u5F0F\u3002
 * @updated 2026-12-26
 */

/* \u2500\u2500 Batch P0-1: File Tree CRUD, Keyboard Nav, Context Menu, Dialog & Connected Editor Header \u2500\u2500 */
[data-plugin-id='community.code-explorer-ide'] .ce-tab-count {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  min-width: 15px;
  height: 15px;
  padding: 0 4px;
  border-radius: 999px;
  background: var(--ce-hover);
  color: var(--ce-muted-fg);
  font-family: var(--ce-font-mono);
  font-size: 10px;
  font-weight: 600;
  font-variant-numeric: tabular-nums;
}

[data-plugin-id='community.code-explorer-ide'] .ce-filter-icon {
  position: absolute;
  left: 8px;
  color: var(--ce-muted-fg);
  pointer-events: none;
}

[data-plugin-id='community.code-explorer-ide'] .ce-input--with-icon {
  padding-left: 24px;
}

[data-plugin-id='community.code-explorer-ide'] .ce-section-header {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 6px;
  padding: 3px 2px 0;
  min-height: 22px;
}

[data-plugin-id='community.code-explorer-ide'] .ce-section-title {
  font-size: 10.5px;
  font-weight: 650;
  letter-spacing: 0.06em;
  color: var(--ce-muted-fg);
  user-select: none;
}

[data-plugin-id='community.code-explorer-ide'] .ce-section-actions {
  display: inline-flex;
  align-items: center;
  gap: 1px;
}

[data-plugin-id='community.code-explorer-ide'] .ce-section-actions .ce-icon-btn:disabled {
  opacity: 0.35;
  cursor: default;
}

[data-plugin-id='community.code-explorer-ide'] .ce-tree {
  flex: 1 1 auto;
  min-height: 0;
  overflow-y: auto;
  gap: 0;
  padding-bottom: 12px;
}

[data-plugin-id='community.code-explorer-ide'] .ce-tree-branch {
  display: flex;
  flex-direction: column;
  flex-shrink: 0;
}

[data-plugin-id='community.code-explorer-ide'] .ce-tree-row {
  position: relative;
  display: flex;
  align-items: center;
  gap: 2px;
  width: 100%;
  min-width: 0;
  min-height: 26px;
  border-radius: 5px;
  transition: background-color 100ms ease;
}

[data-plugin-id='community.code-explorer-ide'] .ce-tree-row:hover {
  background: var(--ce-hover);
}

[data-plugin-id='community.code-explorer-ide'] .ce-tree-row[data-active='true'] {
  background: var(--ce-active);
}

[data-plugin-id='community.code-explorer-ide'] .ce-tree-row[data-active='true']::before {
  content: '';
  position: absolute;
  left: 0;
  top: 4px;
  bottom: 4px;
  width: 2.5px;
  border-radius: 0 2px 2px 0;
  background: var(--ce-primary);
}

[data-plugin-id='community.code-explorer-ide'] .ce-tree-row-main {
  display: flex;
  align-items: center;
  gap: 6px;
  flex: 1;
  min-width: 0;
  min-height: 26px;
  padding: 3px 6px;
  border: none;
  border-radius: 5px;
  background: transparent;
  color: inherit;
  font-size: 12.5px;
  line-height: 1.35;
  text-align: left;
  cursor: pointer;
}

[data-plugin-id='community.code-explorer-ide'] .ce-tree-row[data-active='true'] .ce-tree-row-main {
  font-weight: 550;
}

[data-plugin-id='community.code-explorer-ide'] .ce-tree-row-main:focus-visible {
  outline: 2px solid var(--ce-primary);
  outline-offset: -2px;
}

[data-plugin-id='community.code-explorer-ide'] .ce-tree-row .ce-row-actions {
  padding-right: 4px;
}

[data-plugin-id='community.code-explorer-ide'] .ce-tree-row:hover .ce-row-actions,
[data-plugin-id='community.code-explorer-ide'] .ce-tree-row:focus-within .ce-row-actions {
  opacity: 1;
}

[data-plugin-id='community.code-explorer-ide'] .ce-indent-guide {
  position: absolute;
  top: 0;
  bottom: 0;
  width: 1px;
  background: color-mix(in srgb, var(--ce-border) 75%, transparent);
  pointer-events: none;
}

[data-plugin-id='community.code-explorer-ide'] .ce-tree-meta {
  display: inline-flex;
  align-items: center;
  gap: 5px;
  flex-shrink: 0;
}

[data-plugin-id='community.code-explorer-ide'] .ce-diag-num {
  font-family: var(--ce-font-mono);
  font-size: 10.5px;
  font-weight: 650;
  font-variant-numeric: tabular-nums;
  line-height: 1;
}

[data-plugin-id='community.code-explorer-ide'] .ce-diag-num--error {
  color: var(--ce-destructive);
}

[data-plugin-id='community.code-explorer-ide'] .ce-diag-num--warning {
  color: var(--ce-warning);
}

[data-plugin-id='community.code-explorer-ide'] .ce-git-letter {
  font-family: var(--ce-font-mono);
  font-size: 10.5px;
  font-weight: 650;
  font-variant-numeric: tabular-nums;
  width: 12px;
  text-align: center;
  flex-shrink: 0;
}

[data-plugin-id='community.code-explorer-ide'] .ce-git-letter--warning {
  color: var(--ce-warning);
}

[data-plugin-id='community.code-explorer-ide'] .ce-git-letter--success {
  color: var(--ce-success);
}

[data-plugin-id='community.code-explorer-ide'] .ce-git-letter--destructive {
  color: var(--ce-destructive);
}

[data-plugin-id='community.code-explorer-ide'] .ce-git-letter--info {
  color: var(--ce-info);
}

[data-plugin-id='community.code-explorer-ide'] .ce-pinned-dir {
  font-size: 11px;
  color: var(--ce-muted-fg);
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  max-width: 110px;
}

[data-plugin-id='community.code-explorer-ide'] .ce-inline-edit-wrap {
  position: relative;
  display: flex;
  align-items: flex-start;
  gap: 6px;
  padding-top: 3px;
  padding-bottom: 3px;
  padding-right: 4px;
}

[data-plugin-id='community.code-explorer-ide'] .ce-inline-edit-wrap > svg {
  margin-top: 5px;
}

[data-plugin-id='community.code-explorer-ide'] .ce-inline-input-col {
  flex: 1;
  min-width: 0;
  display: flex;
  flex-direction: column;
  gap: 3px;
}

[data-plugin-id='community.code-explorer-ide'] .ce-inline-input {
  width: 100%;
  min-width: 0;
  height: 24px;
  padding: 0 6px;
  border-radius: 4px;
  border: 1px solid var(--ce-primary);
  background: var(--ce-card);
  color: var(--ce-fg);
  font-size: 12px;
  font-family: var(--ce-font-mono);
  outline: none;
  box-shadow: 0 0 0 2px color-mix(in srgb, var(--ce-primary) 18%, transparent);
}

[data-plugin-id='community.code-explorer-ide'] .ce-inline-input[aria-invalid='true'] {
  border-color: var(--ce-destructive);
  box-shadow: 0 0 0 2px color-mix(in srgb, var(--ce-destructive) 18%, transparent);
}

[data-plugin-id='community.code-explorer-ide'] .ce-inline-error {
  font-size: 10.5px;
  line-height: 1.3;
  color: var(--ce-destructive);
}
`;var portal_menus_default=`/**
 * @file examples/plugins/code-explorer-ide/src/client/styles/portal-menus.css
 * @implementation Code Explorer IDE Portal \u53F3\u952E\u4E0A\u4E0B\u6587\u83DC\u5355\u4E0E\u53D7\u63A7\u786E\u8BA4\u5F39\u7A97\u6837\u5F0F\u3002
 * @updated 2026-12-26
 */

/* \u2500\u2500 Portal Context Menu & Controlled Confirmation Dialog \u2500\u2500 */
[data-plugin-id='community.code-explorer-ide'].ce-portal-layer {
  position: fixed;
  inset: 0;
  z-index: 90;
  pointer-events: none;
}

[data-plugin-id='community.code-explorer-ide'] .ce-context-menu {
  position: fixed;
  pointer-events: auto;
  min-width: 224px;
  max-height: calc(100vh - 16px);
  overflow-y: auto;
  padding: 4px;
  border: 1px solid var(--ce-border);
  border-radius: 8px;
  background: var(--ce-card);
  color: var(--ce-fg);
  box-shadow: 0 10px 28px var(--ui-shadow, rgb(0 0 0 / 0.16));
  display: flex;
  flex-direction: column;
  gap: 1px;
}

[data-plugin-id='community.code-explorer-ide'] .ce-context-item {
  display: flex;
  align-items: center;
  gap: 8px;
  width: 100%;
  padding: 6px 8px;
  border: none;
  border-radius: 5px;
  background: transparent;
  color: var(--ce-fg);
  font-size: 12px;
  text-align: left;
  cursor: pointer;
  white-space: nowrap;
}

[data-plugin-id='community.code-explorer-ide'] .ce-context-item:hover {
  background: var(--ce-hover);
}

[data-plugin-id='community.code-explorer-ide'] .ce-context-item:focus-visible {
  outline: 2px solid var(--ce-primary);
  outline-offset: -2px;
}

[data-plugin-id='community.code-explorer-ide'] .ce-context-item:disabled {
  opacity: 0.45;
  cursor: not-allowed;
}

[data-plugin-id='community.code-explorer-ide'] .ce-context-item:disabled:hover {
  background: transparent;
}

[data-plugin-id='community.code-explorer-ide'] .ce-tree-row--cut {
  opacity: 0.55;
}

[data-plugin-id='community.code-explorer-ide'] .ce-context-item--danger {
  color: var(--ce-destructive);
}

[data-plugin-id='community.code-explorer-ide'] .ce-context-item--danger:hover {
  background: color-mix(in srgb, var(--ce-destructive) 12%, transparent);
}

[data-plugin-id='community.code-explorer-ide'] .ce-context-kbd {
  margin-left: auto;
  font-family: var(--ce-font-mono);
  font-size: 10.5px;
  color: var(--ce-muted-fg);
}

[data-plugin-id='community.code-explorer-ide'] .ce-context-sep {
  height: 1px;
  margin: 3px 4px;
  background: var(--ce-border);
}

[data-plugin-id='community.code-explorer-ide'].ce-dialog-backdrop {
  pointer-events: auto;
  display: flex;
  align-items: center;
  justify-content: center;
  padding: 16px;
  background: rgb(0 0 0 / 0.42);
}

[data-plugin-id='community.code-explorer-ide'] .ce-dialog {
  width: min(420px, 100%);
  border-radius: 10px;
  border: 1px solid var(--ce-border);
  background: var(--ce-card);
  color: var(--ce-fg);
  box-shadow: 0 18px 42px var(--ui-shadow, rgb(0 0 0 / 0.24));
  padding: 16px;
  display: flex;
  flex-direction: column;
  gap: 12px;
}

[data-plugin-id='community.code-explorer-ide'] .ce-dialog-header {
  display: flex;
  align-items: center;
  gap: 8px;
}

[data-plugin-id='community.code-explorer-ide'] .ce-dialog-warn-icon {
  color: var(--ce-warning);
  flex-shrink: 0;
}

[data-plugin-id='community.code-explorer-ide'] .ce-dialog-title {
  margin: 0;
  font-size: 14px;
  font-weight: 600;
  line-height: 1.3;
  color: var(--ce-fg);
}

[data-plugin-id='community.code-explorer-ide'] .ce-dialog-body {
  display: flex;
  flex-direction: column;
  gap: 8px;
  font-size: 12.5px;
  line-height: 1.5;
  color: var(--ce-muted-fg);
}

[data-plugin-id='community.code-explorer-ide'] .ce-dialog-text {
  margin: 0;
}

[data-plugin-id='community.code-explorer-ide'] .ce-dialog-path {
  font-family: var(--ce-font-mono);
  font-size: 11.5px;
  color: var(--ce-fg);
  background: var(--ce-muted);
  padding: 1px 5px;
  border-radius: 4px;
  word-break: break-all;
}

[data-plugin-id='community.code-explorer-ide'] .ce-dialog-dirty-box {
  padding: 8px 10px;
  border-radius: 6px;
  border: 1px solid color-mix(in srgb, var(--ce-warning) 42%, var(--ce-border));
  background: color-mix(in srgb, var(--ce-warning) 10%, var(--ce-card));
  color: var(--ce-fg);
  font-size: 11.5px;
}

[data-plugin-id='community.code-explorer-ide'] .ce-dialog-dirty-list {
  margin: 5px 0 0;
  padding-left: 16px;
  font-family: var(--ce-font-mono);
  font-size: 11px;
  color: var(--ce-muted-fg);
}

[data-plugin-id='community.code-explorer-ide'] .ce-dialog-footer {
  display: flex;
  align-items: center;
  justify-content: flex-end;
  gap: 8px;
  padding-top: 4px;
}

[data-plugin-id='community.code-explorer-ide'] .ce-dialog-footer .ce-btn {
  height: 28px;
  padding: 0 11px;
  font-size: 12px;
}
`;var tab_bar_breadcrumbs_default=`/**
 * @file examples/plugins/code-explorer-ide/src/client/styles/tab-bar-breadcrumbs.css
 * @implementation Code Explorer IDE \u8FDE\u63A5\u5F0F\u7F16\u8F91\u5668\u6807\u7B7E\u680F\u4E0E\u7CBE\u7B80\u9762\u5305\u5C51\u6837\u5F0F\u3002
 * @updated 2026-12-26
 */

/* \u2500\u2500 Connected Editor Tab Bar & Slim Breadcrumb Strip (v3) \u2500\u2500 */
[data-plugin-id='community.code-explorer-ide'].ce-surface--editor {
  gap: 0;
}

[data-plugin-id='community.code-explorer-ide'] .ce-editor-tabs-bar {
  background: var(--ce-muted);
  border-bottom: 1px solid var(--ce-border);
  padding-right: 4px;
}

[data-plugin-id='community.code-explorer-ide'] .ce-editor-tabs {
  padding: 3px 4px 0;
  overflow-y: hidden;
}

[data-plugin-id='community.code-explorer-ide'] .ce-editor-tab-wrap[data-active='true'] {
  background: var(--ce-bg);
  border-color: var(--ce-border);
  margin-bottom: -1px;
  padding-bottom: 1px;
  box-shadow: inset 0 2px 0 var(--ce-primary);
}

[data-plugin-id='community.code-explorer-ide'] .ce-toolbar--editor {
  min-height: 29px;
  padding: 2px 8px;
  background: var(--ce-bg);
  border-bottom: 1px solid var(--ce-border);
  gap: 8px;
}

[data-plugin-id='community.code-explorer-ide'] .ce-breadcrumbs {
  display: inline-flex;
  align-items: center;
  gap: 3px;
  min-width: 0;
  overflow: hidden;
  font-size: 11.5px;
  line-height: 1.3;
  white-space: nowrap;
}

[data-plugin-id='community.code-explorer-ide'] .ce-breadcrumb-seg {
  color: var(--ce-muted-fg);
  overflow: hidden;
  text-overflow: ellipsis;
}

[data-plugin-id='community.code-explorer-ide'] .ce-breadcrumb-sep {
  color: var(--ce-muted-fg);
  opacity: 0.65;
  flex-shrink: 0;
}

[data-plugin-id='community.code-explorer-ide'] .ce-breadcrumb-current {
  color: var(--ce-fg);
  font-weight: 600;
  flex-shrink: 0;
}

[data-plugin-id='community.code-explorer-ide'] .ce-btn-save-dirty {
  background: color-mix(in srgb, var(--ce-warning) 16%, transparent);
  border-color: color-mix(in srgb, var(--ce-warning) 42%, transparent);
  color: var(--ce-warning);
  font-weight: 600;
}

[data-plugin-id='community.code-explorer-ide'] .ce-btn-save-dirty:hover:not(:disabled) {
  background: color-mix(in srgb, var(--ce-warning) 24%, transparent);
}

[data-plugin-id='community.code-explorer-ide'].ce-surface--editor .ce-editor-shell {
  border-top: none;
  border-radius: 0 0 var(--ce-radius) var(--ce-radius);
}

@media (prefers-reduced-motion: reduce) {
  [data-plugin-id='community.code-explorer-ide'] .ce-tree-row,
  [data-plugin-id='community.code-explorer-ide'] .ce-context-item,
  [data-plugin-id='community.code-explorer-ide'] .ce-inline-input {
    transition: none;
  }
}
`;var search_replace_default=`/**
 * @file examples/plugins/code-explorer-ide/src/client/styles/search-replace.css
 * @implementation Code Explorer IDE \u5DE5\u4F5C\u533A\u5168\u5C40\u641C\u7D22\u4E0E\u5B89\u5168\u66FF\u6362\u9762\u677F\u6837\u5F0F\u3002
 * @updated 2026-12-26
 */

/* \u2500\u2500 Batch P0-2: Workspace Search & Safe Replace \u2500\u2500 */
[data-plugin-id='community.code-explorer-ide'] .ce-search-form {
  display: flex;
  flex-direction: column;
  align-items: stretch;
  gap: 6px;
  flex-shrink: 0;
}

[data-plugin-id='community.code-explorer-ide'] .ce-search-row {
  display: flex;
  align-items: flex-start;
  gap: 4px;
  min-width: 0;
}

[data-plugin-id='community.code-explorer-ide'].ce-surface--sidebar-search {
  container-type: inline-size;
  container-name: ce-search-sidebar;
}

[data-plugin-id='community.code-explorer-ide'] .ce-search-input-wrap {
  position: relative;
  display: flex;
  align-items: center;
  flex: 1 1 0;
  min-width: 0;
  width: 100%;
}

[data-plugin-id='community.code-explorer-ide'] .ce-input--multiline {
  min-height: 28px;
  height: 28px;
  max-height: 96px;
  field-sizing: content;
  padding: 5px 8px;
  line-height: 1.4;
  resize: none;
  overflow-y: auto;
  font-family: var(--ce-font-mono);
  font-size: 12px;
  box-sizing: border-box;
}

[data-plugin-id='community.code-explorer-ide'] .ce-input--multiline.ce-input--clearable {
  padding-right: 24px;
}

[data-plugin-id='community.code-explorer-ide'] .ce-search-input-clear {
  position: absolute;
  right: 4px;
  top: 5px;
  width: 18px;
  height: 18px;
  border: 0;
  border-radius: 4px;
  background: transparent;
  color: var(--ce-muted-fg);
  display: inline-flex;
  align-items: center;
  justify-content: center;
  cursor: pointer;
  padding: 0;
}

[data-plugin-id='community.code-explorer-ide'] .ce-search-input-clear:hover {
  background: var(--ce-hover);
  color: var(--ce-fg);
}

[data-plugin-id='community.code-explorer-ide'] .ce-search-multiline-badge {
  display: inline-flex;
  align-items: center;
  margin-left: 5px;
  padding: 0 4px;
  border-radius: 3px;
  font-size: 10px;
  font-family: var(--ce-font-mono);
  line-height: 1.4;
  color: var(--ce-muted-fg);
  background: var(--ce-muted);
  border: 1px solid var(--ce-border);
  vertical-align: middle;
}

[data-plugin-id='community.code-explorer-ide'] .ce-search-row--replace {
  padding-left: 24px;
}

[data-plugin-id='community.code-explorer-ide'] .ce-search-toggle-replace {
  width: 20px;
  height: 28px;
  flex-shrink: 0;
}

[data-plugin-id='community.code-explorer-ide'] .ce-search-delete-node-btn {
  height: 28px;
  width: 28px;
  padding: 0;
  flex-shrink: 0;
}

[data-plugin-id='community.code-explorer-ide'] .ce-search-delete-node-btn[data-active='true'] {
  border-color: color-mix(in srgb, var(--ce-destructive) 45%, transparent);
  background: color-mix(in srgb, var(--ce-destructive) 12%, transparent);
  color: var(--ce-destructive);
}

[data-plugin-id='community.code-explorer-ide'] .ce-input--replace {
  flex: 1 1 0;
  width: 0;
  min-width: 0;
}

[data-plugin-id='community.code-explorer-ide'] .ce-input--filter {
  flex: 1 1 auto;
  width: 100%;
  min-width: 0;
  box-sizing: border-box;
}

[data-plugin-id='community.code-explorer-ide'] .ce-search-replace-all-btn {
  height: 28px;
  padding: 0 9px;
  flex-shrink: 0;
  white-space: nowrap;
}

[data-plugin-id='community.code-explorer-ide'] .ce-search-toolbar-right {
  display: inline-flex;
  align-items: center;
  gap: 2px;
  flex-shrink: 0;
}

[data-plugin-id='community.code-explorer-ide'] .ce-search-toolbar-icon-btn {
  width: 24px;
  height: 24px;
  border: 1px solid transparent;
  border-radius: var(--ce-radius);
}

[data-plugin-id='community.code-explorer-ide'] .ce-search-toolbar-icon-btn[data-active='true'] {
  background: var(--ce-active);
  border-color: color-mix(in srgb, var(--ce-primary) 32%, transparent);
  color: var(--ce-primary);
}

[data-plugin-id='community.code-explorer-ide'] .ce-search-controls {
  display: flex;
  align-items: center;
  justify-content: space-between;
  flex-wrap: wrap;
  gap: 4px;
  padding-left: 24px;
}

[data-plugin-id='community.code-explorer-ide'] .ce-search-flags {
  display: inline-flex;
  align-items: center;
  gap: 3px;
}

[data-plugin-id='community.code-explorer-ide'] .ce-search-flag-btn {
  min-width: 24px;
  padding: 0 5px;
  font-family: var(--ce-font-mono);
  font-size: 11px;
}

[data-plugin-id='community.code-explorer-ide'] .ce-search-word-glyph {
  text-decoration: underline;
  text-underline-offset: 2px;
}

[data-plugin-id='community.code-explorer-ide'] .ce-search-filters {
  display: flex;
  flex-direction: column;
  gap: 5px;
  padding: 6px 0 2px 24px;
}

[data-plugin-id='community.code-explorer-ide'] .ce-search-filter-field {
  display: flex;
  flex-direction: column;
  gap: 2px;
  min-width: 0;
}

[data-plugin-id='community.code-explorer-ide'] .ce-search-filter-label {
  font-size: 10px;
  font-weight: 500;
  color: var(--ce-muted-fg);
}

[data-plugin-id='community.code-explorer-ide'] .ce-replace-confirm {
  display: flex;
  flex-direction: column;
  flex-shrink: 0;
  gap: 6px;
  padding: 8px 10px;
  border: 1px solid color-mix(in srgb, var(--ce-warning) 45%, var(--ce-border));
  border-radius: var(--ce-radius);
  background: color-mix(in srgb, var(--ce-warning) 9%, var(--ce-card));
  font-size: 11.5px;
  color: var(--ce-fg);
}

[data-plugin-id='community.code-explorer-ide'] .ce-replace-confirm-hdr {
  display: flex;
  align-items: center;
  gap: 6px;
  font-weight: 600;
}

[data-plugin-id='community.code-explorer-ide'] .ce-replace-confirm-note {
  margin: 0;
  font-size: 11px;
  line-height: 1.45;
  color: var(--ce-muted-fg);
}

[data-plugin-id='community.code-explorer-ide'] .ce-replace-confirm-dirty {
  display: flex;
  flex-direction: column;
  gap: 3px;
  font-size: 11px;
}

[data-plugin-id='community.code-explorer-ide'] .ce-replace-confirm-actions {
  display: flex;
  align-items: center;
  justify-content: flex-end;
  gap: 6px;
}

[data-plugin-id='community.code-explorer-ide'] .ce-search-replace-status {
  flex-shrink: 0;
  padding: 5px 8px;
  border: 1px solid var(--ce-border);
  border-radius: var(--ce-radius);
  background: var(--ce-muted);
  color: var(--ce-fg);
  font-size: 11px;
}

[data-plugin-id='community.code-explorer-ide'] .ce-search-group-right {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  flex-shrink: 0;
}

[data-plugin-id='community.code-explorer-ide'] .ce-pill--dirty {
  background: color-mix(in srgb, var(--ce-warning) 16%, transparent);
  color: var(--ce-warning);
  font-size: 10px;
}

[data-plugin-id='community.code-explorer-ide'] .ce-search-match-row {
  display: flex;
  align-items: center;
  gap: 2px;
  min-width: 0;
  border-top: 1px solid color-mix(in srgb, var(--ce-border) 50%, transparent);
}

[data-plugin-id='community.code-explorer-ide'] .ce-search-match-row .ce-search-match {
  flex: 1 1 auto;
  min-width: 0;
}

[data-plugin-id='community.code-explorer-ide'] .ce-search-match-replace-btn {
  margin-right: 4px;
  flex-shrink: 0;
  opacity: 0.72;
}

[data-plugin-id='community.code-explorer-ide']
  .ce-search-match-row:hover
  .ce-search-match-replace-btn,
[data-plugin-id='community.code-explorer-ide'] .ce-search-match-replace-btn:focus-visible {
  opacity: 1;
}

[data-plugin-id='community.code-explorer-ide'] .ce-search-hit {
  background: color-mix(in srgb, var(--ce-primary) 22%, transparent);
  color: inherit;
  border-radius: 2px;
  padding: 0 1px;
}

[data-plugin-id='community.code-explorer-ide'] .ce-search-hit--del {
  background: color-mix(in srgb, var(--ce-destructive) 18%, transparent);
  text-decoration: line-through;
}

[data-plugin-id='community.code-explorer-ide'] .ce-search-hit--ins {
  background: color-mix(in srgb, var(--ce-success) 20%, transparent);
  color: var(--ce-success);
  text-decoration: none;
  margin-left: 2px;
}
`;var ast_search_default=`/**
 * @file examples/plugins/code-explorer-ide/src/client/styles/ast-search.css
 * @implementation Code Explorer IDE \u53CC\u5F15\u64CE AST \u7ED3\u6784\u5316\u641C\u7D22\u4E13\u5C5E\u6837\u5F0F\uFF08Portal \u8BED\u8A00/\u6A21\u677F\u6D6E\u5C42\u3001\u7A7A\u6001\u6A21\u677F\u5361\u7247\u4E0E\u7A84\u4FA7\u680F Container Query \u9000\u5316\uFF09\u3002
 * @updated 2026-12-27T21:08:00-08:00
 */

/* \u2500\u2500 Dual-Engine (Text / AST) Structural Search Controls \u2500\u2500 */
[data-plugin-id='community.code-explorer-ide'] .ce-search-engine-bar {
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding: 2px 0 6px;
  border-bottom: 1px solid color-mix(in srgb, var(--ce-border) 70%, transparent);
  flex-shrink: 0;
}

[data-plugin-id='community.code-explorer-ide'] .ce-search-engine-switch {
  display: inline-flex;
  align-items: center;
  gap: 2px;
  padding: 2px;
  border-radius: var(--ce-radius);
  border: 1px solid var(--ce-border);
  background: var(--ce-muted);
}

[data-plugin-id='community.code-explorer-ide'] .ce-search-engine-tab {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  height: 22px;
  padding: 0 8px;
  border: 0;
  border-radius: calc(var(--ce-radius) - 2px);
  background: transparent;
  color: var(--ce-muted-fg);
  font-size: 11px;
  font-weight: 500;
  cursor: pointer;
  white-space: nowrap;
}

[data-plugin-id='community.code-explorer-ide'] .ce-search-engine-tab[data-active='true'] {
  background: var(--ce-card);
  color: var(--ce-fg);
  font-weight: 600;
  box-shadow: 0 1px 2px color-mix(in srgb, var(--ce-fg) 10%, transparent);
}

[data-plugin-id='community.code-explorer-ide'] .ce-search-engine-tab--ast[data-active='true'] {
  color: var(--ce-primary);
}

[data-plugin-id='community.code-explorer-ide'] .ce-engine-ast-short {
  display: none;
}

[data-plugin-id='community.code-explorer-ide'] .ce-ast-lang-picker {
  position: relative;
  min-width: 0;
}

[data-plugin-id='community.code-explorer-ide'] .ce-ast-lang-trigger {
  height: 24px;
  max-width: 100%;
  padding: 0 7px;
  font-size: 11px;
  gap: 5px;
  min-width: 0;
}

[data-plugin-id='community.code-explorer-ide'] .ce-ast-lang-label {
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

[data-plugin-id='community.code-explorer-ide'] .ce-ast-lang-short {
  display: none;
  font-family: var(--ce-font-mono);
  font-size: 10.5px;
}

[data-plugin-id='community.code-explorer-ide'] .ce-ast-lang-auto {
  font-size: 10px;
  padding: 0 4px;
  border-radius: 4px;
  background: var(--ce-muted);
  color: var(--ce-muted-fg);
  flex-shrink: 0;
}

[data-plugin-id='community.code-explorer-ide'] .ce-ast-lang-auto-dot {
  display: none;
  width: 5px;
  height: 5px;
  border-radius: 999px;
  background: var(--ce-primary);
  flex-shrink: 0;
}

[data-plugin-id='community.code-explorer-ide'] .ce-ast-portal-menu {
  position: fixed;
  z-index: 60;
  min-width: 236px;
  width: max-content;
  max-width: min(290px, calc(100vw - 24px));
  overflow-y: auto;
  padding: 4px;
  border-radius: calc(var(--ce-radius) + 2px);
  border: 1px solid var(--ce-border);
  background: var(--ce-surface-elevated);
  box-shadow: 0 10px 28px color-mix(in srgb, var(--ce-fg) 18%, transparent);
  display: flex;
  flex-direction: column;
  gap: 2px;
}

[data-plugin-id='community.code-explorer-ide'] .ce-ast-portal-group-title {
  padding: 5px 8px 3px;
  font-size: 10px;
  font-weight: 600;
  letter-spacing: 0.03em;
  color: var(--ce-muted-fg);
}

[data-plugin-id='community.code-explorer-ide'] .ce-ast-portal-sep {
  height: 1px;
  background: var(--ce-border);
  margin: 4px;
}

[data-plugin-id='community.code-explorer-ide'] .ce-ast-lang-option {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  width: 100%;
  padding: 6px 8px;
  border: 0;
  border-radius: calc(var(--ce-radius) - 1px);
  background: transparent;
  color: var(--ce-fg);
  font-size: 11.5px;
  text-align: left;
  cursor: pointer;
  white-space: nowrap;
}

[data-plugin-id='community.code-explorer-ide'] .ce-ast-lang-option:hover,
[data-plugin-id='community.code-explorer-ide'] .ce-ast-lang-option[data-focused='true'] {
  background: var(--ce-hover);
}

[data-plugin-id='community.code-explorer-ide'] .ce-ast-lang-option[data-active='true'] {
  background: color-mix(in srgb, var(--ce-primary) 14%, transparent);
  color: var(--ce-primary);
  font-weight: 600;
}

[data-plugin-id='community.code-explorer-ide'] .ce-ast-lang-option-main {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
}

[data-plugin-id='community.code-explorer-ide'] .ce-ast-lang-check {
  width: 12px;
  height: 12px;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  flex-shrink: 0;
}

[data-plugin-id='community.code-explorer-ide'] .ce-ast-lang-option-label {
  overflow: hidden;
  text-overflow: ellipsis;
}

[data-plugin-id='community.code-explorer-ide'] .ce-ast-lang-ext {
  font-family: var(--ce-font-mono);
  font-size: 10.5px;
  color: var(--ce-muted-fg);
  flex-shrink: 0;
}

[data-plugin-id='community.code-explorer-ide'] .ce-ast-template-menu-item {
  flex-direction: column;
  align-items: flex-start;
  gap: 2px;
}

[data-plugin-id='community.code-explorer-ide'] .ce-ast-template-menu-pattern {
  font-family: var(--ce-font-mono);
  font-size: 11px;
  color: var(--ce-primary);
}

[data-plugin-id='community.code-explorer-ide'] .ce-ast-empty-presets {
  flex: 1 1 auto;
  min-height: 0;
  overflow-y: auto;
  padding: 10px 2px;
  display: flex;
  flex-direction: column;
  gap: 10px;
}

[data-plugin-id='community.code-explorer-ide'] .ce-ast-empty-presets-head {
  display: flex;
  flex-direction: column;
  gap: 3px;
}

[data-plugin-id='community.code-explorer-ide'] .ce-ast-empty-presets-title {
  font-size: 11.5px;
  font-weight: 600;
  color: var(--ce-fg);
}

[data-plugin-id='community.code-explorer-ide'] .ce-ast-empty-presets-sub {
  font-size: 11px;
  line-height: 1.45;
  color: var(--ce-muted-fg);
}

[data-plugin-id='community.code-explorer-ide'] .ce-ast-empty-presets-list {
  display: flex;
  flex-direction: column;
  gap: 6px;
}

[data-plugin-id='community.code-explorer-ide'] .ce-ast-empty-preset-card {
  width: 100%;
  text-align: left;
  padding: 7px 9px;
  border-radius: var(--ce-radius);
  border: 1px solid var(--ce-border);
  background: var(--ce-card);
  display: flex;
  flex-direction: column;
  gap: 2px;
  cursor: pointer;
}

[data-plugin-id='community.code-explorer-ide'] .ce-ast-empty-preset-card:hover {
  border-color: var(--ce-primary);
  background: var(--ce-hover);
}

[data-plugin-id='community.code-explorer-ide'] .ce-ast-empty-preset-pattern {
  font-family: var(--ce-font-mono);
  font-size: 11px;
  font-weight: 500;
  color: var(--ce-primary);
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

[data-plugin-id='community.code-explorer-ide'] .ce-ast-empty-preset-replace {
  font-family: var(--ce-font-mono);
  font-size: 10.5px;
  color: var(--ce-muted-fg);
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

[data-plugin-id='community.code-explorer-ide'] .ce-ast-preset-chip {
  border: 1px solid var(--ce-border);
  background: var(--ce-muted);
  color: var(--ce-muted-fg);
  border-radius: 999px;
  padding: 1px 7px;
  font-family: var(--ce-font-mono);
  font-size: 10.5px;
  cursor: pointer;
}

[data-plugin-id='community.code-explorer-ide'] .ce-ast-preset-chip:hover {
  border-color: var(--ce-primary);
  color: var(--ce-primary);
  background: color-mix(in srgb, var(--ce-primary) 12%, transparent);
}

[data-plugin-id='community.code-explorer-ide'] .ce-ast-inline-hint {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 6px;
  padding: 5px 8px;
  border-radius: var(--ce-radius);
  border: 1px solid color-mix(in srgb, var(--ce-warning) 35%, transparent);
  background: color-mix(in srgb, var(--ce-warning) 12%, transparent);
  color: var(--ce-warning);
  font-size: 11px;
}

[data-plugin-id='community.code-explorer-ide'] .ce-ast-inline-hint-text {
  min-width: 0;
  flex: 1 1 auto;
  line-height: 1.4;
}

[data-plugin-id='community.code-explorer-ide'] .ce-search-summary--with-actions {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  font-variant-numeric: tabular-nums;
}

[data-plugin-id='community.code-explorer-ide'] .ce-ast-save-rule-btn {
  height: 22px;
  padding: 0 7px;
  font-size: 11px;
  flex-shrink: 0;
}

[data-plugin-id='community.code-explorer-ide'] .ce-search-diff-stack {
  display: flex;
  flex-direction: column;
  gap: 2px;
  min-width: 0;
  flex: 1 1 auto;
}

[data-plugin-id='community.code-explorer-ide'] .ce-search-diff-line {
  display: block;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

@container ce-search-sidebar (max-width: 379px) {
  [data-plugin-id='community.code-explorer-ide'] .ce-engine-ast-full {
    display: none;
  }
  [data-plugin-id='community.code-explorer-ide'] .ce-engine-ast-short {
    display: inline;
  }
  [data-plugin-id='community.code-explorer-ide'] .ce-ast-lang-auto {
    display: none;
  }
  [data-plugin-id='community.code-explorer-ide'] .ce-ast-lang-auto-dot {
    display: inline-block;
  }
}

@container ce-search-sidebar (max-width: 299px) {
  [data-plugin-id='community.code-explorer-ide'] .ce-ast-lang-label {
    display: none;
  }
  [data-plugin-id='community.code-explorer-ide'] .ce-ast-lang-short {
    display: inline;
  }
  [data-plugin-id='community.code-explorer-ide'] .ce-replace-all-label {
    display: none;
  }
  [data-plugin-id='community.code-explorer-ide'] .ce-search-replace-all-btn {
    padding: 0 7px;
  }
  [data-plugin-id='community.code-explorer-ide'] .ce-ast-save-rule-label {
    display: none;
  }
}

@media (prefers-reduced-motion: reduce) {
  [data-plugin-id='community.code-explorer-ide'] .ce-search-engine-tab,
  [data-plugin-id='community.code-explorer-ide'] .ce-ast-lang-option,
  [data-plugin-id='community.code-explorer-ide'] .ce-ast-empty-preset-card,
  [data-plugin-id='community.code-explorer-ide'] .ce-search-match-replace-btn {
    transition: none;
  }
}
`;var quick_open_default=`/**
 * @file examples/plugins/code-explorer-ide/src/client/styles/quick-open.css
 * @implementation Code Explorer IDE \u5FEB\u901F\u6253\u5F00\uFF08Quick Open\uFF09\u547D\u4EE4\u9762\u677F\u6837\u5F0F\u3002
 * @updated 2026-12-29T20:48:00-08:00
 */

/* \u2500\u2500 P0-3 Quick Open Palette (ide-header-actions trigger & Portal modal) \u2500\u2500 */
[data-plugin-id='community.code-explorer-ide'].ce-qo-anchor {
  display: inline-flex;
  align-items: center;
}

[data-plugin-id='community.code-explorer-ide'] .ce-qo-trigger {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  height: 26px;
  padding: 0 9px;
  border: 1px solid var(--ce-border);
  border-radius: 6px;
  background: var(--ce-card);
  color: var(--ce-muted-fg);
  font-size: 11.5px;
  line-height: 1;
  cursor: pointer;
  white-space: nowrap;
  transition:
    background-color 120ms ease,
    color 120ms ease,
    border-color 120ms ease;
}

[data-plugin-id='community.code-explorer-ide'] .ce-qo-trigger:hover {
  background: var(--ce-hover);
  color: var(--ce-fg);
}

[data-plugin-id='community.code-explorer-ide'] .ce-qo-trigger:focus-visible {
  outline: 2px solid var(--ce-primary);
  outline-offset: 1px;
}

[data-plugin-id='community.code-explorer-ide'] .ce-qo-trigger-label {
  font-weight: 500;
}

[data-plugin-id='community.code-explorer-ide'] .ce-qo-kbd {
  display: inline-flex;
  align-items: center;
  padding: 1px 4px;
  border: 1px solid var(--ce-border);
  border-radius: 4px;
  background: var(--ce-muted);
  color: var(--ce-muted-fg);
  font-family: var(--ce-font-mono);
  font-size: 10px;
  line-height: 1.2;
}

[data-plugin-id='community.code-explorer-ide'].ce-qo-backdrop {
  position: fixed;
  inset: 0;
  z-index: 1200;
  display: flex;
  align-items: flex-start;
  justify-content: center;
  padding: 64px 16px 24px;
  background: color-mix(in srgb, var(--ce-fg) 22%, transparent);
  backdrop-filter: blur(2px);
}

[data-plugin-id='community.code-explorer-ide'] .ce-qo-dialog {
  width: min(620px, 100%);
  max-height: min(520px, calc(100vh - 96px));
  display: flex;
  flex-direction: column;
  border: 1px solid var(--ce-border);
  border-radius: 10px;
  background: var(--ce-card);
  color: var(--ce-fg);
  box-shadow: 0 18px 48px color-mix(in srgb, var(--ce-fg) 20%, transparent);
  overflow: hidden;
}

[data-plugin-id='community.code-explorer-ide'] .ce-qo-input-wrap {
  display: flex;
  align-items: center;
  gap: 8px;
  padding: 10px 12px;
  border-bottom: 1px solid var(--ce-border);
  background: var(--ce-bg);
  flex-shrink: 0;
}

[data-plugin-id='community.code-explorer-ide'] .ce-qo-input-icon {
  color: var(--ce-muted-fg);
  flex-shrink: 0;
}

[data-plugin-id='community.code-explorer-ide'] .ce-qo-input {
  flex: 1 1 auto;
  min-width: 0;
  border: none;
  outline: none;
  background: transparent;
  color: var(--ce-fg);
  font-size: 13px;
  line-height: 1.4;
}

[data-plugin-id='community.code-explorer-ide'] .ce-qo-input::placeholder {
  color: var(--ce-muted-fg);
}

[data-plugin-id='community.code-explorer-ide'] .ce-qo-list {
  flex: 1 1 auto;
  min-height: 0;
  overflow-y: auto;
  overflow-x: hidden;
  overscroll-behavior: contain;
  padding: 6px;
}

[data-plugin-id='community.code-explorer-ide'] .ce-qo-item {
  display: flex;
  align-items: center;
  gap: 8px;
  width: 100%;
  padding: 6px 8px;
  border: none;
  border-radius: 6px;
  background: transparent;
  color: var(--ce-fg);
  font-size: 12.5px;
  text-align: left;
  cursor: pointer;
}

[data-plugin-id='community.code-explorer-ide'] .ce-qo-item:hover {
  background: var(--ce-hover);
}

[data-plugin-id='community.code-explorer-ide'] .ce-qo-item[data-selected='true'] {
  background: var(--ce-active);
}

[data-plugin-id='community.code-explorer-ide'] .ce-qo-item-icon {
  color: var(--ce-muted-fg);
  flex-shrink: 0;
}

[data-plugin-id='community.code-explorer-ide'] .ce-qo-item-main {
  display: flex;
  align-items: baseline;
  gap: 8px;
  min-width: 0;
  flex: 1 1 auto;
}

[data-plugin-id='community.code-explorer-ide'] .ce-qo-item-name {
  font-weight: 550;
  color: var(--ce-fg);
  white-space: nowrap;
  flex-shrink: 0;
}

[data-plugin-id='community.code-explorer-ide'] .ce-qo-item-dir {
  font-family: var(--ce-font-mono);
  font-size: 11px;
  color: var(--ce-muted-fg);
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  min-width: 0;
}

[data-plugin-id='community.code-explorer-ide'] .ce-qo-hit {
  background: color-mix(in srgb, var(--ce-primary) 22%, transparent);
  color: var(--ce-primary);
  border-radius: 2px;
  padding: 0 1px;
  font-weight: 600;
}

[data-plugin-id='community.code-explorer-ide'] .ce-qo-item-badges {
  display: inline-flex;
  align-items: center;
  gap: 5px;
  flex-shrink: 0;
}

[data-plugin-id='community.code-explorer-ide'] .ce-qo-pin-icon {
  color: var(--ce-primary);
  flex-shrink: 0;
}

[data-plugin-id='community.code-explorer-ide'] .ce-qo-git-badge {
  font-family: var(--ce-font-mono);
  font-size: 10.5px;
  font-weight: 600;
  color: var(--ce-warning);
  padding: 0 4px;
  border-radius: 4px;
  background: color-mix(in srgb, var(--ce-warning) 14%, transparent);
}

[data-plugin-id='community.code-explorer-ide'] .ce-qo-empty,
[data-plugin-id='community.code-explorer-ide'] .ce-qo-status {
  padding: 20px 14px;
  text-align: center;
  font-size: 12px;
  color: var(--ce-muted-fg);
}

[data-plugin-id='community.code-explorer-ide'] .ce-qo-status--error {
  color: var(--ce-destructive);
}

[data-plugin-id='community.code-explorer-ide'] .ce-qo-footer {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
  padding: 7px 12px;
  border-top: 1px solid var(--ce-border);
  background: var(--ce-bg);
  font-size: 11px;
  color: var(--ce-muted-fg);
  flex-shrink: 0;
}

[data-plugin-id='community.code-explorer-ide'] .ce-qo-footer-hints {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  white-space: nowrap;
}

@media (prefers-reduced-motion: reduce) {
  [data-plugin-id='community.code-explorer-ide'] .ce-qo-trigger {
    transition: none;
  }
}
`;var outline_panel_default=`/**
 * @file examples/plugins/code-explorer-ide/src/client/styles/outline-panel.css
 * @implementation Code Explorer IDE \u53EF\u6298\u53E0\u5927\u7EB2\u9762\u677F\u4E0E AI \u4FEE\u6539\u6807\u8BB0\u6837\u5F0F\u3002
 * @updated 2026-12-26
 */

/* \u2500\u2500 P1: Collapsible Outline Panel, AI-Modified Badges & Quote-to-Chat Button \u2500\u2500 */
[data-plugin-id='community.code-explorer-ide'] .ce-btn-quote {
  color: var(--ce-primary);
  border-color: color-mix(in srgb, var(--ce-primary) 35%, var(--ce-border));
  background: color-mix(in srgb, var(--ce-primary) 8%, transparent);
}

[data-plugin-id='community.code-explorer-ide'] .ce-btn-quote:hover {
  background: color-mix(in srgb, var(--ce-primary) 15%, transparent);
}

[data-plugin-id='community.code-explorer-ide'] .ce-ai-badge {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  height: 15px;
  padding: 0 4px;
  border-radius: 4px;
  background: color-mix(in srgb, var(--ce-primary) 16%, transparent);
  color: var(--ce-primary);
  font-family: var(--ce-font-mono);
  font-size: 9.5px;
  font-weight: 700;
  letter-spacing: 0.02em;
  flex-shrink: 0;
}

[data-plugin-id='community.code-explorer-ide'] .ce-ai-group {
  margin-bottom: 8px;
  padding-bottom: 6px;
  border-bottom: 1px solid var(--ce-border);
}

[data-plugin-id='community.code-explorer-ide'] .ce-section-header--compact {
  padding: 2px 6px 4px;
}

[data-plugin-id='community.code-explorer-ide'] .ce-outline-section {
  position: relative;
  display: flex;
  flex-direction: column;
  border-top: 1px solid var(--ce-border);
  background: var(--ce-bg);
  flex-shrink: 0;
  max-height: 75%;
}

[data-plugin-id='community.code-explorer-ide'] .ce-outline-resizer {
  position: absolute;
  top: -3px;
  left: 0;
  right: 0;
  height: 7px;
  cursor: row-resize;
  z-index: 4;
  touch-action: none;
  outline: none;
}

[data-plugin-id='community.code-explorer-ide'] .ce-outline-resizer::after {
  content: '';
  position: absolute;
  left: 0;
  right: 0;
  top: 2px;
  height: 2px;
  background: transparent;
  transition: background 120ms ease;
}

[data-plugin-id='community.code-explorer-ide'] .ce-outline-resizer:hover::after,
[data-plugin-id='community.code-explorer-ide'] .ce-outline-resizer:focus-visible::after,
[data-plugin-id='community.code-explorer-ide'] .ce-outline-resizer[data-resizing='true']::after {
  background: var(--ce-primary);
}

[data-plugin-id='community.code-explorer-ide'] .ce-outline-header-row {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 4px;
  width: 100%;
  height: 28px;
  padding: 0 6px 0 4px;
  background: transparent;
  flex-shrink: 0;
}

[data-plugin-id='community.code-explorer-ide'] .ce-outline-header-row:hover {
  background: color-mix(in srgb, var(--ce-hover) 55%, transparent);
}

[data-plugin-id='community.code-explorer-ide'] .ce-outline-header-toggle {
  display: inline-flex;
  align-items: center;
  gap: 5px;
  flex: 1 1 auto;
  min-width: 0;
  height: 100%;
  padding: 0 4px;
  border: none;
  background: transparent;
  color: var(--ce-fg);
  font-size: 11px;
  font-weight: 600;
  letter-spacing: 0.03em;
  cursor: pointer;
  text-align: left;
}

[data-plugin-id='community.code-explorer-ide'] .ce-outline-header-actions {
  display: inline-flex;
  align-items: center;
  gap: 2px;
  flex-shrink: 0;
}

[data-plugin-id='community.code-explorer-ide'] .ce-outline-count {
  font-family: var(--ce-font-mono);
  font-size: 10px;
  font-weight: 600;
  font-variant-numeric: tabular-nums;
  padding: 1px 6px;
  margin-right: 2px;
  border-radius: 999px;
  background: var(--ce-muted);
  color: var(--ce-muted-fg);
  line-height: 1.4;
}

[data-plugin-id='community.code-explorer-ide'] .ce-outline-action-btn {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 20px;
  height: 20px;
  padding: 0;
  border: 1px solid transparent;
  border-radius: 4px;
  background: transparent;
  color: var(--ce-muted-fg);
  cursor: pointer;
  transition:
    background-color 120ms ease,
    color 120ms ease,
    border-color 120ms ease;
}

[data-plugin-id='community.code-explorer-ide'] .ce-outline-action-btn:hover {
  background: var(--ce-hover);
  color: var(--ce-fg);
}

[data-plugin-id='community.code-explorer-ide'] .ce-outline-action-btn[data-active='true'] {
  background: color-mix(in srgb, var(--ce-primary) 14%, transparent);
  border-color: color-mix(in srgb, var(--ce-primary) 26%, transparent);
  color: var(--ce-primary);
}

[data-plugin-id='community.code-explorer-ide'] .ce-outline-body {
  display: flex;
  flex-direction: column;
  min-height: 80px;
  overflow: hidden;
}

[data-plugin-id='community.code-explorer-ide'] .ce-outline-filter-wrap {
  padding: 4px 8px 6px;
  border-bottom: 1px solid var(--ce-border);
  flex-shrink: 0;
}

[data-plugin-id='community.code-explorer-ide'] .ce-outline-filter-shell {
  display: flex;
  align-items: center;
  gap: 5px;
  height: 25px;
  padding: 0 6px;
  border: 1px solid var(--ce-border);
  border-radius: 6px;
  background: var(--ce-card);
  transition: border-color 120ms ease;
}

[data-plugin-id='community.code-explorer-ide'] .ce-outline-filter-shell:focus-within {
  border-color: var(--ce-primary);
}

[data-plugin-id='community.code-explorer-ide'] .ce-outline-filter-icon {
  color: var(--ce-muted-fg);
  flex-shrink: 0;
  opacity: 0.78;
}

[data-plugin-id='community.code-explorer-ide'] .ce-outline-filter {
  flex: 1 1 auto;
  min-width: 0;
  height: 100%;
  padding: 0;
  border: none;
  background: transparent;
  color: var(--ce-fg);
  font-size: 11px;
  outline: none;
  box-sizing: border-box;
}

[data-plugin-id='community.code-explorer-ide'] .ce-outline-filter::placeholder {
  color: color-mix(in srgb, var(--ce-muted-fg) 80%, transparent);
}

[data-plugin-id='community.code-explorer-ide'] .ce-outline-filter-clear {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 16px;
  height: 16px;
  padding: 0;
  border: none;
  border-radius: 3px;
  background: transparent;
  color: var(--ce-muted-fg);
  cursor: pointer;
  flex-shrink: 0;
}

[data-plugin-id='community.code-explorer-ide'] .ce-outline-filter-clear:hover {
  background: var(--ce-hover);
  color: var(--ce-fg);
}

[data-plugin-id='community.code-explorer-ide'] .ce-outline-structure-switch {
  position: relative;
  display: inline-flex;
  align-items: center;
  width: 24px;
  height: 14px;
  padding: 1px;
  border: 1px solid var(--ce-border);
  border-radius: 999px;
  background: var(--ce-muted);
  cursor: pointer;
  flex-shrink: 0;
  transition:
    background-color 140ms ease,
    border-color 140ms ease;
}

[data-plugin-id='community.code-explorer-ide'] .ce-outline-structure-switch[data-checked='true'] {
  background: color-mix(in srgb, var(--ce-primary) 26%, var(--ce-muted));
  border-color: color-mix(in srgb, var(--ce-primary) 55%, transparent);
}
`;var ai_quote_actions_default=`/**
 * @file examples/plugins/code-explorer-ide/src/client/styles/ai-quote-actions.css
 * @implementation Code Explorer IDE \u5F15\u7528\u81F3\u5BF9\u8BDD\u6309\u94AE\u4E0E P1 \u7EC6\u8282\u4EA4\u4E92\u6837\u5F0F\u3002
 * @updated 2026-12-29T20:48:00-08:00
 */

[data-plugin-id='community.code-explorer-ide'] .ce-outline-structure-thumb {
  width: 10px;
  height: 10px;
  border-radius: 999px;
  background: var(--ce-muted-fg);
  transform: translateX(0);
  transition:
    transform 140ms ease,
    background-color 140ms ease;
}

[data-plugin-id='community.code-explorer-ide']
  .ce-outline-structure-switch[data-checked='true']
  .ce-outline-structure-thumb {
  transform: translateX(10px);
  background: var(--ce-primary);
}

[data-plugin-id='community.code-explorer-ide'] .ce-outline-list {
  flex: 1 1 auto;
  min-height: 0;
  overflow-y: auto;
  overflow-x: hidden;
  overscroll-behavior: contain;
  padding: 4px 4px 6px;
}

[data-plugin-id='community.code-explorer-ide'] .ce-outline-item {
  position: relative;
  display: flex;
  align-items: center;
  gap: 5px;
  width: 100%;
  height: 24px;
  padding-right: 8px;
  border: none;
  border-radius: 5px;
  background: transparent;
  color: var(--ce-fg);
  font-size: 11.5px;
  text-align: left;
  cursor: pointer;
  transition: background-color 100ms ease;
}

[data-plugin-id='community.code-explorer-ide']
  .ce-outline-item[data-depth='0'][data-structural='true'] {
  height: 26px;
  background: color-mix(in srgb, var(--ce-muted) 52%, transparent);
  margin-bottom: 2px;
}

[data-plugin-id='community.code-explorer-ide']
  .ce-outline-item[data-depth='1'][data-structural='true'] {
  margin-top: 2px;
}

[data-plugin-id='community.code-explorer-ide'] .ce-outline-item:hover {
  background: var(--ce-hover);
}

[data-plugin-id='community.code-explorer-ide'] .ce-outline-guide {
  position: absolute;
  top: 0;
  bottom: 0;
  width: 1px;
  background: color-mix(in srgb, var(--ce-border) 88%, transparent);
  pointer-events: none;
}

[data-plugin-id='community.code-explorer-ide'] .ce-outline-chevron {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 14px;
  height: 16px;
  border-radius: 3px;
  color: var(--ce-muted-fg);
  flex-shrink: 0;
  transition:
    background-color 100ms ease,
    color 100ms ease;
}

[data-plugin-id='community.code-explorer-ide'] .ce-outline-chevron:hover {
  background: color-mix(in srgb, var(--ce-muted-fg) 16%, transparent);
  color: var(--ce-fg);
}

[data-plugin-id='community.code-explorer-ide'] .ce-outline-chevron-spacer {
  display: inline-block;
  width: 14px;
  flex-shrink: 0;
}

[data-plugin-id='community.code-explorer-ide'] .ce-outline-kind {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 17px;
  height: 16px;
  border-radius: 4px;
  font-family: var(--ce-font-mono);
  font-size: 9.5px;
  font-weight: 700;
  line-height: 1;
  flex-shrink: 0;
  background: var(--ce-muted);
  color: var(--ce-muted-fg);
}

[data-plugin-id='community.code-explorer-ide'] .ce-outline-kind--fn {
  color: var(--ce-primary);
  background: color-mix(in srgb, var(--ce-primary) 15%, transparent);
}

[data-plugin-id='community.code-explorer-ide'] .ce-outline-kind--method {
  color: color-mix(in srgb, var(--ui-primary) 82%, var(--ce-fg));
  background: color-mix(in srgb, var(--ui-primary) 14%, transparent);
}

[data-plugin-id='community.code-explorer-ide'] .ce-outline-kind--cls {
  color: var(--ce-warning);
  background: color-mix(in srgb, var(--ce-warning) 16%, transparent);
}

[data-plugin-id='community.code-explorer-ide'] .ce-outline-kind--iface {
  color: var(--ce-success);
  background: color-mix(in srgb, var(--ce-success) 15%, transparent);
}

[data-plugin-id='community.code-explorer-ide'] .ce-outline-kind--var {
  color: var(--ce-info);
  background: color-mix(in srgb, var(--ce-info) 15%, transparent);
}

[data-plugin-id='community.code-explorer-ide'] .ce-outline-kind--prop {
  color: color-mix(in srgb, var(--ce-warning) 85%, var(--ce-fg));
  background: color-mix(in srgb, var(--ce-warning) 15%, transparent);
}

[data-plugin-id='community.code-explorer-ide'] .ce-outline-kind--heading {
  color: var(--ce-primary);
  background: color-mix(in srgb, var(--ce-primary) 12%, transparent);
}

[data-plugin-id='community.code-explorer-ide'] .ce-outline-name {
  flex: 1 1 auto;
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  font-family: var(--ce-font-mono);
  font-size: 11.5px;
  font-weight: 450;
}

[data-plugin-id='community.code-explorer-ide']
  .ce-outline-item[data-depth='0'][data-structural='true']
  .ce-outline-name {
  font-size: 12px;
  font-weight: 600;
  color: var(--ce-fg);
}

[data-plugin-id='community.code-explorer-ide']
  .ce-outline-item[data-depth='1'][data-structural='true']
  .ce-outline-name {
  font-weight: 550;
  color: var(--ce-fg);
}

[data-plugin-id='community.code-explorer-ide']
  .ce-outline-item[data-structural='false']
  .ce-outline-name {
  font-weight: 400;
  color: color-mix(in srgb, var(--ce-fg) 80%, var(--ce-muted-fg));
}

[data-plugin-id='community.code-explorer-ide']
  .ce-outline-item[data-unknown='true']
  .ce-outline-name {
  font-style: italic;
  color: var(--ce-muted-fg);
  opacity: 0.78;
}

[data-plugin-id='community.code-explorer-ide'] .ce-outline-line {
  font-family: var(--ce-font-mono);
  font-size: 10px;
  font-variant-numeric: tabular-nums;
  color: color-mix(in srgb, var(--ce-muted-fg) 72%, transparent);
  flex-shrink: 0;
  transition: color 100ms ease;
}

[data-plugin-id='community.code-explorer-ide'] .ce-outline-item:hover .ce-outline-line,
[data-plugin-id='community.code-explorer-ide']
  .ce-outline-item[data-active='true']
  .ce-outline-line {
  color: var(--ce-fg);
  font-weight: 500;
}

[data-plugin-id='community.code-explorer-ide'] .ce-outline-item[data-active='true'] {
  background: color-mix(in srgb, var(--ce-primary) 16%, transparent);
  color: var(--ce-fg);
}

[data-plugin-id='community.code-explorer-ide'] .ce-outline-item[data-active='true']::before {
  content: '';
  position: absolute;
  left: 0;
  top: 2px;
  bottom: 2px;
  width: 2px;
  border-radius: 2px;
  background: var(--ce-primary);
}

[data-plugin-id='community.code-explorer-ide']
  .ce-outline-item[data-active='true']
  .ce-outline-name {
  color: var(--ce-fg);
  font-weight: 550;
}

[data-plugin-id='community.code-explorer-ide'] .ce-outline-empty {
  padding: 10px 10px;
  font-size: 11px;
  color: var(--ce-muted-fg);
}
`;var extensions_catalog_default=`/**
 * @file examples/plugins/code-explorer-ide/src/client/styles/extensions-catalog.css
 * @implementation Code Explorer IDE \u7F16\u8F91\u5668\u6269\u5C55\u4FA7\u8FB9\u680F\u5217\u8868\u4E0E\u7B5B\u9009\u6837\u5F0F\u3002
 * @updated 2026-12-26
 */

/* \u2500\u2500 Editor Extensions Sidebar \u2500\u2500 */
[data-plugin-id='community.code-explorer-ide'] .ce-ext-sidebar {
  display: flex;
  flex-direction: column;
  height: 100%;
  min-height: 0;
  min-width: 0;
  background: var(--ce-sidebar);
  color: var(--ce-fg);
  font-size: 12px;
}

[data-plugin-id='community.code-explorer-ide'] .ce-ext-header {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  padding: 8px 10px 6px;
  border-bottom: 1px solid var(--ce-border);
  flex-shrink: 0;
}

[data-plugin-id='community.code-explorer-ide'] .ce-ext-title-row {
  display: flex;
  align-items: center;
  gap: 6px;
  min-width: 0;
}

[data-plugin-id='community.code-explorer-ide'] .ce-ext-title {
  font-size: 11px;
  font-weight: 600;
  letter-spacing: 0.04em;
  color: var(--ce-muted-fg);
  white-space: nowrap;
}

[data-plugin-id='community.code-explorer-ide'] .ce-ext-count {
  font-size: 10px;
  font-weight: 550;
  font-variant-numeric: tabular-nums;
  padding: 1px 6px;
  border-radius: 999px;
  background: var(--ce-muted);
  color: var(--ce-muted-fg);
}

[data-plugin-id='community.code-explorer-ide'] .ce-ext-controls {
  display: flex;
  flex-direction: column;
  gap: 6px;
  padding: 8px 10px;
  border-bottom: 1px solid var(--ce-border);
  flex-shrink: 0;
}

[data-plugin-id='community.code-explorer-ide'] .ce-ext-scope-bar {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 3px;
  padding: 2px;
  border-radius: var(--ce-radius);
  background: var(--ce-muted);
  border: 1px solid var(--ce-border);
}

[data-plugin-id='community.code-explorer-ide'] .ce-ext-scope-btn {
  border: none;
  background: transparent;
  color: var(--ce-muted-fg);
  border-radius: calc(var(--ce-radius) - 2px);
  padding: 4px 6px;
  font-size: 11px;
  font-weight: 500;
  cursor: pointer;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
  transition:
    background-color 120ms ease,
    color 120ms ease;
}

[data-plugin-id='community.code-explorer-ide'] .ce-ext-scope-btn:hover:not(:disabled) {
  color: var(--ce-fg);
}

[data-plugin-id='community.code-explorer-ide'] .ce-ext-scope-btn[data-active='true'] {
  background: var(--ce-card);
  color: var(--ce-fg);
  font-weight: 600;
}

[data-plugin-id='community.code-explorer-ide'] .ce-ext-scope-btn:disabled {
  opacity: 0.45;
  cursor: not-allowed;
}

[data-plugin-id='community.code-explorer-ide'] .ce-ext-search-wrap {
  position: relative;
  display: flex;
  align-items: center;
  min-width: 0;
}

[data-plugin-id='community.code-explorer-ide'] .ce-ext-search-input {
  width: 100%;
  min-width: 0;
  padding-right: 24px;
}

[data-plugin-id='community.code-explorer-ide'] .ce-ext-search-clear {
  position: absolute;
  right: 4px;
}

[data-plugin-id='community.code-explorer-ide'] .ce-ext-tabs {
  display: flex;
  align-items: center;
  gap: 4px;
  flex-wrap: wrap;
}

[data-plugin-id='community.code-explorer-ide'] .ce-ext-tab {
  border: 1px solid var(--ce-border);
  background: transparent;
  color: var(--ce-muted-fg);
  border-radius: 999px;
  padding: 2px 8px;
  font-size: 11px;
  line-height: 1.4;
  cursor: pointer;
  transition:
    background-color 120ms ease,
    border-color 120ms ease,
    color 120ms ease;
}

[data-plugin-id='community.code-explorer-ide'] .ce-ext-tab:hover {
  background: var(--ce-hover);
  color: var(--ce-fg);
}

[data-plugin-id='community.code-explorer-ide'] .ce-ext-tab[data-active='true'] {
  background: var(--ce-active);
  border-color: color-mix(in srgb, var(--ce-primary) 40%, var(--ce-border));
  color: var(--ce-fg);
  font-weight: 550;
}

[data-plugin-id='community.code-explorer-ide'] .ce-ext-list {
  flex: 1 1 auto;
  min-height: 0;
  overflow-y: auto;
  padding: 8px 10px 14px;
  display: flex;
  flex-direction: column;
  gap: 8px;
}

[data-plugin-id='community.code-explorer-ide'] .ce-ext-empty {
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  gap: 8px;
  padding: 24px 12px;
  text-align: center;
  color: var(--ce-muted-fg);
  font-size: 12px;
}

[data-plugin-id='community.code-explorer-ide'] .ce-ext-card {
  display: flex;
  flex-direction: column;
  gap: 6px;
  padding: 9px 10px;
  border-radius: var(--ce-radius);
  border: 1px solid var(--ce-border);
  background: var(--ce-card);
  min-width: 0;
}

[data-plugin-id='community.code-explorer-ide'] .ce-ext-card[data-enabled='false'] {
  opacity: 0.78;
}

[data-plugin-id='community.code-explorer-ide'] .ce-ext-card-top {
  display: flex;
  align-items: flex-start;
  justify-content: space-between;
  gap: 8px;
  min-width: 0;
}

[data-plugin-id='community.code-explorer-ide'] .ce-ext-card-heading {
  display: flex;
  flex-direction: column;
  gap: 4px;
  min-width: 0;
  flex: 1 1 auto;
}

[data-plugin-id='community.code-explorer-ide'] .ce-ext-card-name {
  font-size: 12px;
  font-weight: 600;
  color: var(--ce-fg);
  line-height: 1.3;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

[data-plugin-id='community.code-explorer-ide'] .ce-ext-badges {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 4px;
}

[data-plugin-id='community.code-explorer-ide'] .ce-ext-badge {
  font-size: 10px;
  line-height: 1.35;
  padding: 1px 5px;
  border-radius: 4px;
  background: var(--ce-muted);
  color: var(--ce-muted-fg);
  font-weight: 500;
}

[data-plugin-id='community.code-explorer-ide'] .ce-ext-badge--rec {
  background: color-mix(in srgb, var(--ce-primary) 16%, transparent);
  color: var(--ce-primary);
}

[data-plugin-id='community.code-explorer-ide'] .ce-ext-badge--override {
  background: color-mix(in srgb, var(--ce-warning) 18%, transparent);
  color: var(--ce-warning);
}

[data-plugin-id='community.code-explorer-ide'] .ce-ext-card-desc {
  font-size: 11px;
  line-height: 1.42;
  color: var(--ce-muted-fg);
  word-break: break-word;
}

[data-plugin-id='community.code-explorer-ide'] .ce-ext-card-footer {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: space-between;
  gap: 6px;
  min-width: 0;
}

[data-plugin-id='community.code-explorer-ide'] .ce-ext-footer-meta {
  display: inline-flex;
  align-items: center;
  gap: 5px;
  min-width: 0;
  flex: 1 1 auto;
}

[data-plugin-id='community.code-explorer-ide'] .ce-ext-footer-actions {
  display: inline-flex;
  align-items: center;
  flex-wrap: wrap;
  justify-content: flex-end;
  gap: 4px;
  margin-left: auto;
  flex-shrink: 0;
}

[data-plugin-id='community.code-explorer-ide'] .ce-ext-lang-tag {
  font-size: 10px;
  line-height: 1.35;
  padding: 1px 5px;
  border-radius: 4px;
  background: var(--ce-muted);
  color: var(--ce-muted-fg);
  font-weight: 500;
  white-space: nowrap;
  flex-shrink: 0;
}

[data-plugin-id='community.code-explorer-ide'] .ce-ext-status {
  display: inline-flex;
  align-items: center;
  gap: 5px;
  min-width: 0;
  font-size: 11px;
  color: var(--ce-muted-fg);
}

[data-plugin-id='community.code-explorer-ide'] .ce-ext-status-dot {
  width: 7px;
  height: 7px;
  border-radius: 999px;
  flex-shrink: 0;
  background: var(--ce-muted-fg);
}

[data-plugin-id='community.code-explorer-ide'] .ce-ext-status[data-tone='ok'] .ce-ext-status-dot {
  background: var(--ce-success);
}

[data-plugin-id='community.code-explorer-ide'] .ce-ext-status[data-tone='warn'] .ce-ext-status-dot {
  background: var(--ce-warning);
}

[data-plugin-id='community.code-explorer-ide'] .ce-ext-status[data-tone='err'] .ce-ext-status-dot {
  background: var(--ce-destructive);
}

[data-plugin-id='community.code-explorer-ide'] .ce-ext-status-text {
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}

[data-plugin-id='community.code-explorer-ide'] .ce-ext-version {
  font-family: var(--ce-font-mono);
  font-size: 10px;
  color: var(--ce-muted-fg);
}

[data-plugin-id='community.code-explorer-ide'] .ce-ext-restart-btn {
  height: 22px;
  padding: 0 7px;
  font-size: 10px;
  white-space: nowrap;
  flex-shrink: 0;
}

/* \u2500\u2500 Quiet Header Action Menu & Contextual Filter Strips \u2500\u2500 */
[data-plugin-id='community.code-explorer-ide'] .ce-ext-menu-anchor {
  position: relative;
  display: inline-flex;
  align-items: center;
}

[data-plugin-id='community.code-explorer-ide'] .ce-ext-menu {
  position: absolute;
  top: calc(100% + 4px);
  right: 0;
  z-index: 60;
  min-width: 212px;
  padding: 4px;
  border-radius: var(--radius-lg, 10px);
  border: 1px solid var(--ui-border, var(--ce-border));
  background: var(--ui-popover, var(--ce-card));
  color: var(--ui-popover-foreground, var(--ce-fg));
  box-shadow: var(--ui-shadow-overlay, 0 10px 28px rgba(0, 0, 0, 0.16));
  display: flex;
  flex-direction: column;
  gap: 2px;
}

[data-plugin-id='community.code-explorer-ide'] .ce-ext-menu-item {
  display: flex;
  flex-direction: column;
  align-items: flex-start;
  gap: 2px;
  width: 100%;
  padding: 6px 8px;
  border: none;
  border-radius: var(--radius-sm, 6px);
  background: transparent;
  color: var(--ui-popover-foreground, var(--ce-fg));
  text-align: left;
  cursor: pointer;
  transition: background-color 120ms ease;
}

[data-plugin-id='community.code-explorer-ide'] .ce-ext-menu-item:hover,
[data-plugin-id='community.code-explorer-ide'] .ce-ext-menu-item:focus-visible {
  background: var(--ui-accent, var(--ce-hover));
}

[data-plugin-id='community.code-explorer-ide'] .ce-ext-menu-item-title {
  font-size: 12px;
  font-weight: 500;
  line-height: 1.35;
  color: var(--ui-foreground, var(--ce-fg));
}

[data-plugin-id='community.code-explorer-ide'] .ce-ext-menu-item-desc {
  font-size: 11px;
  line-height: 1.35;
  color: var(--ui-muted-foreground, var(--ce-muted-fg));
}

[data-plugin-id='community.code-explorer-ide'] .ce-ext-context-bar {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  padding: 7px 9px;
  border-radius: var(--ce-radius);
  border: 1px solid var(--ce-border);
  background: var(--ce-muted);
  color: var(--ce-muted-fg);
  font-size: 11px;
  line-height: 1.4;
}

[data-plugin-id='community.code-explorer-ide'] .ce-ext-context-text {
  min-width: 0;
  flex: 1 1 auto;
}

[data-plugin-id='community.code-explorer-ide'] .ce-ext-context-btn {
  flex-shrink: 0;
  white-space: nowrap;
  padding: 2px 8px;
  font-size: 11px;
  line-height: 1.4;
}

@media (prefers-reduced-motion: reduce) {
  [data-plugin-id='community.code-explorer-ide'] .ce-ext-menu-item {
    transition: none;
  }
}
`;var extensions_detail_default=`/**
 * @file examples/plugins/code-explorer-ide/src/client/styles/extensions-detail.css
 * @implementation Code Explorer IDE \u7F16\u8F91\u5668\u6269\u5C55\u8BE6\u60C5\u5361\u7247\u4E0E\u914D\u7F6E\u9879\u6837\u5F0F\u3002
 * @updated 2026-12-26
 */

[data-plugin-id='community.code-explorer-ide'] .ce-ext-switch {
  position: relative;
  display: inline-flex;
  align-items: center;
  width: 30px;
  height: 17px;
  padding: 2px;
  border-radius: 999px;
  border: 1px solid var(--ce-border);
  background: var(--ce-muted);
  cursor: pointer;
  flex-shrink: 0;
  transition:
    background-color 140ms ease,
    border-color 140ms ease;
}

[data-plugin-id='community.code-explorer-ide'] .ce-ext-switch[data-checked='true'] {
  background: var(--ce-primary);
  border-color: var(--ce-primary);
}

[data-plugin-id='community.code-explorer-ide'] .ce-ext-switch:disabled {
  opacity: 0.5;
  cursor: default;
}

[data-plugin-id='community.code-explorer-ide'] .ce-ext-switch-thumb {
  width: 11px;
  height: 11px;
  border-radius: 999px;
  background: var(--ce-card);
  transform: translateX(0);
  transition: transform 140ms ease;
}

[data-plugin-id='community.code-explorer-ide']
  .ce-ext-switch[data-checked='true']
  .ce-ext-switch-thumb {
  background: var(--ce-primary-fg);
  transform: translateX(13px);
}

[data-plugin-id='community.code-explorer-ide'] .ce-ext-override-bar {
  display: grid;
  grid-template-columns: repeat(3, minmax(0, 1fr));
  gap: 3px;
  padding: 2px;
  border-radius: var(--ce-radius);
  background: var(--ce-muted);
  border: 1px solid var(--ce-border);
}

[data-plugin-id='community.code-explorer-ide'] .ce-ext-override-btn {
  border: none;
  background: transparent;
  color: var(--ce-muted-fg);
  border-radius: calc(var(--ce-radius) - 2px);
  padding: 3px 4px;
  font-size: 10px;
  font-weight: 500;
  cursor: pointer;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}

[data-plugin-id='community.code-explorer-ide'] .ce-ext-override-btn[data-active='true'] {
  background: var(--ce-card);
  color: var(--ce-fg);
  font-weight: 600;
}

[data-plugin-id='community.code-explorer-ide'] .ce-ext-install-hint {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 6px;
  padding: 4px 6px 4px 8px;
  border-radius: calc(var(--ce-radius) - 1px);
  border: 1px solid var(--ce-border);
  background: var(--ce-muted);
  min-width: 0;
}

[data-plugin-id='community.code-explorer-ide'] .ce-ext-install-cmd {
  font-family: var(--ce-font-mono);
  font-size: 10.5px;
  line-height: 1.35;
  color: var(--ce-fg);
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  flex: 1 1 auto;
  min-width: 0;
  user-select: all;
}

[data-plugin-id='community.code-explorer-ide'] .ce-ext-copy-btn {
  height: 20px;
  padding: 0 6px;
  font-size: 10px;
  white-space: nowrap;
  flex-shrink: 0;
}

[data-plugin-id='community.code-explorer-ide'] .ce-ext-copy-btn[data-copied='true'] {
  color: var(--ce-success);
  border-color: color-mix(in srgb, var(--ce-success) 45%, transparent);
}

[data-plugin-id='community.code-explorer-ide'] .ce-ext-error-note {
  font-size: 10px;
  line-height: 1.35;
  color: var(--ce-destructive);
  background: color-mix(in srgb, var(--ce-destructive) 10%, transparent);
  padding: 4px 6px;
  border-radius: 4px;
  word-break: break-word;
}

@media (prefers-reduced-motion: reduce) {
  [data-plugin-id='community.code-explorer-ide'] .ce-ext-scope-btn,
  [data-plugin-id='community.code-explorer-ide'] .ce-ext-tab,
  [data-plugin-id='community.code-explorer-ide'] .ce-ext-switch,
  [data-plugin-id='community.code-explorer-ide'] .ce-ext-switch-thumb {
    transition: none;
  }
}

[data-plugin-id='community.code-explorer-ide'] .ce-ext-settings {
  display: flex;
  flex-direction: column;
  gap: 8px;
  padding-top: 8px;
  margin-top: 2px;
  border-top: 1px solid var(--ce-border);
}

[data-plugin-id='community.code-explorer-ide'] .ce-ext-setting-field {
  display: flex;
  flex-direction: column;
  gap: 4px;
}

[data-plugin-id='community.code-explorer-ide'] .ce-ext-setting-row {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
}

[data-plugin-id='community.code-explorer-ide'] .ce-ext-setting-label {
  font-size: 11px;
  font-weight: 500;
  color: var(--ce-fg);
}

[data-plugin-id='community.code-explorer-ide'] .ce-ext-setting-desc {
  font-size: 10px;
  line-height: 1.35;
  color: var(--ce-muted-fg);
}

[data-plugin-id='community.code-explorer-ide'] .ce-ext-enum-group {
  display: flex;
  flex-wrap: wrap;
  gap: 3px;
  padding: 2px;
  border-radius: var(--ce-radius);
  background: var(--ce-muted);
  border: 1px solid var(--ce-border);
}

[data-plugin-id='community.code-explorer-ide'] .ce-ext-enum-btn {
  flex: 1 1 auto;
  border: none;
  background: transparent;
  color: var(--ce-muted-fg);
  border-radius: calc(var(--ce-radius) - 2px);
  padding: 3px 6px;
  font-size: 10px;
  font-weight: 500;
  cursor: pointer;
}

[data-plugin-id='community.code-explorer-ide'] .ce-ext-enum-btn[data-active='true'] {
  background: var(--ce-card);
  color: var(--ce-fg);
  font-weight: 600;
}

[data-plugin-id='community.code-explorer-ide'] .ce-ext-setting-input-row {
  display: flex;
  align-items: center;
  gap: 4px;
}

[data-plugin-id='community.code-explorer-ide'] .ce-ext-setting-input {
  flex: 1 1 auto;
  min-width: 0;
  height: 24px;
  font-size: 11px;
}

[data-plugin-id='community.code-explorer-ide'] .ce-ext-card[data-installing='true'] {
  border-color: color-mix(in srgb, var(--ce-primary) 42%, var(--ce-border));
}

[data-plugin-id='community.code-explorer-ide'] .ce-ext-status[data-tone='installing'] {
  color: var(--ce-primary);
}

[data-plugin-id='community.code-explorer-ide']
  .ce-ext-status[data-tone='installing']
  .ce-ext-status-dot {
  background: transparent;
  border: 1.5px solid color-mix(in srgb, var(--ce-primary) 28%, transparent);
  border-top-color: var(--ce-primary);
  animation: ce-ext-spin 0.8s linear infinite;
}

[data-plugin-id='community.code-explorer-ide'] .ce-ext-spinner {
  display: inline-block;
  width: 10px;
  height: 10px;
  border-radius: 999px;
  border: 1.5px solid color-mix(in srgb, var(--ce-primary) 28%, transparent);
  border-top-color: var(--ce-primary);
  animation: ce-ext-spin 0.8s linear infinite;
  flex-shrink: 0;
}

[data-plugin-id='community.code-explorer-ide'] .ce-ext-progress {
  display: flex;
  flex-direction: column;
  gap: 4px;
  padding-top: 2px;
}

[data-plugin-id='community.code-explorer-ide'] .ce-ext-progress-meta {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  font-size: 10px;
  color: var(--ce-muted-fg);
}

[data-plugin-id='community.code-explorer-ide'] .ce-ext-progress-elapsed {
  font-family: var(--ce-font-mono);
  font-variant-numeric: tabular-nums;
  white-space: nowrap;
  flex-shrink: 0;
}

[data-plugin-id='community.code-explorer-ide'] .ce-ext-progress-track {
  position: relative;
  height: 3px;
  border-radius: 999px;
  background: color-mix(in srgb, var(--ce-primary) 16%, var(--ce-muted));
  overflow: hidden;
}

[data-plugin-id='community.code-explorer-ide'] .ce-ext-progress-bar {
  position: absolute;
  inset: 0 auto 0 0;
  width: 38%;
  border-radius: 999px;
  background: var(--ce-primary);
  animation: ce-ext-indeterminate 1.3s ease-in-out infinite;
}

@keyframes ce-ext-spin {
  to {
    transform: rotate(360deg);
  }
}

@keyframes ce-ext-indeterminate {
  0% {
    transform: translateX(-110%);
  }
  100% {
    transform: translateX(320%);
  }
}

@media (prefers-reduced-motion: reduce) {
  [data-plugin-id='community.code-explorer-ide']
    .ce-ext-status[data-tone='installing']
    .ce-ext-status-dot,
  [data-plugin-id='community.code-explorer-ide'] .ce-ext-spinner,
  [data-plugin-id='community.code-explorer-ide'] .ce-ext-progress-bar {
    animation: none;
  }
  [data-plugin-id='community.code-explorer-ide'] .ce-ext-progress-bar {
    width: 100%;
    opacity: 0.65;
  }
}

[data-plugin-id='community.code-explorer-ide'] .ce-outline-item[data-active='true'],
[data-plugin-id='community.code-explorer-ide'] .ce-search-match[data-active='true'] {
  background: color-mix(in srgb, var(--ce-primary) 16%, transparent);
  color: var(--ce-fg);
}

[data-plugin-id='community.code-explorer-ide'] .ce-qo-sym-kind {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  min-width: 34px;
  height: 18px;
  padding: 0 5px;
  border-radius: 4px;
  background: var(--ce-muted);
  border: 1px solid var(--ce-border);
  color: var(--ce-muted-fg);
  font-family: var(--ce-font-mono);
  font-size: 10px;
  font-weight: 600;
  flex-shrink: 0;
}

[data-plugin-id='community.code-explorer-ide'] .ce-qo-sym-kind[data-kind='function'],
[data-plugin-id='community.code-explorer-ide'] .ce-qo-sym-kind[data-kind='method'] {
  color: var(--ce-primary);
}

[data-plugin-id='community.code-explorer-ide'] .ce-qo-sym-line {
  font-family: var(--ce-font-mono);
  font-size: 11px;
  font-variant-numeric: tabular-nums;
  color: var(--ce-muted-fg);
  flex-shrink: 0;
}
`;var media_preview_default=`/**
 * @file examples/plugins/code-explorer-ide/src/client/styles/media-preview.css
 * @implementation Code Explorer IDE \u591A\u5A92\u4F53\u9884\u89C8\u4E0E SVG \u6E90\u7801\u5207\u6362\u6837\u5F0F\u3002
 * @updated 2026-12-30T08:16:00-08:00
 */

/* \u2500\u2500 Media Preview & SVG Preview/Source Toggle \u2500\u2500 */
[data-plugin-id='community.code-explorer-ide'] .ce-segmented-toggle {
  display: inline-flex;
  align-items: center;
  gap: 2px;
  padding: 2px;
  border-radius: var(--ce-radius);
  border: 1px solid var(--ce-border);
  background: var(--ce-muted);
  flex-shrink: 0;
}

[data-plugin-id='community.code-explorer-ide'] .ce-segmented-btn {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  height: 20px;
  padding: 0 8px;
  border: none;
  border-radius: calc(var(--ce-radius) - 2px);
  background: transparent;
  color: var(--ce-muted-fg);
  font-size: 11px;
  font-weight: 500;
  white-space: nowrap;
  flex-shrink: 0;
  cursor: pointer;
  transition:
    background-color 0.12s ease,
    color 0.12s ease;
}

[data-plugin-id='community.code-explorer-ide'] .ce-segmented-btn:hover {
  color: var(--ce-fg);
}

[data-plugin-id='community.code-explorer-ide'] .ce-segmented-btn:focus-visible {
  outline: 2px solid var(--ce-primary);
  outline-offset: 1px;
}

[data-plugin-id='community.code-explorer-ide'] .ce-segmented-btn[data-active='true'] {
  background: var(--ce-primary);
  color: var(--ce-primary-fg);
}

[data-plugin-id='community.code-explorer-ide'] .ce-media-preview-shell {
  flex: 1 1 auto;
  min-height: 0;
  display: flex;
  flex-direction: column;
  overflow: hidden;
  background: var(--ce-bg);
}

[data-plugin-id='community.code-explorer-ide'] .ce-media-preview-host {
  flex: 1 1 auto;
  min-height: 0;
}

[data-plugin-id='community.code-explorer-ide'] .ce-media-state-wrap {
  flex: 1 1 auto;
  min-height: 0;
  display: flex;
  align-items: center;
  justify-content: center;
  padding: 24px;
  background: var(--ce-bg);
}

[data-plugin-id='community.code-explorer-ide'] .ce-media-state-card {
  width: 100%;
  max-width: 440px;
  padding: 20px 22px;
  border-radius: 12px;
  border: 1px solid var(--ce-border);
  background: var(--ce-card);
  color: var(--ce-fg);
  display: flex;
  flex-direction: column;
  align-items: center;
  text-align: center;
  gap: 10px;
}

[data-plugin-id='community.code-explorer-ide'] .ce-media-state-icon {
  color: var(--ce-warning);
}

[data-plugin-id='community.code-explorer-ide'] .ce-media-state-title {
  margin: 0;
  font-size: 13px;
  font-weight: 600;
  color: var(--ce-fg);
}

[data-plugin-id='community.code-explorer-ide'] .ce-media-state-desc {
  margin: 0;
  font-size: 12px;
  line-height: 1.5;
  color: var(--ce-muted-fg);
  overflow-wrap: anywhere;
}

[data-plugin-id='community.code-explorer-ide'] .ce-media-state-actions {
  display: flex;
  flex-wrap: wrap;
  justify-content: center;
  gap: 8px;
  margin-top: 4px;
}

@media (prefers-reduced-motion: reduce) {
  [data-plugin-id='community.code-explorer-ide'] .ce-segmented-btn {
    transition: none;
  }
}

[data-plugin-id='community.code-explorer-ide'] .ce-open-with-wrap {
  position: relative;
  display: inline-flex;
  align-items: center;
}

[data-plugin-id='community.code-explorer-ide'] .ce-open-with-menu {
  position: absolute;
  top: calc(100% + 4px);
  right: 0;
  z-index: 40;
  min-width: 210px;
  padding: 4px;
  border: 1px solid var(--ce-border);
  border-radius: 6px;
  background: var(--ce-card);
  color: var(--ce-fg);
  box-shadow: 0 8px 24px var(--ui-shadow, color-mix(in srgb, var(--ce-fg) 18%, transparent));
  display: flex;
  flex-direction: column;
  gap: 2px;
}

[data-plugin-id='community.code-explorer-ide'] .ce-open-with-item {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  width: 100%;
  padding: 6px 8px;
  border: none;
  border-radius: 4px;
  background: transparent;
  color: var(--ce-fg);
  font-size: 12px;
  text-align: left;
  cursor: pointer;
}

[data-plugin-id='community.code-explorer-ide'] .ce-open-with-item:hover {
  background: var(--ce-hover);
  color: var(--ce-fg);
}

[data-plugin-id='community.code-explorer-ide'] .ce-open-with-item[data-active='true'] {
  background: var(--ce-active);
  color: var(--ce-fg);
}

[data-plugin-id='community.code-explorer-ide'] .ce-open-with-item-left {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  min-width: 0;
}

[data-plugin-id='community.code-explorer-ide'] .ce-open-with-check {
  width: 12px;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  flex-shrink: 0;
}

[data-plugin-id='community.code-explorer-ide'] .ce-open-with-badge {
  font-size: 10px;
  padding: 1px 5px;
  border-radius: 4px;
  background: var(--ce-muted);
  color: var(--ce-muted-fg);
  flex-shrink: 0;
}

[data-plugin-id='community.code-explorer-ide'] .ce-open-with-sep {
  height: 1px;
  margin: 3px 4px;
  background: var(--ce-border);
}

[data-plugin-id='community.code-explorer-ide'] .ce-custom-viewer-shell {
  flex: 1 1 auto;
  min-height: 0;
  width: 100%;
  height: 100%;
  display: flex;
  flex-direction: column;
  overflow: auto;
}

/* \u2500\u2500 Markdown Split Live Preview \u2500\u2500 */
[data-plugin-id='community.code-explorer-ide'] .ce-md-split-shell {
  flex: 1 1 auto;
  min-height: 0;
  min-width: 0;
  display: flex;
  overflow: hidden;
  background: var(--ce-bg);
}

[data-plugin-id='community.code-explorer-ide'] .ce-md-split-pane {
  flex: 1 1 auto;
  min-height: 0;
  min-width: 0;
}

[data-plugin-id='community.code-explorer-ide'] .ce-md-split-fallback {
  display: grid;
  grid-template-columns: minmax(0, 1fr) minmax(0, 1fr);
}

[data-plugin-id='community.code-explorer-ide'] .ce-md-split-editor {
  height: 100%;
  min-height: 0;
  min-width: 0;
  display: flex;
  flex-direction: column;
}

[data-plugin-id='community.code-explorer-ide'] .ce-md-split-preview {
  height: 100%;
  min-height: 0;
  min-width: 0;
  display: flex;
  flex-direction: column;
  border-left: 1px solid var(--ce-border);
  background: var(--ce-bg);
}

[data-plugin-id='community.code-explorer-ide'] .ce-md-split-preview-scroll {
  flex: 1 1 auto;
  min-height: 0;
  overflow: auto;
}

[data-plugin-id='community.code-explorer-ide'] .ce-md-split-preview-scroll .fv-markdown,
[data-plugin-id='community.code-explorer-ide'] .ce-md-split-preview-scroll .fv-markdown__preview {
  height: auto;
  min-height: 0;
  overflow: visible;
}

[data-plugin-id='community.code-explorer-ide'] .ce-md-reading-host .fv-markdown__preview {
  width: 100%;
  max-width: none;
  margin: 0;
  padding: 28px clamp(24px, 4vw, 56px) 56px;
  box-sizing: border-box;
}

[data-plugin-id='community.code-explorer-ide'] .ce-md-reading-host .fv-markdown__preview .fv-prose {
  width: 100%;
  max-width: 960px;
  margin: 0 auto;
  padding: 0;
}

[data-plugin-id='community.code-explorer-ide']
  .ce-md-split-preview-scroll
  .ce-md-reading-host
  .fv-markdown__preview {
  padding: 20px 24px 40px;
}

[data-plugin-id='community.code-explorer-ide']
  .ce-md-split-preview-scroll
  .ce-md-reading-host
  .fv-markdown__preview
  .fv-prose {
  max-width: 100%;
}

[data-plugin-id='community.code-explorer-ide'] .ce-md-split-large-banner {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  padding: 6px 12px;
  border-bottom: 1px solid var(--ce-border);
  background: var(--ce-muted);
  color: var(--ce-muted-fg);
  font-size: 12px;
  flex-shrink: 0;
}

[data-plugin-id='community.code-explorer-ide'] .ce-md-split-large-text {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  min-width: 0;
}

[data-plugin-id='community.code-explorer-ide'] .ce-md-split-header {
  display: flex;
  align-items: center;
  justify-content: flex-end;
  gap: 8px;
  padding: 4px 12px;
  border-bottom: 1px solid var(--ce-border);
  background: var(--ce-card);
  flex-shrink: 0;
}

[data-plugin-id='community.code-explorer-ide'] .ce-md-sync-btn {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  height: 20px;
  padding: 0 8px;
  border: 1px solid var(--ce-border);
  border-radius: calc(var(--ce-radius) - 1px);
  background: transparent;
  color: var(--ce-muted-fg);
  font-size: 11px;
  font-weight: 500;
  white-space: nowrap;
  cursor: pointer;
  transition:
    background-color 0.12s ease,
    border-color 0.12s ease,
    color 0.12s ease;
}

[data-plugin-id='community.code-explorer-ide'] .ce-md-sync-btn:hover {
  color: var(--ce-fg);
  background: var(--ce-hover);
}

[data-plugin-id='community.code-explorer-ide'] .ce-md-sync-btn:focus-visible {
  outline: 2px solid var(--ce-primary);
  outline-offset: 1px;
}

[data-plugin-id='community.code-explorer-ide'] .ce-md-sync-btn[aria-pressed='true'] {
  color: var(--ce-fg);
  border-color: var(--ce-primary);
  background: color-mix(in srgb, var(--ce-primary) 12%, transparent);
}

@media (prefers-reduced-motion: reduce) {
  [data-plugin-id='community.code-explorer-ide'] .ce-md-sync-btn {
    transition: none;
  }
}
`;var multiselect_compare_default=`/**
 * @file examples/plugins/code-explorer-ide/src/client/styles/multiselect-compare.css
 * @implementation Code Explorer IDE \u591A\u9009\u3001\u62D6\u62FD\u4E0E\u6587\u4EF6\u5BF9\u6BD4\u5F39\u7A97\u6837\u5F0F\u3002
 * @updated 2026-12-26
 */

/* \u2500\u2500 Multi-select, Drag & Drop, and File Compare Modal \u2500\u2500 */
[data-plugin-id='community.code-explorer-ide'] .ce-selection-pill {
  display: inline-flex;
  align-items: center;
  margin-left: 6px;
  padding: 1px 6px;
  border: 1px solid color-mix(in srgb, var(--ce-primary) 35%, transparent);
  border-radius: 999px;
  background: color-mix(in srgb, var(--ce-primary) 12%, transparent);
  color: var(--ce-primary);
  font-size: 10px;
  font-weight: 600;
  letter-spacing: 0;
  cursor: pointer;
}

[data-plugin-id='community.code-explorer-ide'] .ce-selection-pill:hover {
  background: color-mix(in srgb, var(--ce-primary) 20%, transparent);
}

[data-plugin-id='community.code-explorer-ide'] .ce-tree-row[data-selected='true'] {
  background: color-mix(in srgb, var(--ce-primary) 14%, transparent);
}

[data-plugin-id='community.code-explorer-ide'] .ce-tree-row[data-drop-target='true'] {
  background: color-mix(in srgb, var(--ce-primary) 18%, transparent);
  outline: 1.5px dashed var(--ce-primary);
  outline-offset: -1.5px;
}

[data-plugin-id='community.code-explorer-ide'] .ce-tree[data-drop-target='true'] {
  outline: 1.5px dashed var(--ce-primary);
  outline-offset: -2px;
  border-radius: 6px;
}

[data-plugin-id='community.code-explorer-ide'] .ce-compare-dialog {
  display: flex;
  flex-direction: column;
  width: min(1240px, calc(100vw - 40px));
  height: min(84vh, 820px);
  border: 1px solid var(--ce-border);
  border-radius: 10px;
  background: var(--ce-card);
  color: var(--ce-fg);
  box-shadow: 0 20px 54px rgba(0, 0, 0, 0.28);
  overflow: hidden;
}

[data-plugin-id='community.code-explorer-ide'] .ce-compare-header {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  padding: 10px 14px;
  border-bottom: 1px solid var(--ce-border);
  background: var(--ce-muted);
}

[data-plugin-id='community.code-explorer-ide'] .ce-compare-title-group {
  display: flex;
  align-items: center;
  gap: 8px;
  min-width: 0;
  font-size: 12px;
  font-weight: 550;
}

[data-plugin-id='community.code-explorer-ide'] .ce-compare-path {
  font-family: var(--ce-font-mono);
  font-size: 11.5px;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  max-width: 340px;
}

[data-plugin-id='community.code-explorer-ide'] .ce-compare-arrow {
  color: var(--ce-muted-fg);
  flex-shrink: 0;
}

[data-plugin-id='community.code-explorer-ide'] .ce-compare-stats {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  margin-left: 4px;
  font-family: var(--ce-font-mono);
  font-size: 11px;
  font-weight: 600;
}

[data-plugin-id='community.code-explorer-ide'] .ce-compare-stat-add {
  color: var(--ce-success);
}

[data-plugin-id='community.code-explorer-ide'] .ce-compare-stat-del {
  color: var(--ce-destructive);
}

[data-plugin-id='community.code-explorer-ide'] .ce-compare-actions {
  display: flex;
  align-items: center;
  gap: 6px;
  flex-shrink: 0;
}

[data-plugin-id='community.code-explorer-ide'] .ce-compare-body {
  flex: 1 1 auto;
  min-height: 0;
  overflow: auto;
  padding: 12px;
}

[data-plugin-id='community.code-explorer-ide'] .ce-compare-fallback {
  margin: 0;
  font-family: var(--ce-font-mono);
  font-size: 12px;
  line-height: 1.5;
  white-space: pre-wrap;
}
`;var custom_lsp_modal_default=`/**
 * @file examples/plugins/code-explorer-ide/src/client/styles/custom-lsp-modal.css
 * @implementation Code Explorer IDE \u81EA\u5B9A\u4E49 LSP \u5F39\u7A97\u4E0E\u8868\u5355\u5E03\u5C40\u6837\u5F0F\u3002
 * @updated 2026-12-26
 */

/* Custom LSP Modal, Logs Viewer & Status Bar Language Mode Picker */
[data-plugin-id='community.code-explorer-ide'] .ce-ext-header-actions {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  flex-shrink: 0;
}

[data-plugin-id='community.code-explorer-ide'] .ce-ext-add-btn {
  padding: 2px 8px;
  font-size: 11px;
  line-height: 1.4;
  white-space: nowrap;
}

[data-plugin-id='community.code-explorer-ide'] .ce-ext-badge--custom {
  background: color-mix(in srgb, var(--ui-primary) 14%, transparent);
  color: var(--ui-primary);
  border-color: color-mix(in srgb, var(--ui-primary) 32%, transparent);
}

[data-plugin-id='community.code-explorer-ide'].ce-modal-backdrop {
  position: fixed;
  inset: 0;
  z-index: 1200;
  background: rgba(0, 0, 0, 0.52);
  display: flex;
  align-items: center;
  justify-content: center;
  padding: 16px;
}

[data-plugin-id='community.code-explorer-ide'] .ce-modal-dialog {
  width: min(640px, 100%);
  max-height: min(86vh, 760px);
  display: flex;
  flex-direction: column;
  background: var(--ui-card, var(--ui-background));
  color: var(--ui-foreground);
  border: 1px solid var(--ui-border);
  border-radius: 10px;
  box-shadow: 0 20px 50px rgba(0, 0, 0, 0.28);
  overflow: hidden;
}

[data-plugin-id='community.code-explorer-ide'] .ce-modal-dialog--logs {
  width: min(720px, 100%);
}

[data-plugin-id='community.code-explorer-ide'] .ce-modal-header {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  padding: 12px 16px;
  border-bottom: 1px solid var(--ui-border);
}

[data-plugin-id='community.code-explorer-ide'] .ce-modal-title-group {
  display: flex;
  align-items: center;
  gap: 8px;
  min-width: 0;
}

[data-plugin-id='community.code-explorer-ide'] .ce-modal-title {
  margin: 0;
  font-size: 14px;
  font-weight: 600;
  line-height: 1.4;
}

[data-plugin-id='community.code-explorer-ide'] .ce-modal-toolbar {
  display: grid;
  grid-template-columns: auto minmax(0, 1fr);
  align-items: center;
  gap: 10px;
  padding: 10px 16px;
  border-bottom: 1px solid var(--ui-border);
}

[data-plugin-id='community.code-explorer-ide'] .ce-modal-body {
  padding: 14px 16px;
  overflow-y: auto;
  display: flex;
  flex-direction: column;
  gap: 12px;
  min-height: 0;
}

[data-plugin-id='community.code-explorer-ide'] .ce-modal-grid {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 10px 12px;
}

[data-plugin-id='community.code-explorer-ide'] .ce-modal-field {
  display: flex;
  flex-direction: column;
  gap: 4px;
  min-width: 0;
}

[data-plugin-id='community.code-explorer-ide'] .ce-modal-field .ce-input {
  width: 100%;
  min-width: 0;
  box-sizing: border-box;
}

[data-plugin-id='community.code-explorer-ide'] .ce-modal-span-full {
  grid-column: 1 / -1;
}

[data-plugin-id='community.code-explorer-ide'] .ce-modal-label {
  font-size: 11px;
  font-weight: 500;
  color: var(--ui-muted-foreground);
}

[data-plugin-id='community.code-explorer-ide'] .ce-modal-switch-row {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  padding-top: 4px;
}

[data-plugin-id='community.code-explorer-ide'] .ce-modal-json-area {
  width: 100%;
  min-height: 220px;
  font-family: var(--font-mono, ui-monospace, SFMono-Regular, monospace);
  font-size: 12px;
  line-height: 1.5;
  resize: vertical;
  box-sizing: border-box;
}

[data-plugin-id='community.code-explorer-ide'] .ce-modal-notice {
  font-size: 12px;
  line-height: 1.5;
  padding: 8px 10px;
  border-radius: 6px;
  background: color-mix(in srgb, var(--ui-primary) 10%, transparent);
  color: var(--ui-foreground);
  border: 1px solid color-mix(in srgb, var(--ui-primary) 28%, transparent);
}

[data-plugin-id='community.code-explorer-ide'] .ce-modal-test-result {
  padding: 10px 12px;
  border-radius: 6px;
  border: 1px solid var(--ui-border);
  background: var(--ui-muted, rgba(128, 128, 128, 0.08));
  display: flex;
  flex-direction: column;
  gap: 6px;
  font-size: 12px;
}

[data-plugin-id='community.code-explorer-ide'] .ce-modal-test-result[data-ok='true'] {
  border-color: color-mix(in srgb, var(--ui-success) 45%, var(--ui-border));
}

[data-plugin-id='community.code-explorer-ide'] .ce-modal-test-result[data-ok='false'] {
  border-color: color-mix(in srgb, var(--ui-destructive) 45%, var(--ui-border));
}

[data-plugin-id='community.code-explorer-ide'] .ce-modal-test-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
}

[data-plugin-id='community.code-explorer-ide'] .ce-modal-test-caps {
  display: flex;
  flex-wrap: wrap;
  gap: 6px;
}

[data-plugin-id='community.code-explorer-ide'] .ce-modal-test-stderr {
  margin: 0;
  max-height: 120px;
  overflow: auto;
  font-family: var(--font-mono, ui-monospace, SFMono-Regular, monospace);
  font-size: 11px;
  line-height: 1.45;
  white-space: pre-wrap;
  word-break: break-word;
}

[data-plugin-id='community.code-explorer-ide'] .ce-modal-footer {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
  padding: 10px 16px;
  border-top: 1px solid var(--ui-border);
}

[data-plugin-id='community.code-explorer-ide'] .ce-modal-footer-right {
  display: inline-flex;
  align-items: center;
  gap: 8px;
  margin-left: auto;
}

[data-plugin-id='community.code-explorer-ide'] .ce-preset-combobox {
  position: relative;
  min-width: 0;
}

[data-plugin-id='community.code-explorer-ide'] .ce-preset-input {
  width: 100%;
  min-width: 0;
  box-sizing: border-box;
}

[data-plugin-id='community.code-explorer-ide'] .ce-preset-listbox {
  position: absolute;
  top: calc(100% + 4px);
  left: 0;
  right: 0;
  max-height: 240px;
  overflow-y: auto;
  z-index: 20;
  background: var(--ui-card, var(--ui-background));
  border: 1px solid var(--ui-border);
  border-radius: 6px;
  box-shadow: 0 10px 28px rgba(0, 0, 0, 0.2);
  padding: 4px;
}

[data-plugin-id='community.code-explorer-ide'] .ce-preset-option {
  width: 100%;
  display: flex;
  flex-direction: column;
  align-items: flex-start;
  gap: 2px;
  padding: 6px 8px;
  border: 0;
  border-radius: 4px;
  background: transparent;
  color: var(--ui-foreground);
  text-align: left;
  cursor: pointer;
}

[data-plugin-id='community.code-explorer-ide'] .ce-preset-option[data-active='true'],
[data-plugin-id='community.code-explorer-ide'] .ce-preset-option:hover {
  background: var(--ui-accent, rgba(128, 128, 128, 0.14));
}

[data-plugin-id='community.code-explorer-ide'] .ce-preset-option-name {
  font-size: 12px;
  font-weight: 500;
}

[data-plugin-id='community.code-explorer-ide'] .ce-preset-option-meta {
  font-size: 11px;
  color: var(--ui-muted-foreground);
  font-family: var(--font-mono, ui-monospace, SFMono-Regular, monospace);
}

[data-plugin-id='community.code-explorer-ide'] .ce-preset-empty {
  padding: 8px;
  font-size: 12px;
  color: var(--ui-muted-foreground);
}

[data-plugin-id='community.code-explorer-ide'] .ce-lsp-logs-list {
  display: flex;
  flex-direction: column;
  gap: 4px;
  max-height: 400px;
  overflow-y: auto;
  font-family: var(--font-mono, ui-monospace, SFMono-Regular, monospace);
  font-size: 11px;
  line-height: 1.5;
}

[data-plugin-id='community.code-explorer-ide'] .ce-lsp-log-row {
  display: grid;
  grid-template-columns: auto auto minmax(0, 1fr);
  gap: 8px;
  padding: 4px 6px;
  border-radius: 4px;
  background: var(--ui-muted, rgba(128, 128, 128, 0.06));
}

[data-plugin-id='community.code-explorer-ide'] .ce-lsp-log-time {
  color: var(--ui-muted-foreground);
  white-space: nowrap;
}

[data-plugin-id='community.code-explorer-ide'] .ce-lsp-log-source {
  color: var(--ui-primary);
  white-space: nowrap;
}

[data-plugin-id='community.code-explorer-ide'] .ce-lsp-log-msg {
  white-space: pre-wrap;
  word-break: break-word;
}

[data-plugin-id='community.code-explorer-ide'] .ce-tabular-nums {
  font-variant-numeric: tabular-nums;
}

[data-plugin-id='community.code-explorer-ide'] .ce-lang-picker {
  position: relative;
  display: inline-flex;
  align-items: center;
}

[data-plugin-id='community.code-explorer-ide'] .ce-lang-picker-trigger {
  font-family: var(--font-mono, ui-monospace, SFMono-Regular, monospace);
  text-transform: lowercase;
  white-space: nowrap;
}

[data-plugin-id='community.code-explorer-ide'] .ce-lang-picker-dot {
  width: 5px;
  height: 5px;
  border-radius: 50%;
  background: var(--ui-primary);
  display: inline-block;
}

[data-plugin-id='community.code-explorer-ide'] .ce-lang-picker-popover {
  position: absolute;
  bottom: calc(100% + 6px);
  right: 0;
  width: 220px;
  background: var(--ui-card, var(--ui-background));
  color: var(--ui-foreground);
  border: 1px solid var(--ui-border);
  border-radius: 8px;
  box-shadow: 0 12px 32px rgba(0, 0, 0, 0.24);
  padding: 6px;
  z-index: 60;
  display: flex;
  flex-direction: column;
  gap: 6px;
}

[data-plugin-id='community.code-explorer-ide'] .ce-lang-picker-search {
  width: 100%;
  min-width: 0;
  box-sizing: border-box;
}
`;var lsp_logs_picker_default=`/**
 * @file examples/plugins/code-explorer-ide/src/client/styles/lsp-logs-picker.css
 * @implementation Code Explorer IDE LSP \u65E5\u5FD7\u67E5\u770B\u5668\u4E0E\u72B6\u6001\u680F\u8BED\u8A00\u9009\u62E9\u5668\u6837\u5F0F\u3002
 * @updated 2026-12-26
 */

[data-plugin-id='community.code-explorer-ide'] .ce-lang-picker-auto {
  width: 100%;
  padding: 5px 8px;
  border: 1px dashed var(--ui-border);
  border-radius: 4px;
  background: transparent;
  color: var(--ui-primary);
  font-size: 11px;
  text-align: left;
  cursor: pointer;
}

[data-plugin-id='community.code-explorer-ide'] .ce-lang-picker-list {
  max-height: 220px;
  overflow-y: auto;
  display: flex;
  flex-direction: column;
  gap: 2px;
}

[data-plugin-id='community.code-explorer-ide'] .ce-lang-picker-option {
  width: 100%;
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding: 4px 8px;
  border: 0;
  border-radius: 4px;
  background: transparent;
  color: var(--ui-foreground);
  font-family: var(--font-mono, ui-monospace, SFMono-Regular, monospace);
  font-size: 11px;
  cursor: pointer;
}

[data-plugin-id='community.code-explorer-ide'] .ce-lang-picker-option[data-active='true'],
[data-plugin-id='community.code-explorer-ide'] .ce-lang-picker-option:hover {
  background: var(--ui-accent, rgba(128, 128, 128, 0.14));
}

@media (prefers-reduced-motion: reduce) {
  [data-plugin-id='community.code-explorer-ide'] .ce-preset-option,
  [data-plugin-id='community.code-explorer-ide'] .ce-lang-picker-option {
    transition: none;
  }
}

[data-plugin-id='community.code-explorer-ide'] .ce-lang-picker-footer {
  margin-top: 4px;
  padding-top: 6px;
  border-top: 1px solid var(--ui-border);
  display: flex;
  flex-direction: column;
  gap: 4px;
}

[data-plugin-id='community.code-explorer-ide'] .ce-lang-picker-assoc {
  width: 100%;
  padding: 5px 8px;
  border: 1px solid var(--ui-border);
  border-radius: 4px;
  background: var(--ui-muted-bg, rgba(128, 128, 128, 0.08));
  color: var(--ui-foreground);
  font-size: 11px;
  line-height: 1.35;
  text-align: left;
  cursor: pointer;
}

[data-plugin-id='community.code-explorer-ide'] .ce-lang-picker-assoc:hover:not(:disabled) {
  border-color: var(--ui-primary);
  color: var(--ui-primary);
}

[data-plugin-id='community.code-explorer-ide'] .ce-lang-picker-assoc:disabled {
  opacity: 0.6;
  cursor: not-allowed;
}

.ce-vim-toggle {
  padding: 0 6px;
  border-radius: 999px;
  border: 1px solid transparent;
  font-size: 11px;
  font-weight: 600;
  line-height: 18px;
  opacity: 0.72;
  transition:
    opacity 120ms ease,
    background-color 120ms ease,
    border-color 120ms ease,
    color 120ms ease;
}

.ce-vim-toggle:hover {
  opacity: 1;
  background: var(--ce-surface-hover, rgba(128, 128, 128, 0.12));
}

.ce-vim-toggle[data-active='true'] {
  opacity: 1;
  color: var(--ce-accent, var(--primary));
  border-color: var(--ce-accent, var(--primary));
  background: color-mix(in srgb, var(--ce-accent, var(--primary)) 12%, transparent);
}

.ce-vim-banner {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  padding: 8px 10px;
  margin-bottom: 8px;
  border-radius: 8px;
  border: 1px solid var(--ce-border, rgba(128, 128, 128, 0.25));
  background: var(--ce-surface-muted, rgba(128, 128, 128, 0.08));
  font-size: 12px;
  line-height: 1.4;
}

.ce-vim-banner-btn {
  flex-shrink: 0;
  white-space: nowrap;
  font-size: 11px;
  padding: 2px 8px;
}

.ce-vim-help-btn {
  width: 18px;
  height: 18px;
  padding: 0;
  border-radius: 999px;
  border: 1px solid var(--ce-border, rgba(128, 128, 128, 0.3));
  font-size: 11px;
  font-weight: 700;
  justify-content: center;
  opacity: 0.8;
}

.ce-vim-help-btn:hover {
  opacity: 1;
  color: var(--ce-accent, var(--primary));
  border-color: var(--ce-accent, var(--primary));
}

.ce-vim-sheet-backdrop {
  position: fixed;
  inset: 0;
  z-index: 60;
  display: flex;
  align-items: center;
  justify-content: center;
  background: rgba(0, 0, 0, 0.42);
  backdrop-filter: blur(2px);
  padding: 20px;
}

.ce-vim-sheet-modal {
  width: min(720px, 94vw);
  max-height: min(78vh, 680px);
  display: flex;
  flex-direction: column;
  border-radius: 12px;
  border: 1px solid var(--ce-border, rgba(128, 128, 128, 0.28));
  background: var(--ce-surface, var(--background));
  color: var(--ce-text, var(--foreground));
  box-shadow: 0 20px 50px rgba(0, 0, 0, 0.25);
  overflow: hidden;
}

.ce-vim-sheet-header {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  padding: 12px 16px;
  border-bottom: 1px solid var(--ce-border, rgba(128, 128, 128, 0.2));
}

.ce-vim-sheet-title-wrap {
  display: flex;
  align-items: center;
  gap: 8px;
}

.ce-vim-sheet-title {
  margin: 0;
  font-size: 14px;
  font-weight: 600;
}

.ce-vim-sheet-badge {
  font-size: 11px;
  padding: 2px 8px;
  border-radius: 999px;
  background: color-mix(in srgb, var(--ce-accent, var(--primary)) 12%, transparent);
  color: var(--ce-accent, var(--primary));
  font-weight: 500;
}

.ce-vim-sheet-header-actions {
  display: flex;
  align-items: center;
  gap: 8px;
}

.ce-vim-sheet-manage-btn {
  font-size: 11px;
  padding: 3px 8px;
}

.ce-vim-sheet-toolbar {
  display: flex;
  align-items: center;
  gap: 12px;
  padding: 10px 16px 6px;
}

.ce-vim-sheet-search-wrap {
  position: relative;
  flex: 1;
}

.ce-vim-sheet-search-icon {
  position: absolute;
  left: 10px;
  top: 50%;
  transform: translateY(-50%);
  opacity: 0.55;
  pointer-events: none;
}

.ce-vim-sheet-search {
  width: 100%;
  padding-left: 30px !important;
  font-size: 12px;
}

.ce-vim-sheet-toggle-disabled {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  font-size: 12px;
  opacity: 0.85;
  cursor: pointer;
  white-space: nowrap;
}

.ce-vim-sheet-tabs {
  display: flex;
  flex-wrap: wrap;
  gap: 6px;
  padding: 6px 16px 10px;
  border-bottom: 1px solid var(--ce-border, rgba(128, 128, 128, 0.16));
}

.ce-vim-sheet-body {
  overflow-y: auto;
  padding: 12px 16px 16px;
  display: flex;
  flex-direction: column;
  gap: 16px;
}

.ce-vim-sheet-section-title {
  margin: 0 0 8px;
  font-size: 12px;
  font-weight: 600;
  opacity: 0.72;
  letter-spacing: 0.02em;
}

.ce-vim-sheet-list {
  display: flex;
  flex-direction: column;
  gap: 6px;
}

.ce-vim-sheet-row {
  display: grid;
  grid-template-columns: minmax(150px, 190px) 1fr;
  gap: 12px;
  align-items: start;
  padding: 8px 10px;
  border-radius: 8px;
  border: 1px solid var(--ce-border, rgba(128, 128, 128, 0.16));
  background: var(--ce-surface-muted, rgba(128, 128, 128, 0.04));
}

.ce-vim-sheet-row[data-disabled='true'] {
  opacity: 0.52;
}

.ce-vim-sheet-keys {
  display: flex;
  flex-wrap: wrap;
  gap: 4px;
}

.ce-vim-kbd {
  display: inline-block;
  padding: 2px 6px;
  border-radius: 5px;
  border: 1px solid var(--ce-border, rgba(128, 128, 128, 0.35));
  background: var(--ce-surface, var(--background));
  font-family: ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace;
  font-size: 11px;
  font-weight: 600;
  line-height: 1.3;
}

.ce-vim-sheet-info {
  min-width: 0;
}

.ce-vim-sheet-row-top {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 6px;
  margin-bottom: 2px;
}

.ce-vim-sheet-row-title {
  font-size: 12.5px;
  font-weight: 600;
}

.ce-vim-sheet-mode {
  font-size: 10px;
  font-weight: 600;
  padding: 1px 5px;
  border-radius: 4px;
  background: rgba(128, 128, 128, 0.14);
}

.ce-vim-sheet-ext-tag {
  font-size: 10.5px;
  opacity: 0.65;
}

.ce-vim-sheet-row-desc {
  margin: 0;
  font-size: 11.5px;
  line-height: 1.45;
  opacity: 0.78;
}

.ce-vim-sheet-empty {
  text-align: center;
  padding: 32px 16px;
  font-size: 12.5px;
  opacity: 0.65;
}
`;var lsp_progress_default=`/**
 * @file examples/plugins/code-explorer-ide/src/client/styles/lsp-progress.css
 * @implementation Code Explorer IDE LSP \u7D22\u5F15\u4E0E\u8FDB\u5EA6\u6307\u793A\u5668\u6837\u5F0F\u3002
 * @updated 2026-12-26
 */

/* === LSP Indexing & Progress Indicator === */
@keyframes ce-lsp-spin {
  to {
    transform: rotate(360deg);
  }
}

@keyframes ce-lsp-topbar-slide {
  0% {
    transform: translateX(-100%);
  }
  100% {
    transform: translateX(350%);
  }
}

[data-plugin-id='community.code-explorer-ide'] .ce-lsp-topbar {
  position: absolute;
  top: 0;
  left: 0;
  right: 0;
  height: 2px;
  z-index: 6;
  overflow: hidden;
  pointer-events: none;
  background: color-mix(in srgb, var(--ce-accent) 12%, transparent);
}

[data-plugin-id='community.code-explorer-ide'] .ce-lsp-topbar-track {
  width: 30%;
  height: 100%;
  border-radius: 2px;
  background: var(--ce-accent);
  opacity: 0.78;
  animation: ce-lsp-topbar-slide 1.35s cubic-bezier(0.4, 0, 0.2, 1) infinite;
}

[data-plugin-id='community.code-explorer-ide'] .ce-lsp-progress {
  display: inline-flex;
  align-items: center;
  gap: 5px;
  padding: 1px 7px;
  border-radius: 999px;
  font-size: 11px;
  line-height: 1.4;
  white-space: nowrap;
  max-width: 220px;
  transition:
    opacity 180ms ease,
    background-color 180ms ease,
    color 180ms ease;
}

[data-plugin-id='community.code-explorer-ide'] .ce-lsp-progress--active {
  color: var(--ce-accent);
  background: color-mix(in srgb, var(--ce-accent) 10%, transparent);
}

[data-plugin-id='community.code-explorer-ide'] .ce-lsp-progress--ready {
  color: var(--ce-success);
  background: color-mix(in srgb, var(--ce-success) 10%, transparent);
}

[data-plugin-id='community.code-explorer-ide'] .ce-lsp-spinner {
  flex-shrink: 0;
  animation: ce-lsp-spin 0.9s linear infinite;
}

[data-plugin-id='community.code-explorer-ide'] .ce-lsp-check {
  flex-shrink: 0;
}

[data-plugin-id='community.code-explorer-ide'] .ce-lsp-progress-label {
  overflow: hidden;
  text-overflow: ellipsis;
}

[data-plugin-id='community.code-explorer-ide'] .ce-lsp-progress-pct {
  font-variant-numeric: tabular-nums;
  opacity: 0.85;
}

[data-plugin-id='community.code-explorer-ide'] .ce-lsp-progress-extra {
  font-size: 10px;
  font-weight: 600;
  padding: 0 4px;
  border-radius: 999px;
  background: color-mix(in srgb, var(--ce-accent) 16%, transparent);
}

@media (prefers-reduced-motion: reduce) {
  [data-plugin-id='community.code-explorer-ide'] .ce-lsp-spinner,
  [data-plugin-id='community.code-explorer-ide'] .ce-lsp-topbar-track {
    animation: none;
  }
}
`;var timeline_default=`/**
 * @file examples/plugins/code-explorer-ide/src/client/styles/timeline.css
 * @implementation Code Explorer IDE \u65F6\u95F4\u7EBF\uFF08Timeline\uFF09\u9762\u677F\u4E0E\u63D0\u4EA4\u5DEE\u5F02\u6837\u5F0F\u3002
 * @updated 2026-12-26
 */

/* \u2500\u2500 VS Code-style Timeline Panel \u2500\u2500 */
[data-plugin-id='community.code-explorer-ide'] .ce-timeline-section {
  position: relative;
  display: flex;
  flex-direction: column;
  flex-shrink: 0;
  border-top: 1px solid var(--ce-border);
  background: var(--ce-bg);
}

[data-plugin-id='community.code-explorer-ide'] .ce-timeline-resizer {
  position: absolute;
  top: -3px;
  left: 0;
  right: 0;
  height: 6px;
  cursor: row-resize;
  z-index: 4;
  outline: none;
}

[data-plugin-id='community.code-explorer-ide'] .ce-timeline-resizer::after {
  content: '';
  position: absolute;
  top: 2px;
  left: 0;
  right: 0;
  height: 2px;
  background: transparent;
  transition: background 120ms ease;
}

[data-plugin-id='community.code-explorer-ide'] .ce-timeline-resizer:hover::after,
[data-plugin-id='community.code-explorer-ide'] .ce-timeline-resizer:focus-visible::after,
[data-plugin-id='community.code-explorer-ide'] .ce-timeline-resizer[data-resizing='true']::after {
  background: var(--ce-primary);
}

[data-plugin-id='community.code-explorer-ide'] .ce-timeline-header-row {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 4px;
  height: 28px;
  padding: 0 8px 0 6px;
  user-select: none;
}

[data-plugin-id='community.code-explorer-ide'] .ce-timeline-header-row:hover {
  background: var(--ce-muted);
}

[data-plugin-id='community.code-explorer-ide'] .ce-timeline-header-toggle {
  display: inline-flex;
  align-items: center;
  gap: 5px;
  min-width: 0;
  flex: 1 1 auto;
  height: 100%;
  border: 0;
  background: transparent;
  color: var(--ce-fg);
  font-size: 11px;
  font-weight: 600;
  letter-spacing: 0.02em;
  cursor: pointer;
  padding: 0;
  text-align: left;
}

[data-plugin-id='community.code-explorer-ide'] .ce-timeline-title {
  flex-shrink: 0;
}

[data-plugin-id='community.code-explorer-ide'] .ce-timeline-scope-tag {
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  font-weight: 400;
  font-size: 11px;
  color: var(--ce-muted-fg);
}

[data-plugin-id='community.code-explorer-ide'] .ce-timeline-header-actions {
  display: inline-flex;
  align-items: center;
  gap: 2px;
  flex-shrink: 0;
}

[data-plugin-id='community.code-explorer-ide'] .ce-timeline-action-btn {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 20px;
  height: 20px;
  border: 0;
  border-radius: var(--ce-radius);
  background: transparent;
  color: var(--ce-muted-fg);
  cursor: pointer;
  padding: 0;
}

[data-plugin-id='community.code-explorer-ide'] .ce-timeline-action-btn:hover {
  background: var(--ce-border);
  color: var(--ce-fg);
}

[data-plugin-id='community.code-explorer-ide'] .ce-timeline-action-btn[data-active='true'] {
  color: var(--ce-primary);
}

[data-plugin-id='community.code-explorer-ide'] .ce-timeline-count {
  min-width: 18px;
  height: 16px;
  padding: 0 5px;
  border-radius: 999px;
  background: var(--ce-muted);
  color: var(--ce-muted-fg);
  font-size: 10px;
  font-weight: 600;
  display: inline-flex;
  align-items: center;
  justify-content: center;
}

[data-plugin-id='community.code-explorer-ide'] .ce-timeline-body {
  display: flex;
  flex-direction: column;
  min-height: 80px;
  overflow: hidden;
  border-top: 1px solid var(--ce-border);
}

[data-plugin-id='community.code-explorer-ide'] .ce-timeline-list {
  flex: 1 1 0;
  overflow-y: auto;
  padding: 3px 4px;
  display: flex;
  flex-direction: column;
  gap: 1px;
}

[data-plugin-id='community.code-explorer-ide'] .ce-timeline-item {
  display: flex;
  align-items: center;
  gap: 6px;
  width: 100%;
  min-height: 24px;
  padding: 2px 6px;
  border: 0;
  border-radius: var(--ce-radius);
  background: transparent;
  color: var(--ce-fg);
  font-size: 12px;
  text-align: left;
  cursor: pointer;
}

[data-plugin-id='community.code-explorer-ide'] .ce-timeline-item:hover {
  background: var(--ce-muted);
}

[data-plugin-id='community.code-explorer-ide'] .ce-timeline-item[data-active='true'] {
  background: var(--ce-muted);
}

[data-plugin-id='community.code-explorer-ide'] .ce-timeline-commit-icon {
  flex-shrink: 0;
  color: var(--ce-muted-fg);
}

[data-plugin-id='community.code-explorer-ide']
  .ce-timeline-item[data-active='true']
  .ce-timeline-commit-icon {
  color: var(--ce-primary);
}

[data-plugin-id='community.code-explorer-ide'] .ce-timeline-summary {
  flex: 1 1 0;
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

[data-plugin-id='community.code-explorer-ide'] .ce-timeline-meta {
  flex-shrink: 0;
  font-size: 11px;
  color: var(--ce-muted-fg);
  font-variant-numeric: tabular-nums;
}

[data-plugin-id='community.code-explorer-ide'] .ce-timeline-empty {
  padding: 12px 10px;
  font-size: 11px;
  color: var(--ce-muted-fg);
  text-align: center;
}

[data-plugin-id='community.code-explorer-ide'] .ce-timeline-empty--error {
  color: var(--ce-destructive);
}

[data-plugin-id='community.code-explorer-ide'] .ce-timeline-load-more {
  margin: 4px 6px 2px;
  height: 24px;
  border: 1px solid var(--ce-border);
  border-radius: var(--ce-radius);
  background: transparent;
  color: var(--ce-muted-fg);
  font-size: 11px;
  cursor: pointer;
}

[data-plugin-id='community.code-explorer-ide'] .ce-timeline-load-more:hover:not(:disabled) {
  background: var(--ce-muted);
  color: var(--ce-fg);
}

[data-plugin-id='community.code-explorer-ide'] .ce-timeline-diff-oid {
  font-family: var(--ce-font-mono);
  font-size: 11px;
  padding: 1px 6px;
  border-radius: var(--ce-radius);
  background: var(--ce-muted);
  color: var(--ce-primary);
  flex-shrink: 0;
}

[data-plugin-id='community.code-explorer-ide'] .ce-timeline-diff-scope {
  font-size: 11px;
  color: var(--ce-muted-fg);
  padding: 1px 6px;
  border-radius: 999px;
  background: var(--ce-muted);
  flex-shrink: 0;
}

[data-plugin-id='community.code-explorer-ide'] .ce-timeline-diff-meta-bar {
  display: flex;
  align-items: center;
  gap: 8px;
  padding: 6px 14px;
  font-size: 11px;
  color: var(--ce-muted-fg);
  border-bottom: 1px solid var(--ce-border);
  background: var(--ce-bg);
}

[data-plugin-id='community.code-explorer-ide'] .ce-timeline-diff-mode-pill {
  padding: 1px 6px;
  border-radius: 999px;
  background: var(--ce-muted);
  color: var(--ce-primary);
  font-weight: 500;
}

[data-plugin-id='community.code-explorer-ide'] .ce-timeline-diff-files {
  display: flex;
  flex-direction: column;
  gap: 8px;
  padding: 10px 12px;
}

[data-plugin-id='community.code-explorer-ide'] .ce-timeline-diff-file-card {
  border: 1px solid var(--ce-border);
  border-radius: var(--ce-radius);
  overflow: hidden;
  background: var(--ce-bg);
}

[data-plugin-id='community.code-explorer-ide'] .ce-timeline-diff-file-header {
  display: flex;
  align-items: center;
  gap: 6px;
  padding: 4px 8px;
  background: var(--ce-muted);
}

[data-plugin-id='community.code-explorer-ide'] .ce-timeline-diff-file-toggle {
  flex: 1 1 0;
  min-width: 0;
  display: flex;
  align-items: center;
  gap: 6px;
  border: 0;
  background: transparent;
  color: var(--ce-fg);
  font-size: 12px;
  cursor: pointer;
  padding: 2px 0;
  text-align: left;
}

[data-plugin-id='community.code-explorer-ide'] .ce-timeline-diff-file-name {
  font-weight: 600;
  flex-shrink: 0;
}

[data-plugin-id='community.code-explorer-ide'] .ce-timeline-diff-file-path {
  flex: 1 1 0;
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  font-size: 11px;
  color: var(--ce-muted-fg);
}

[data-plugin-id='community.code-explorer-ide'] .ce-timeline-diff-file-status {
  font-family: var(--ce-font-mono);
  font-size: 10px;
  font-weight: 600;
  padding: 0 5px;
  border-radius: 3px;
  background: var(--ce-bg);
  color: var(--ce-muted-fg);
  flex-shrink: 0;
}

[data-plugin-id='community.code-explorer-ide'] .ce-timeline-diff-file-body {
  border-top: 1px solid var(--ce-border);
}

@keyframes ce-spin {
  from {
    transform: rotate(0deg);
  }
  to {
    transform: rotate(360deg);
  }
}

[data-plugin-id='community.code-explorer-ide'] .ce-spin {
  animation: ce-spin 900ms linear infinite;
}
`;var split_groups_default=`/**
 * @file examples/plugins/code-explorer-ide/src/client/styles/split-groups.css
 * @implementation Code Explorer IDE \u5206\u5C4F\u7F16\u8F91\u5668\u7EC4\u4E0E\u5D4C\u5957\u7A97\u683C\u5E03\u5C40\u6837\u5F0F\u3002
 * @updated 2026-12-26
 */

/* \u2500\u2500 Split Editor Groups (Horizontal & Vertical Nested Panes) \u2500\u2500 */
.ce-surface--split {
  display: flex;
  flex-direction: column;
  min-height: 0;
  min-width: 0;
  height: 100%;
}

.ce-split-grid-root {
  flex: 1 1 auto;
  min-height: 0;
  min-width: 0;
  display: flex;
  flex-direction: column;
  overflow: hidden;
}

.ce-split-grid-group {
  flex: 1 1 auto;
  min-height: 0;
  min-width: 0;
}

.ce-split-fallback {
  flex: 1 1 auto;
  min-height: 0;
  min-width: 0;
  display: flex;
  gap: 1px;
  background: var(--ui-border);
}

.ce-split-fallback--row {
  flex-direction: row;
}

.ce-split-fallback--col {
  flex-direction: column;
}

.ce-split-fallback-cell {
  min-height: 0;
  min-width: 0;
  display: flex;
  flex-direction: column;
  background: var(--ui-background);
}

.ce-split-pane {
  flex: 1 1 auto;
  min-height: 0;
  min-width: 0;
  display: flex;
  flex-direction: column;
  background: var(--ui-background);
  position: relative;
  overflow: hidden;
}

.ce-split-pane[data-active-group='true'] > .ce-editor-tabs-bar {
  box-shadow: inset 0 2px 0 0 var(--ui-primary);
}

.ce-split-pane[data-active-group='false'] > .ce-editor-tabs-bar {
  opacity: 0.86;
}

.ce-split-pane-header {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  padding: 3px 10px;
  min-height: 26px;
  border-bottom: 1px solid var(--ui-border);
  background: var(--ui-surface, var(--ui-background));
  font-size: 11px;
  color: var(--ui-muted-foreground);
}

.ce-split-pane-path {
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  font-family: var(--font-mono, ui-monospace, SFMono-Regular, monospace);
}

.ce-split-pane-actions {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  flex-shrink: 0;
}

.ce-split-save-btn {
  padding: 2px 7px;
  font-size: 11px;
  height: 20px;
}

.ce-split-actions {
  display: inline-flex;
  align-items: center;
  gap: 2px;
  padding: 0 4px;
  flex-shrink: 0;
  border-left: 1px solid var(--ui-border);
}

.ce-split-action-btn {
  width: 24px;
  height: 24px;
}

.ce-tab-drop-target {
  outline: 1px dashed var(--ui-primary);
  outline-offset: -2px;
  background: color-mix(in srgb, var(--ui-primary) 8%, transparent);
}

.ce-editor-tab-wrap--drop-before {
  box-shadow: inset 2px 0 0 0 var(--ui-primary);
}

.ce-banner {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  padding: 6px 12px;
  font-size: 12px;
  line-height: 1.4;
  color: var(--ce-fg);
  border-bottom: 1px solid var(--ce-border);
  background: var(--ce-card);
  flex-shrink: 0;
}

.ce-banner--warning {
  background: color-mix(in srgb, var(--ce-warning) 12%, var(--ce-card));
  border-bottom-color: color-mix(in srgb, var(--ce-warning) 32%, var(--ce-border));
}

.ce-banner-actions {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  flex-shrink: 0;
}
`;var ast_rules_modal_default=`/**
 * @file examples/plugins/code-explorer-ide/src/client/styles/ast-rules-modal.css
 * @implementation AST \u89C4\u5219\u76EE\u5F55\u3001\u4E00\u4F53\u5316\u9876\u680F\u3001\u5E95\u90E8\u951A\u5B9A\u64CD\u4F5C\u680F\u4E0E\u5DE6\u53F3\u53CC\u680F Before/After \u9020\u89C4\u5219\u5DE5\u4F5C\u533A\u6837\u5F0F\uFF08\u7EAF\u8BED\u4E49\u4E3B\u9898\u4EE4\u724C\uFF0C\u96F6\u786C\u7F16\u7801 Hex \u8272\u503C\uFF09\u3002
 * @updated 2026-12-27T12:56:00-08:00
 */

[data-plugin-id='community.code-explorer-ide'] .ce-modal-dialog--ast-rules {
  width: min(1080px, calc(100vw - 32px));
  height: min(86vh, 780px);
  max-height: min(88vh, 800px);
}

[data-plugin-id='community.code-explorer-ide'] .ce-modal-dialog--ast-rules > .ce-modal-body {
  flex: 1 1 0;
  min-height: 0;
}

[data-plugin-id='community.code-explorer-ide'] .ce-modal-body--split {
  overflow: hidden;
  display: flex;
  flex-direction: column;
  padding: 0;
}

/* Unified Header with Segmented Tabs */
[data-plugin-id='community.code-explorer-ide'] .ce-ast-header {
  display: grid;
  grid-template-columns: minmax(0, 1fr) auto minmax(0, 1fr);
  align-items: center;
  gap: 12px;
  padding: 10px 14px;
  flex-shrink: 0;
}

[data-plugin-id='community.code-explorer-ide'] .ce-ast-header-tabs {
  display: inline-flex;
  align-items: center;
  gap: 2px;
  padding: 3px;
  border-radius: 7px;
  border: 1px solid var(--ui-border);
  background: var(--ui-muted);
}

[data-plugin-id='community.code-explorer-ide'] .ce-ast-header-tab {
  display: inline-flex;
  align-items: center;
  gap: 5px;
  height: 26px;
  padding: 0 11px;
  border-radius: 5px;
  border: 1px solid transparent;
  background: transparent;
  color: var(--ui-muted-foreground);
  font-size: 12px;
  font-weight: 500;
  cursor: pointer;
  white-space: nowrap;
  transition:
    background-color 120ms ease,
    color 120ms ease,
    border-color 120ms ease;
}

[data-plugin-id='community.code-explorer-ide'] .ce-ast-header-tab:hover {
  color: var(--ui-foreground);
}

[data-plugin-id='community.code-explorer-ide'] .ce-ast-header-tab[data-active='true'] {
  background: var(--ui-card, var(--ui-background));
  color: var(--ui-foreground);
  border-color: var(--ui-border);
  font-weight: 600;
}

[data-plugin-id='community.code-explorer-ide'] .ce-ast-header-actions {
  display: inline-flex;
  align-items: center;
  justify-content: flex-end;
  gap: 4px;
}

[data-plugin-id='community.code-explorer-ide'] .ce-ast-tab-count {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  min-width: 16px;
  height: 16px;
  padding: 0 4px;
  border-radius: 999px;
  background: var(--ui-muted);
  color: var(--ui-muted-foreground);
  font-family: var(--ce-font-mono);
  font-size: 10px;
  font-weight: 600;
}

[data-plugin-id='community.code-explorer-ide'] .ce-ast-footer {
  flex-shrink: 0;
  padding: 10px 16px;
}

[data-plugin-id='community.code-explorer-ide'] .ce-ast-footer-primary {
  display: inline-flex;
  align-items: center;
  gap: 8px;
}

[data-plugin-id='community.code-explorer-ide'] .ce-ast-kbd {
  padding: 2px 6px;
  border-radius: 4px;
  border: 1px solid var(--ui-border);
  background: var(--ui-muted);
  color: var(--ui-muted-foreground);
  font-family: var(--ce-font-mono);
  font-size: 10px;
  line-height: 1.4;
}

/* Tab 1: Search & Filter Toolbar */
[data-plugin-id='community.code-explorer-ide'] .ce-ast-toolbar {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 8px;
  padding-bottom: 4px;
}

[data-plugin-id='community.code-explorer-ide'] .ce-ast-search-wrap {
  position: relative;
  flex: 1 1 220px;
  min-width: 180px;
}

[data-plugin-id='community.code-explorer-ide'] .ce-ast-search-icon {
  position: absolute;
  left: 9px;
  top: 50%;
  transform: translateY(-50%);
  color: var(--ui-muted-foreground);
  pointer-events: none;
}

[data-plugin-id='community.code-explorer-ide'] .ce-ast-search-input {
  width: 100%;
  padding-left: 28px;
  box-sizing: border-box;
}

[data-plugin-id='community.code-explorer-ide'] .ce-ast-count {
  font-family: var(--ce-font-mono);
  font-size: 11px;
  color: var(--ui-muted-foreground);
  margin-left: auto;
  white-space: nowrap;
}

[data-plugin-id='community.code-explorer-ide'] .ce-ast-footer-hint {
  font-size: 11px;
  color: var(--ui-muted-foreground);
  line-height: 1.4;
}

/* Tab 1: Compact Rule Cards */
[data-plugin-id='community.code-explorer-ide'] .ce-ast-rules-list {
  display: flex;
  flex-direction: column;
  gap: 6px;
}

[data-plugin-id='community.code-explorer-ide'] .ce-ast-rule-card {
  display: flex;
  flex-direction: column;
  gap: 6px;
  padding: 9px 12px;
  border-radius: 7px;
  border: 1px solid var(--ui-border);
  background: var(--ui-card, var(--ui-background));
  transition: border-color 120ms ease;
}

[data-plugin-id='community.code-explorer-ide'] .ce-ast-rule-card[data-expanded='true'] {
  border-color: color-mix(in srgb, var(--ui-primary) 42%, var(--ui-border));
}

[data-plugin-id='community.code-explorer-ide'] .ce-ast-rule-card[data-enabled='false'] {
  opacity: 0.68;
}

[data-plugin-id='community.code-explorer-ide'] .ce-ast-rule-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
}

[data-plugin-id='community.code-explorer-ide'] .ce-ast-rule-meta {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 6px;
  min-width: 0;
}

[data-plugin-id='community.code-explorer-ide'] .ce-ast-rule-id {
  font-family: var(--ce-font-mono);
  font-size: 12px;
  font-weight: 600;
  color: var(--ui-foreground);
}

[data-plugin-id='community.code-explorer-ide'] .ce-ast-rule-body-row {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
}

[data-plugin-id='community.code-explorer-ide'] .ce-ast-rule-msg {
  margin: 0;
  font-size: 12px;
  line-height: 1.45;
  color: var(--ui-muted-foreground);
  min-width: 0;
  flex: 1 1 auto;
}

[data-plugin-id='community.code-explorer-ide'] .ce-ast-rule-actions {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  flex-shrink: 0;
}

[data-plugin-id='community.code-explorer-ide'] .ce-ast-inline-btn {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  padding: 3px 8px;
  border-radius: 5px;
  border: 1px solid var(--ui-border);
  background: var(--ui-background);
  color: var(--ui-muted-foreground);
  font-size: 11px;
  line-height: 1.4;
  cursor: pointer;
  white-space: nowrap;
}

[data-plugin-id='community.code-explorer-ide'] .ce-ast-inline-btn:hover {
  color: var(--ui-foreground);
  background: var(--ui-muted);
}

[data-plugin-id='community.code-explorer-ide'] .ce-ast-inline-btn:focus-visible,
[data-plugin-id='community.code-explorer-ide'] .ce-ast-pill:focus-visible,
[data-plugin-id='community.code-explorer-ide'] .ce-ast-seg-btn:focus-visible,
[data-plugin-id='community.code-explorer-ide'] .ce-ast-header-tab:focus-visible,
[data-plugin-id='community.code-explorer-ide'] .ce-ast-example-tab:focus-visible {
  outline: 2px solid var(--ui-ring, var(--ui-primary));
  outline-offset: 1px;
}

[data-plugin-id='community.code-explorer-ide'] .ce-ast-detail-meta {
  display: flex;
  align-items: baseline;
  justify-content: space-between;
  flex-wrap: wrap;
  gap: 8px;
}

[data-plugin-id='community.code-explorer-ide'] .ce-ast-rule-source {
  font-family: var(--ce-font-mono);
  font-size: 10px;
  color: var(--ui-muted-foreground);
  margin-left: auto;
}

[data-plugin-id='community.code-explorer-ide'] .ce-ast-note-row {
  display: grid;
  grid-template-columns: minmax(0, 1fr) auto;
  gap: 8px;
  align-items: center;
}

/* Badges */
[data-plugin-id='community.code-explorer-ide'] .ce-ast-badge {
  display: inline-flex;
  align-items: center;
  gap: 3px;
  padding: 1px 6px;
  border-radius: 4px;
  font-size: 10px;
  font-weight: 550;
  line-height: 1.5;
  border: 1px solid var(--ui-border);
  background: var(--ui-muted);
  color: var(--ui-muted-foreground);
  white-space: nowrap;
}

[data-plugin-id='community.code-explorer-ide'] .ce-ast-badge--zero {
  background: color-mix(in srgb, var(--ui-success) 12%, transparent);
  color: var(--ui-success);
  border-color: color-mix(in srgb, var(--ui-success) 32%, transparent);
}

[data-plugin-id='community.code-explorer-ide'] .ce-ast-badge--ai {
  background: color-mix(in srgb, var(--ui-primary) 12%, transparent);
  color: var(--ui-primary);
  border-color: color-mix(in srgb, var(--ui-primary) 32%, transparent);
}

[data-plugin-id='community.code-explorer-ide'] .ce-ast-badge--error {
  background: color-mix(in srgb, var(--ui-destructive) 12%, transparent);
  color: var(--ui-destructive);
  border-color: color-mix(in srgb, var(--ui-destructive) 32%, transparent);
}

[data-plugin-id='community.code-explorer-ide'] .ce-ast-badge--warning {
  background: color-mix(in srgb, var(--ui-warning) 14%, transparent);
  color: var(--ui-warning);
  border-color: color-mix(in srgb, var(--ui-warning) 36%, transparent);
}

[data-plugin-id='community.code-explorer-ide'] .ce-ast-badge--note {
  max-width: 220px;
}

[data-plugin-id='community.code-explorer-ide'] .ce-ast-note-chip-text {
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

/* Tab 1: Expanded Example Panel */
[data-plugin-id='community.code-explorer-ide'] .ce-ast-example-panel {
  display: flex;
  flex-direction: column;
  gap: 8px;
  padding: 10px 12px;
  border-radius: 6px;
  border: 1px solid var(--ui-border);
  background: var(--ui-muted);
}

[data-plugin-id='community.code-explorer-ide'] .ce-ast-rule-note {
  margin: 0;
  font-size: 11px;
  line-height: 1.5;
  color: var(--ui-foreground);
  flex: 1 1 260px;
}

[data-plugin-id='community.code-explorer-ide'] .ce-ast-examples-grid {
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(280px, 1fr));
  gap: 8px;
}

[data-plugin-id='community.code-explorer-ide'] .ce-ast-example-box {
  display: flex;
  flex-direction: column;
  gap: 6px;
  padding: 8px 9px;
  border-radius: 6px;
  border: 1px solid var(--ui-border);
  background: var(--ui-background);
  min-width: 0;
}

[data-plugin-id='community.code-explorer-ide'] .ce-ast-example-box--invalid {
  border-color: color-mix(in srgb, var(--ui-destructive) 36%, var(--ui-border));
  background: color-mix(in srgb, var(--ui-destructive) 5%, var(--ui-background));
}

[data-plugin-id='community.code-explorer-ide'] .ce-ast-example-box--valid {
  border-color: color-mix(in srgb, var(--ui-success) 36%, var(--ui-border));
  background: color-mix(in srgb, var(--ui-success) 5%, var(--ui-background));
}

[data-plugin-id='community.code-explorer-ide'] .ce-ast-example-title {
  font-size: 10px;
  font-weight: 600;
  letter-spacing: 0.02em;
}

[data-plugin-id='community.code-explorer-ide'] .ce-ast-example-box--invalid .ce-ast-example-title {
  color: var(--ui-destructive);
}

[data-plugin-id='community.code-explorer-ide'] .ce-ast-example-box--valid .ce-ast-example-title {
  color: var(--ui-success);
}

[data-plugin-id='community.code-explorer-ide'] .ce-ast-example-list {
  display: flex;
  flex-direction: column;
  gap: 5px;
}

/* Tab 2: Master-Detail Split Workspace */
[data-plugin-id='community.code-explorer-ide'] .ce-ast-builder-split {
  display: grid;
  grid-template-columns: minmax(0, 1.06fr) minmax(0, 0.94fr);
  flex: 1 1 0;
  min-height: 0;
  overflow: hidden;
}

[data-plugin-id='community.code-explorer-ide'] .ce-ast-builder-editor {
  display: flex;
  flex-direction: column;
  gap: 10px;
  padding: 14px 16px;
  overflow-y: auto;
  border-right: 1px solid var(--ui-border);
  min-width: 0;
}

[data-plugin-id='community.code-explorer-ide'] .ce-ast-builder-preview-pane {
  display: flex;
  flex-direction: column;
  gap: 10px;
  padding: 14px 16px;
  overflow-y: auto;
  background: color-mix(in srgb, var(--ui-muted) 42%, var(--ui-background));
  min-width: 0;
}

[data-plugin-id='community.code-explorer-ide'] .ce-ast-meta-grid {
  display: grid;
  grid-template-columns: minmax(0, 1fr) auto;
  gap: 10px;
  align-items: end;
}

[data-plugin-id='community.code-explorer-ide'] .ce-ast-mono-input {
  font-family: var(--ce-font-mono);
  font-size: 12px;
}

[data-plugin-id='community.code-explorer-ide'] .ce-ast-field-label-row {
  display: flex;
  align-items: baseline;
  justify-content: space-between;
  gap: 8px;
}

[data-plugin-id='community.code-explorer-ide'] .ce-ast-field-hint {
  font-family: var(--ce-font-mono);
  font-size: 10px;
  color: var(--ui-muted-foreground);
}

/* Compact Segmented Controls (Single-Row Language & Severity) */
[data-plugin-id='community.code-explorer-ide'] .ce-ast-segmented {
  display: inline-flex;
  align-items: center;
  padding: 2px;
  border-radius: 6px;
  border: 1px solid var(--ui-border);
  background: var(--ui-muted);
  gap: 2px;
}

[data-plugin-id='community.code-explorer-ide'] .ce-ast-segmented--langs {
  display: grid;
  grid-template-columns: repeat(6, minmax(0, 1fr));
  width: 100%;
  box-sizing: border-box;
}

[data-plugin-id='community.code-explorer-ide'] .ce-ast-seg-btn {
  height: 24px;
  padding: 0 9px;
  border-radius: 4px;
  border: 1px solid transparent;
  background: transparent;
  color: var(--ui-muted-foreground);
  font-family: var(--ce-font-mono);
  font-size: 11px;
  font-weight: 500;
  cursor: pointer;
  white-space: nowrap;
}

[data-plugin-id='community.code-explorer-ide'] .ce-ast-seg-btn:hover {
  color: var(--ui-foreground);
}

[data-plugin-id='community.code-explorer-ide'] .ce-ast-seg-btn[data-active='true'] {
  background: var(--ui-card, var(--ui-background));
  color: var(--ui-primary);
  border-color: var(--ui-border);
  font-weight: 600;
}

[data-plugin-id='community.code-explorer-ide']
  .ce-ast-seg-btn[data-active='true'][data-tone='error'] {
  color: var(--ui-destructive);
}

[data-plugin-id='community.code-explorer-ide']
  .ce-ast-seg-btn[data-active='true'][data-tone='warning'] {
  color: var(--ui-warning);
}

/* Tab 1 Filter Pills */
[data-plugin-id='community.code-explorer-ide'] .ce-ast-pills {
  display: flex;
  flex-wrap: wrap;
  gap: 4px;
}

[data-plugin-id='community.code-explorer-ide'] .ce-ast-pill {
  height: 25px;
  padding: 0 9px;
  border-radius: 5px;
  border: 1px solid var(--ui-border);
  background: var(--ui-background);
  color: var(--ui-muted-foreground);
  font-family: var(--ce-font-mono);
  font-size: 11px;
  font-weight: 500;
  cursor: pointer;
}

[data-plugin-id='community.code-explorer-ide'] .ce-ast-pill[data-active='true'] {
  background: color-mix(in srgb, var(--ui-primary) 14%, transparent);
  color: var(--ui-primary);
  border-color: color-mix(in srgb, var(--ui-primary) 46%, transparent);
  font-weight: 600;
}

/* Tab 2: Tabbed Test Examples Section */
[data-plugin-id='community.code-explorer-ide'] .ce-ast-examples-box {
  display: flex;
  flex-direction: column;
  gap: 6px;
}

[data-plugin-id='community.code-explorer-ide'] .ce-ast-examples-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
}

[data-plugin-id='community.code-explorer-ide'] .ce-ast-example-tabs {
  display: inline-flex;
  align-items: center;
  gap: 4px;
}

[data-plugin-id='community.code-explorer-ide'] .ce-ast-example-tab {
  display: inline-flex;
  align-items: center;
  gap: 5px;
  height: 25px;
  padding: 0 9px;
  border-radius: 5px;
  border: 1px solid var(--ui-border);
  background: var(--ui-background);
  color: var(--ui-muted-foreground);
  font-size: 11px;
  font-weight: 500;
  cursor: pointer;
}

[data-plugin-id='community.code-explorer-ide'] .ce-ast-example-tab[data-active='true'] {
  background: var(--ui-card, var(--ui-background));
  color: var(--ui-foreground);
  border-color: color-mix(in srgb, var(--ui-primary) 48%, var(--ui-border));
  font-weight: 600;
}

[data-plugin-id='community.code-explorer-ide'] .ce-ast-dot {
  width: 6px;
  height: 6px;
  border-radius: 999px;
  flex-shrink: 0;
}

[data-plugin-id='community.code-explorer-ide'] .ce-ast-dot--invalid {
  background: var(--ui-destructive);
}

[data-plugin-id='community.code-explorer-ide'] .ce-ast-dot--valid {
  background: var(--ui-success);
}
`;var ast_codeblock_default=`/**
 * @file examples/plugins/code-explorer-ide/src/client/styles/ast-codeblock.css
 * @implementation AST \u89C4\u5219\u8BED\u6CD5\u9AD8\u4EAE\u4EE3\u7801\u5757\u4E0E\u53EF\u7F16\u8F91\u4EE3\u7801\u8F93\u5165\u6846\u6837\u5F0F\uFF08\u4F7F\u7528 CSS light-dark \u4E0E --ui-syntax-* \u8BED\u4E49\u4EE4\u724C\uFF0C\u4EAE\u6697\u53CC\u4E3B\u9898\u9AD8\u5BF9\u6BD4\u5EA6\u4E14\u96F6\u786C\u7F16\u7801 Hex \u8272\u503C\uFF09\u3002
 * @updated 2026-12-27T13:18:00-08:00
 */

/* Vibrant Dual-Theme Syntax Palette (Zero Hardcoded Hex) */
[data-plugin-id='community.code-explorer-ide'] .ce-ast-codeblock,
[data-plugin-id='community.code-explorer-ide'] .ce-ast-editor-shell {
  --ce-syn-keyword: var(--ui-syntax-keyword, light-dark(hsl(265 65% 46%), hsl(270 90% 76%)));
  --ce-syn-key: var(--ui-syntax-key, light-dark(hsl(214 82% 36%), hsl(208 92% 72%)));
  --ce-syn-string: var(--ui-syntax-string, light-dark(hsl(154 72% 28%), hsl(136 62% 68%)));
  --ce-syn-number: var(--ui-syntax-number, light-dark(hsl(24 88% 38%), hsl(30 92% 68%)));
  --ce-syn-func: var(--ui-syntax-func, light-dark(hsl(236 68% 46%), hsl(232 90% 78%)));
  --ce-syn-tag: var(--ui-syntax-tag, light-dark(hsl(352 72% 44%), hsl(4 88% 72%)));
  --ce-syn-metavar: var(--ui-syntax-metavar, light-dark(hsl(22 86% 36%), hsl(42 96% 64%)));
  --ce-syn-comment: var(--ui-muted-foreground);
}

/* Read-only Syntax-Highlighted Code Block */
[data-plugin-id='community.code-explorer-ide'] .ce-ast-codeblock {
  margin: 0;
  padding: 8px 10px;
  border-radius: 6px;
  border: 1px solid var(--ui-border);
  background: var(--ui-card, var(--ui-background));
  color: var(--ui-foreground);
  font-family: var(--ce-font-mono);
  font-size: 11.5px;
  line-height: 1.55;
  overflow-x: auto;
  white-space: pre;
}

[data-plugin-id='community.code-explorer-ide'] .ce-ast-codeblock-line {
  display: flex;
  align-items: baseline;
  min-height: 1.55em;
}

[data-plugin-id='community.code-explorer-ide'] .ce-ast-codeblock-ln {
  flex: 0 0 26px;
  padding-right: 10px;
  text-align: right;
  color: var(--ui-muted-foreground);
  opacity: 0.55;
  user-select: none;
  font-variant-numeric: tabular-nums;
}

[data-plugin-id='community.code-explorer-ide'] .ce-ast-codeblock-content {
  flex: 1 1 auto;
  white-space: pre-wrap;
  word-break: break-word;
}

/* Editable Syntax-Highlighted Code Input */
[data-plugin-id='community.code-explorer-ide'] .ce-ast-editor-shell {
  position: relative;
  display: grid;
  width: 100%;
  border-radius: 6px;
  border: 1px solid var(--ui-border);
  background: var(--ui-card, var(--ui-background));
  overflow: hidden;
  transition:
    border-color 120ms ease,
    box-shadow 120ms ease;
}

[data-plugin-id='community.code-explorer-ide'] .ce-ast-editor-shell:focus-within {
  border-color: var(--ui-ring, var(--ui-primary));
  box-shadow: 0 0 0 2px color-mix(in srgb, var(--ui-ring, var(--ui-primary)) 18%, transparent);
}

[data-plugin-id='community.code-explorer-ide'] .ce-ast-editor-highlight,
[data-plugin-id='community.code-explorer-ide'] .ce-ast-editor-input {
  grid-area: 1 / 1;
  margin: 0;
  padding: 8px 10px;
  font-family: var(--ce-font-mono);
  font-size: 12px;
  line-height: 1.55;
  tab-size: 2;
  white-space: pre-wrap;
  word-break: break-word;
  overflow: auto;
  box-sizing: border-box;
  width: 100%;
  height: 100%;
}

[data-plugin-id='community.code-explorer-ide'] .ce-ast-editor-highlight {
  pointer-events: none;
  color: var(--ui-foreground);
  user-select: none;
  overflow: hidden;
}

/* Keep identical glyph advance widths between highlight <pre> and transparent <textarea> */
[data-plugin-id='community.code-explorer-ide'] .ce-ast-editor-highlight .ce-tok {
  font-weight: inherit;
  font-style: inherit;
  padding: 0;
}

[data-plugin-id='community.code-explorer-ide'] .ce-ast-editor-placeholder {
  color: var(--ui-muted-foreground);
  opacity: 0.65;
}

[data-plugin-id='community.code-explorer-ide'] .ce-ast-editor-input {
  border: none;
  outline: none;
  resize: none;
  background: transparent;
  color: transparent;
  caret-color: var(--ui-foreground);
  -webkit-text-fill-color: transparent;
}

[data-plugin-id='community.code-explorer-ide'] .ce-ast-editor-input::selection {
  background: color-mix(in srgb, var(--ui-primary) 26%, transparent);
  -webkit-text-fill-color: transparent;
}

/* Syntax Token Colors */
[data-plugin-id='community.code-explorer-ide'] .ce-tok--comment {
  color: var(--ce-syn-comment);
  font-style: italic;
}

[data-plugin-id='community.code-explorer-ide'] .ce-tok--keyword {
  color: var(--ce-syn-keyword);
  font-weight: 600;
}

[data-plugin-id='community.code-explorer-ide'] .ce-tok--key {
  color: var(--ce-syn-key);
  font-weight: 550;
}

[data-plugin-id='community.code-explorer-ide'] .ce-tok--string {
  color: var(--ce-syn-string);
}

[data-plugin-id='community.code-explorer-ide'] .ce-tok--number {
  color: var(--ce-syn-number);
}

[data-plugin-id='community.code-explorer-ide'] .ce-tok--tag {
  color: var(--ce-syn-tag);
}

[data-plugin-id='community.code-explorer-ide'] .ce-tok--func {
  color: var(--ce-syn-func);
}

[data-plugin-id='community.code-explorer-ide'] .ce-tok--metavar {
  color: var(--ce-syn-metavar);
  font-weight: 650;
  background: color-mix(in srgb, var(--ce-syn-metavar) 15%, transparent);
  border-radius: 3px;
  padding: 0 2px;
}

[data-plugin-id='community.code-explorer-ide'] .ce-tok--punct {
  color: var(--ui-muted-foreground);
}

/* Collapsible YAML & Test Output Helpers */
[data-plugin-id='community.code-explorer-ide'] .ce-ast-yaml-details {
  display: flex;
  flex-direction: column;
  gap: 6px;
}

[data-plugin-id='community.code-explorer-ide'] .ce-ast-yaml-summary {
  font-size: 11px;
  font-weight: 600;
  color: var(--ui-muted-foreground);
  cursor: pointer;
  user-select: none;
}

[data-plugin-id='community.code-explorer-ide'] .ce-ast-yaml-summary:hover {
  color: var(--ui-foreground);
}

[data-plugin-id='community.code-explorer-ide'] .ce-ast-yaml-preview {
  max-height: 210px;
  overflow: auto;
  border: none;
  border-radius: 0;
}

/* Right Pane Preview & Structured Output Cards */
[data-plugin-id='community.code-explorer-ide'] .ce-ast-preview-empty {
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  gap: 8px;
  flex: 1 1 auto;
  min-height: 220px;
  padding: 20px;
  text-align: center;
  font-size: 12px;
  line-height: 1.5;
  color: var(--ui-muted-foreground);
  border: 1px dashed var(--ui-border);
  border-radius: 8px;
}

[data-plugin-id='community.code-explorer-ide'] .ce-ast-preview-card {
  display: flex;
  flex-direction: column;
  gap: 10px;
}

[data-plugin-id='community.code-explorer-ide'] .ce-ast-preview-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  flex-wrap: wrap;
}

[data-plugin-id='community.code-explorer-ide'] .ce-ast-preview-status {
  display: flex;
  align-items: center;
  gap: 6px;
  flex-wrap: wrap;
  font-size: 12px;
}

[data-plugin-id='community.code-explorer-ide'] .ce-ast-status-icon--pass {
  color: var(--ui-success);
}

[data-plugin-id='community.code-explorer-ide'] .ce-ast-status-icon--fail {
  color: var(--ui-destructive);
}

[data-plugin-id='community.code-explorer-ide'] .ce-ast-output-card {
  display: flex;
  flex-direction: column;
  border-radius: 7px;
  border: 1px solid var(--ui-border);
  background: var(--ui-card, var(--ui-background));
  overflow: hidden;
}

[data-plugin-id='community.code-explorer-ide'] .ce-ast-output-card--test[data-status='fail'] {
  border-left: 3px solid var(--ui-destructive);
}

[data-plugin-id='community.code-explorer-ide'] .ce-ast-output-card--test[data-status='pass'] {
  border-left: 3px solid var(--ui-success);
}

[data-plugin-id='community.code-explorer-ide'] .ce-ast-output-card-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  padding: 6px 10px;
  border-bottom: 1px solid var(--ui-border);
  background: color-mix(in srgb, var(--ui-muted) 55%, var(--ui-card, var(--ui-background)));
}

[data-plugin-id='community.code-explorer-ide'] .ce-ast-output-card-summary {
  cursor: pointer;
  list-style: none;
  user-select: none;
}

[data-plugin-id='community.code-explorer-ide'] .ce-ast-output-card-title {
  font-size: 11px;
  font-weight: 600;
  color: var(--ui-foreground);
}

[data-plugin-id='community.code-explorer-ide'] .ce-ast-blast-warning {
  display: flex;
  align-items: flex-start;
  gap: 8px;
  padding: 8px 10px;
  border-radius: 6px;
  font-size: 12px;
  line-height: 1.45;
  background: color-mix(in srgb, var(--ui-warning) 16%, transparent);
  color: var(--ui-foreground);
  border: 1px solid color-mix(in srgb, var(--ui-warning) 55%, var(--ui-border));
}

[data-plugin-id='community.code-explorer-ide'] .ce-ast-blast-warning-icon {
  color: var(--ui-warning);
  flex-shrink: 0;
  margin-top: 2px;
}

[data-plugin-id='community.code-explorer-ide'] .ce-ast-test-output {
  margin: 0;
  padding: 8px 10px;
  background: transparent;
  color: var(--ui-foreground);
  font-family: var(--ce-font-mono);
  font-size: 11px;
  line-height: 1.5;
  overflow: auto;
  max-height: 185px;
  white-space: pre-wrap;
  word-break: break-word;
}

[data-plugin-id='community.code-explorer-ide'] .ce-ast-test-line {
  display: block;
}

[data-plugin-id='community.code-explorer-ide'] .ce-ast-test-line--fail {
  color: var(--ui-destructive);
  font-weight: 550;
}

[data-plugin-id='community.code-explorer-ide'] .ce-ast-test-line--pass {
  color: var(--ui-success);
  font-weight: 550;
}

[data-plugin-id='community.code-explorer-ide'] .ce-ast-test-line--warn {
  color: var(--ui-warning);
}

[data-plugin-id='community.code-explorer-ide'] .ce-ast-test-line--meta {
  color: var(--ui-muted-foreground);
}

[data-plugin-id='community.code-explorer-ide'] .ce-ast-samples-list {
  display: flex;
  flex-direction: column;
}

[data-plugin-id='community.code-explorer-ide'] .ce-ast-sample-item {
  display: flex;
  flex-direction: column;
  gap: 3px;
  padding: 7px 10px;
  border-bottom: 1px solid var(--ui-border);
}

[data-plugin-id='community.code-explorer-ide'] .ce-ast-sample-item:last-child {
  border-bottom: none;
}

[data-plugin-id='community.code-explorer-ide'] .ce-ast-sample-loc-row {
  display: inline-flex;
  align-items: baseline;
  gap: 1px;
  font-family: var(--ce-font-mono);
  font-size: 10.5px;
  min-width: 0;
}

[data-plugin-id='community.code-explorer-ide'] .ce-ast-sample-file {
  color: var(--ui-muted-foreground);
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

[data-plugin-id='community.code-explorer-ide'] .ce-ast-sample-line {
  color: var(--ui-primary);
  font-weight: 600;
  flex-shrink: 0;
}

[data-plugin-id='community.code-explorer-ide'] .ce-ast-sample-code {
  border: none;
  padding: 2px 0 0;
  background: transparent;
}

/* Remove-match toggle, stale preview banner & Before->After example rewrite diff */
[data-plugin-id='community.code-explorer-ide'] .ce-ast-remove-toggle {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  padding: 2px 8px;
  border-radius: 999px;
  border: 1px solid var(--ui-border);
  background: var(--ui-card, var(--ui-background));
  color: var(--ui-muted-foreground);
  font-size: 10.5px;
  font-weight: 500;
  cursor: pointer;
  transition:
    background 120ms ease,
    border-color 120ms ease,
    color 120ms ease;
}

[data-plugin-id='community.code-explorer-ide'] .ce-ast-remove-toggle:hover {
  color: var(--ui-foreground);
  border-color: var(--ui-ring, var(--ui-primary));
}

[data-plugin-id='community.code-explorer-ide'] .ce-ast-remove-toggle[data-active='true'] {
  background: color-mix(in srgb, var(--ui-success) 16%, transparent);
  border-color: color-mix(in srgb, var(--ui-success) 55%, var(--ui-border));
  color: var(--ui-success);
  font-weight: 600;
}

[data-plugin-id='community.code-explorer-ide'] .ce-ast-remove-mode-box {
  display: flex;
  align-items: center;
  gap: 8px;
  padding: 9px 10px;
  border-radius: 6px;
  border: 1px dashed color-mix(in srgb, var(--ui-success) 50%, var(--ui-border));
  background: color-mix(in srgb, var(--ui-success) 8%, var(--ui-card, var(--ui-background)));
  color: var(--ui-foreground);
  font-size: 11.5px;
  line-height: 1.45;
}

[data-plugin-id='community.code-explorer-ide'] .ce-ast-stale-banner {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  padding: 6px 10px;
  border-radius: 6px;
  font-size: 11.5px;
  background: color-mix(in srgb, var(--ui-warning) 14%, transparent);
  border: 1px solid color-mix(in srgb, var(--ui-warning) 48%, var(--ui-border));
  color: var(--ui-foreground);
}

[data-plugin-id='community.code-explorer-ide'] .ce-ast-stale-refresh {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  padding: 2px 8px;
  border-radius: 5px;
  border: 1px solid color-mix(in srgb, var(--ui-warning) 55%, var(--ui-border));
  background: var(--ui-card, var(--ui-background));
  color: var(--ui-foreground);
  font-size: 11px;
  font-weight: 600;
  cursor: pointer;
  flex-shrink: 0;
}

[data-plugin-id='community.code-explorer-ide'] .ce-ast-example-results {
  display: flex;
  flex-direction: column;
}

[data-plugin-id='community.code-explorer-ide'] .ce-ast-example-result-item {
  display: flex;
  flex-direction: column;
  gap: 5px;
  padding: 8px 10px;
  border-bottom: 1px solid var(--ui-border);
}

[data-plugin-id='community.code-explorer-ide'] .ce-ast-example-result-item:last-child {
  border-bottom: none;
}

[data-plugin-id='community.code-explorer-ide'] .ce-ast-example-result-head {
  display: flex;
  align-items: center;
  gap: 6px;
}

[data-plugin-id='community.code-explorer-ide'] .ce-ast-example-index {
  font-family: var(--ce-font-mono);
  font-size: 10.5px;
  font-weight: 600;
  color: var(--ui-muted-foreground);
}

[data-plugin-id='community.code-explorer-ide'] .ce-ast-diff-block {
  display: flex;
  flex-direction: column;
  gap: 2px;
  padding: 5px 8px;
  border-radius: 5px;
  border-left: 3px solid var(--ui-border);
}

[data-plugin-id='community.code-explorer-ide'] .ce-ast-diff-block--before {
  border-left-color: var(--ui-destructive);
  background: color-mix(in srgb, var(--ui-destructive) 7%, transparent);
}

[data-plugin-id='community.code-explorer-ide'] .ce-ast-diff-block--after {
  border-left-color: var(--ui-success);
  background: color-mix(in srgb, var(--ui-success) 8%, transparent);
}

[data-plugin-id='community.code-explorer-ide'] .ce-ast-diff-tag {
  font-size: 10px;
  font-weight: 650;
  text-transform: uppercase;
  letter-spacing: 0.03em;
  color: var(--ui-muted-foreground);
}

[data-plugin-id='community.code-explorer-ide'] .ce-ast-diff-code {
  border: none;
  padding: 0;
  background: transparent;
}

[data-plugin-id='community.code-explorer-ide'] .ce-ast-diff-arrow {
  display: flex;
  align-items: center;
  padding-left: 6px;
  color: var(--ui-muted-foreground);
  opacity: 0.7;
}

[data-plugin-id='community.code-explorer-ide'] .ce-ast-diff-deleted {
  font-size: 11.5px;
  font-style: italic;
  color: var(--ui-success);
}

[data-plugin-id='community.code-explorer-ide'] .ce-ast-diff-hint {
  margin: 0;
  font-size: 11px;
  line-height: 1.4;
  color: var(--ui-muted-foreground);
}

@media (max-width: 820px) {
  [data-plugin-id='community.code-explorer-ide'] .ce-ast-header {
    grid-template-columns: minmax(0, 1fr) auto;
  }

  [data-plugin-id='community.code-explorer-ide'] .ce-ast-header-tabs {
    grid-column: 1 / -1;
    justify-self: start;
  }

  [data-plugin-id='community.code-explorer-ide'] .ce-modal-body--split {
    overflow-y: auto;
  }

  [data-plugin-id='community.code-explorer-ide'] .ce-ast-builder-split {
    grid-template-columns: minmax(0, 1fr);
    overflow: visible;
  }

  [data-plugin-id='community.code-explorer-ide'] .ce-ast-builder-editor {
    border-right: none;
    border-bottom: 1px solid var(--ui-border);
    overflow: visible;
  }

  [data-plugin-id='community.code-explorer-ide'] .ce-ast-builder-preview-pane {
    overflow: visible;
  }

  [data-plugin-id='community.code-explorer-ide'] .ce-ast-meta-grid {
    grid-template-columns: minmax(0, 1fr);
  }
}
`;var pluginStylesText=[tokens_layout_default,rows_tree_default,sidebar_explorer_default,surfaces_search_default,monaco_problems_default,tabs_references_default,polish_a11y_default,tree_crud_default,portal_menus_default,tab_bar_breadcrumbs_default,search_replace_default,ast_search_default,quick_open_default,outline_panel_default,ai_quote_actions_default,extensions_catalog_default,extensions_detail_default,media_preview_default,multiselect_compare_default,custom_lsp_modal_default,lsp_logs_picker_default,lsp_progress_default,timeline_default,split_groups_default,ast_rules_modal_default,ast_codeblock_default].join(`

`);function injectStyles(){if(typeof document>"u")return()=>{};let selector=`style[${STYLE_ATTR}="${PLUGIN_ID}"]`,styleEl=document.head.querySelector(selector);return styleEl||(styleEl=document.createElement("style"),styleEl.setAttribute(STYLE_ATTR,PLUGIN_ID),styleEl.textContent=pluginStylesText,document.head.appendChild(styleEl)),()=>{document.head.querySelector(selector)?.remove()}}import{useCallback as useCallback33,useEffect as useEffect40,useMemo as useMemo26,useState as useState38}from"react";var AST_SEARCH_LANGUAGE_OPTIONS=[{value:"ts-tsx",label:"TypeScript (TS + TSX)",shortLabel:"TS+TSX",extHint:".ts/.tsx",group:"bundle"},{value:"js-jsx",label:"JavaScript (JS + JSX)",shortLabel:"JS+JSX",extHint:".js/.jsx",group:"bundle"},{value:"typescript",label:"TypeScript",shortLabel:"TS",extHint:".ts",group:"single"},{value:"tsx",label:"TSX / React",shortLabel:"TSX",extHint:".tsx",group:"single"},{value:"javascript",label:"JavaScript",shortLabel:"JS",extHint:".js",group:"single"},{value:"jsx",label:"JSX",shortLabel:"JSX",extHint:".jsx",group:"single"},{value:"python",label:"Python",shortLabel:"PY",extHint:".py",group:"single"},{value:"go",label:"Go",shortLabel:"Go",extHint:".go",group:"single"},{value:"rust",label:"Rust",shortLabel:"Rust",extHint:".rs",group:"single"},{value:"css",label:"CSS",shortLabel:"CSS",extHint:".css",group:"single"},{value:"html",label:"HTML",shortLabel:"HTML",extHint:".html",group:"single"}],AST_SEARCH_PRESETS={"ts-tsx":[{label:"console.debug($$$)",pattern:"console.debug($$$ARGS)",replace:"logger.debug($$$ARGS)"},{label:"JSON.parse($A)",pattern:"JSON.parse($A)",replace:"safeJsonParse($A)"},{label:"async function $FN($$$)",pattern:"async function $FN($$$ARGS) { $$$BODY }",replace:""}],"js-jsx":[{label:"console.log($$$)",pattern:"console.log($$$ARGS)",replace:"logger.info($$$ARGS)"},{label:"JSON.parse($A)",pattern:"JSON.parse($A)",replace:"safeJsonParse($A)"}],typescript:[{label:"console.debug($$$)",pattern:"console.debug($$$ARGS)",replace:"logger.debug($$$ARGS)"},{label:"JSON.parse($A)",pattern:"JSON.parse($A)",replace:"safeJsonParse($A)"}],tsx:[{label:"useEffect($$$)",pattern:"useEffect($$$ARGS)",replace:""},{label:"console.debug($$$)",pattern:"console.debug($$$ARGS)",replace:"logger.debug($$$ARGS)"}],javascript:[{label:"console.log($$$)",pattern:"console.log($$$ARGS)",replace:"logger.info($$$ARGS)"}],jsx:[{label:"useEffect($$$)",pattern:"useEffect($$$ARGS)",replace:""}],python:[{label:"print($$$)",pattern:"print($$$ARGS)",replace:"logging.info($$$ARGS)"},{label:"def $FN($$$):",pattern:"def $FN($$$ARGS): $$$BODY",replace:""}],go:[{label:"fmt.Println($$$)",pattern:"fmt.Println($$$ARGS)",replace:"slog.Info($$$ARGS)"}],rust:[{label:"$X.unwrap()",pattern:"$X.unwrap()",replace:"$X?"}],css:[{label:"!important",pattern:"$PROP: $VAL !important;",replace:"$PROP: $VAL;"}],html:[{label:"<img $$$>",pattern:"<img $$$ATTRS>",replace:""}]},BARE_METAVAR_RE=/^\s*(?:\$\$\$[A-Z0-9_]*|\$[A-Z0-9_]+|_[A-Z0-9_]*)\s*$/u,REGEX_MISUSE_RE=/(?:\\d\+|\\w\+|\\s\+|\\\(|\\\)|\\\.|\.\*|\^\w|\[\^)/u;function computePopoverPosition(trigger,viewport,menu){let spaceBelow=Math.max(0,viewport.height-trigger.bottom-12-4),spaceAbove=Math.max(0,trigger.top-12-4),flipUp=spaceBelow<Math.min(menu.preferredHeight,220)&&spaceAbove>spaceBelow,rawLeft=menu.align==="right"?trigger.right-menu.minWidth:trigger.left,maxLeft=Math.max(12,viewport.width-menu.minWidth-12),left=Math.max(12,Math.min(rawLeft,maxLeft));return flipUp?{bottom:Math.max(12,viewport.height-trigger.top+4),left,maxHeight:Math.max(120,Math.min(menu.preferredHeight,spaceAbove)),placement:"top"}:{top:Math.max(12,trigger.bottom+4),left,maxHeight:Math.max(120,Math.min(menu.preferredHeight,spaceBelow)),placement:"bottom"}}function getNextListboxIndex(current,key,total){return total<=0?null:key==="ArrowDown"?(current+1+total)%total:key==="ArrowUp"?(current-1+total)%total:key==="Home"?0:key==="End"?total-1:null}function inferAstSearchLanguageFromPath(filePath){if(!filePath)return"ts-tsx";let lower=filePath.toLowerCase();return lower.endsWith(".ts")||lower.endsWith(".mts")||lower.endsWith(".cts")||lower.endsWith(".tsx")?"ts-tsx":lower.endsWith(".js")||lower.endsWith(".mjs")||lower.endsWith(".cjs")||lower.endsWith(".jsx")?"js-jsx":lower.endsWith(".py")?"python":lower.endsWith(".go")?"go":lower.endsWith(".rs")?"rust":lower.endsWith(".css")?"css":lower.endsWith(".html")||lower.endsWith(".htm")?"html":"ts-tsx"}function detectRegexMisuseInAstPattern(pattern){let trimmed=pattern.trim();return trimmed?REGEX_MISUSE_RE.test(trimmed):!1}function isOverlyBroadAstPatternClient(pattern){let stripped=pattern.trim().replace(/^[\s(;]+|[\s);]+$/gu,"");return stripped?BARE_METAVAR_RE.test(stripped):!0}function toRuleBuilderLanguage(searchLang,samplePath){return searchLang==="ts-tsx"?samplePath?.toLowerCase().endsWith(".tsx")?"tsx":"typescript":searchLang==="js-jsx"?samplePath?.toLowerCase().endsWith(".jsx")?"jsx":"javascript":searchLang==="typescript"||searchLang==="tsx"||searchLang==="javascript"||searchLang==="jsx"||searchLang==="css"||searchLang==="html"?searchLang:"typescript"}function buildAstRuleDraftFromSearch(params){let trimmedPattern=params.pattern.trim(),slug=trimmedPattern.toLowerCase().replace(/\$\$\$?[a-z0-9_]*/gu,"").replace(/[^a-z0-9]+/gu,"-").replace(/^-+|-+$/gu,"").slice(0,28).replace(/-+$/gu,"");return{id:slug?`no-${slug}`:"custom-ast-rule",language:toRuleBuilderLanguage(params.language,params.firstMatch?.path),severity:"warning",message:`Avoid ${trimmedPattern.slice(0,80)}`,beforeCode:trimmedPattern,afterCode:params.deleteMatch?"":params.replaceQuery.trim(),removeMatch:params.deleteMatch,invalidExamplesText:params.firstMatch?.matchText??""}}function mapAstSearchResponseToSearchResult(response){return{matches:response.matches.map(m=>({path:m.path,line:m.line,column:m.column,endLine:m.endLine,endColumn:m.endColumn,matchText:m.matchText,preview:m.preview,...m.replacement!==void 0?{replacement:m.replacement}:{}})),scannedFiles:response.scannedFiles,truncated:response.truncated,truncatedReason:response.truncatedReason??null,binaryUnavailable:response.binaryUnavailable}}function switchSearchEngineState(prev,nextEngine,options){let carryQuery=options?.carryQuery,enableRegex=options?.enableRegex;if(prev.engine===nextEngine&&carryQuery===void 0&&enableRegex===void 0)return prev;let savedSnapshots={...prev.engineSnapshots??{},[prev.engine]:{query:prev.query,replaceQuery:prev.replaceQuery,executedParams:prev.executedParams,result:prev.result,error:prev.error}},restored=savedSnapshots[nextEngine];return carryQuery!==void 0?{...prev,engine:nextEngine,query:carryQuery,replaceQuery:restored?.replaceQuery??"",useRegex:enableRegex?!0:prev.useRegex,executedParams:null,result:null,error:"",engineSnapshots:savedSnapshots}:{...prev,engine:nextEngine,query:restored?.query??"",replaceQuery:restored?.replaceQuery??"",useRegex:enableRegex?!0:prev.useRegex,executedParams:restored?.executedParams??null,result:restored?.result??null,error:restored?.error??"",engineSnapshots:savedSnapshots}}var EMPTY_REFERENCES_PANEL={activeTab:"problems",referencesState:null},EMPTY_WORKSPACE_SEARCH={engine:"text",astLanguage:"ts-tsx",astLanguageAuto:!0,astDeleteMatch:!1,query:"",replaceQuery:"",caseSensitive:!1,wholeWord:!1,useRegex:!1,includePattern:"",excludePattern:"",showReplace:!1,showFilters:!1,executedParams:null,result:null,error:""};function createWorkspacePanelsRuntime(sdk){let refsStore=new ProjectScopedStore(EMPTY_REFERENCES_PANEL),searchStore=new ProjectScopedStore(EMPTY_WORKSPACE_SEARCH),pinnedListeners=new Set,pinnedByProject=new Map;async function loadPinned(projectId){let scope=scopeKey(projectId);try{let item=await sdk.storage.get(PINNED_STORAGE_KEY,scope),list=Array.isArray(item?.value)?item.value.filter(x=>typeof x=="string"):[];pinnedByProject.set(scope,list);for(let fn of pinnedListeners)fn(scope,list);return list}catch{return pinnedByProject.get(scope)??[]}}async function togglePinned(projectId,filePath){let scope=scopeKey(projectId),current=pinnedByProject.get(scope)??[],exists=current.includes(filePath),next=exists?current.filter(p=>p!==filePath):[filePath,...current].slice(0,30);pinnedByProject.set(scope,next);for(let fn of pinnedListeners)fn(scope,next);try{await sdk.storage.put(PINNED_STORAGE_KEY,next,scope),sdk.ui.toast({message:exists?`Unpinned ${filePath}`:`Pinned ${filePath}`,tone:"info",durationMs:1800})}catch{}}async function updatePinnedList(projectId,updater){let scope=scopeKey(projectId),current=pinnedByProject.get(scope)??[],next=updater(current);if(next!==current){pinnedByProject.set(scope,next);for(let fn of pinnedListeners)fn(scope,next);try{await sdk.storage.put(PINNED_STORAGE_KEY,next,scope)}catch{}}}function usePinnedFiles(projectId){let scope=scopeKey(projectId),[entry,setEntry]=useState38(()=>({scope,value:pinnedByProject.get(scope)??[]})),pinned=entry.scope===scope?entry.value:pinnedByProject.get(scope)??[];useEffect40(()=>{let alive=!0;setEntry({scope,value:pinnedByProject.get(scope)??[]});let onChange=(changedScope,nextList)=>{alive&&changedScope===scope&&setEntry({scope,value:nextList})};return pinnedListeners.add(onChange),loadPinned(projectId),()=>{alive=!1,pinnedListeners.delete(onChange)}},[projectId,scope]);let toggle=useCallback33(filePath=>{togglePinned(projectId,filePath)},[projectId]);return[pinned,toggle]}function useReferencesPanel(projectId){let scope=scopeKey(projectId),[entry,setEntry]=useState38(()=>({scope,value:refsStore.get(projectId)})),state=entry.scope===scope?entry.value:refsStore.get(projectId);useEffect40(()=>{let alive=!0;return setEntry({scope,value:refsStore.get(projectId)}),refsStore.subscribe((changedScope,next)=>{alive&&changedScope===scope&&setEntry({scope,value:next})})},[projectId,scope]);let setActiveTab=useCallback33(tab=>{refsStore.update(projectId,prev=>prev.activeTab===tab?prev:{...prev,activeTab:tab})},[projectId]),setReferencesState=useCallback33(nextRefs=>{refsStore.update(projectId,prev=>({...prev,referencesState:nextRefs}))},[projectId]);return useMemo26(()=>({activeTab:state.activeTab,referencesState:state.referencesState,setActiveTab,setReferencesState}),[state.activeTab,state.referencesState,setActiveTab,setReferencesState])}function useWorkspaceSearch(projectId){let scope=scopeKey(projectId),[entry,setEntry]=useState38(()=>({scope,value:searchStore.get(projectId)})),state=entry.scope===scope?entry.value:searchStore.get(projectId);useEffect40(()=>{let alive=!0;return setEntry({scope,value:searchStore.get(projectId)}),searchStore.subscribe((changedScope,next)=>{alive&&changedScope===scope&&setEntry({scope,value:next})})},[projectId,scope]);let setEngine=useCallback33((engine,options)=>{searchStore.update(projectId,prev=>switchSearchEngineState(prev,engine,options))},[projectId]),setAstLanguage=useCallback33((astLanguage,auto=!1)=>{searchStore.update(projectId,prev=>prev.astLanguage===astLanguage&&prev.astLanguageAuto===auto?prev:{...prev,astLanguage,astLanguageAuto:auto})},[projectId]),setAstDeleteMatch=useCallback33(astDeleteMatch=>{searchStore.update(projectId,prev=>prev.astDeleteMatch===astDeleteMatch?prev:{...prev,astDeleteMatch})},[projectId]),setQuery=useCallback33(query=>{searchStore.update(projectId,prev=>prev.query===query?prev:{...prev,query})},[projectId]),setReplaceQuery=useCallback33(replaceQuery=>{searchStore.update(projectId,prev=>prev.replaceQuery===replaceQuery?prev:{...prev,replaceQuery})},[projectId]),setCaseSensitive=useCallback33(caseSensitive=>{searchStore.update(projectId,prev=>prev.caseSensitive===caseSensitive?prev:{...prev,caseSensitive})},[projectId]),setWholeWord=useCallback33(wholeWord=>{searchStore.update(projectId,prev=>prev.wholeWord===wholeWord?prev:{...prev,wholeWord})},[projectId]),setUseRegex=useCallback33(useRegex=>{searchStore.update(projectId,prev=>prev.useRegex===useRegex?prev:{...prev,useRegex})},[projectId]),setIncludePattern=useCallback33(includePattern=>{searchStore.update(projectId,prev=>prev.includePattern===includePattern?prev:{...prev,includePattern})},[projectId]),setExcludePattern=useCallback33(excludePattern=>{searchStore.update(projectId,prev=>prev.excludePattern===excludePattern?prev:{...prev,excludePattern})},[projectId]),setShowReplace=useCallback33(showReplace=>{searchStore.update(projectId,prev=>prev.showReplace===showReplace?prev:{...prev,showReplace})},[projectId]),setShowFilters=useCallback33(showFilters=>{searchStore.update(projectId,prev=>prev.showFilters===showFilters?prev:{...prev,showFilters})},[projectId]),setResult=useCallback33((result,executedParams)=>{searchStore.update(projectId,prev=>({...prev,result,...executedParams!==void 0?{executedParams}:{}}))},[projectId]),setError=useCallback33(error=>{searchStore.update(projectId,prev=>prev.error===error?prev:{...prev,error})},[projectId]);return useMemo26(()=>({state,setEngine,setAstLanguage,setAstDeleteMatch,setQuery,setReplaceQuery,setCaseSensitive,setWholeWord,setUseRegex,setIncludePattern,setExcludePattern,setShowReplace,setShowFilters,setResult,setError}),[state,setEngine,setAstLanguage,setAstDeleteMatch,setQuery,setReplaceQuery,setCaseSensitive,setWholeWord,setUseRegex,setIncludePattern,setExcludePattern,setShowReplace,setShowFilters,setResult,setError])}return{usePinnedFiles,updatePinnedList,useReferencesPanel,useWorkspaceSearch,dispose(){pinnedByProject.clear(),pinnedListeners.clear(),refsStore.clear(),searchStore.clear()}}}import{useCallback as useCallback34,useEffect as useEffect41,useRef as useRef34,useState as useState39}from"react";import{createPortal as createPortal7}from"react-dom";import{Fragment as Fragment22,jsx as jsx61,jsxs as jsxs55}from"react/jsx-runtime";var PLUGIN_ROOT_SELECTOR="[data-plugin-id='community.code-explorer-ide']";function resolvePortalContainer(anchor){if(typeof document>"u")return null;let scoped=anchor?.closest(PLUGIN_ROOT_SELECTOR);return(scoped instanceof HTMLElement?scoped:document.body)??null}function SearchEngineSwitch({engine,onChange}){let{t}=usePluginI18n();return jsx61("div",{className:"ce-search-engine-bar",children:jsxs55("div",{className:"ce-search-engine-switch",role:"tablist","aria-label":t("search.engineSwitchAria"),onKeyDown:e=>{e.key==="ArrowLeft"||e.key==="ArrowRight"?(e.preventDefault(),onChange(engine==="text"?"ast":"text")):e.key==="Home"?(e.preventDefault(),onChange("text")):e.key==="End"&&(e.preventDefault(),onChange("ast"))},children:[jsxs55("button",{type:"button",role:"tab",className:"ce-search-engine-tab","aria-selected":engine==="text","data-active":engine==="text",onClick:()=>onChange("text"),children:[jsx61(TextSearch,{size:12,"aria-hidden":"true"}),jsx61("span",{children:t("search.engineText")})]}),jsxs55("button",{type:"button",role:"tab",className:"ce-search-engine-tab ce-search-engine-tab--ast","aria-selected":engine==="ast","data-active":engine==="ast",onClick:()=>onChange("ast"),children:[jsx61(Network,{size:12,"aria-hidden":"true"}),jsx61("span",{className:"ce-engine-ast-full",children:t("search.engineAst")}),jsx61("span",{className:"ce-engine-ast-short",children:t("search.engineAstShort")})]})]})})}function AstLanguagePicker({language,isAuto,onChange}){let{t}=usePluginI18n(),[open,setOpen]=useState39(!1),[focusedIndex,setFocusedIndex]=useState39(0),focusedIndexRef=useRef34(0),[pos,setPos]=useState39(null),rootRef=useRef34(null),triggerRef=useRef34(null),menuRef=useRef34(null),setFocused=useCallback34(idx=>{focusedIndexRef.current=idx,setFocusedIndex(idx)},[]),updatePosition=useCallback34(()=>{let el=triggerRef.current;if(!el||typeof window>"u")return;let rect=el.getBoundingClientRect();setPos(computePopoverPosition(rect,{width:window.innerWidth,height:window.innerHeight},{minWidth:236,preferredHeight:280,align:"left"}))},[]);useEffect41(()=>{if(!open)return;let activeIdx=AST_SEARCH_LANGUAGE_OPTIONS.findIndex(o=>o.value===language);setFocused(activeIdx>=0?activeIdx:0)},[open,language,setFocused]),useEffect41(()=>{if(!open)return;updatePosition();let onDocClick=ev=>{let target=ev.target;rootRef.current?.contains(target)||menuRef.current?.contains(target)||setOpen(!1)},onKey=ev=>{if(ev.key==="Escape"){ev.stopPropagation(),setOpen(!1),triggerRef.current?.focus();return}if(ev.key==="Tab"){setOpen(!1);return}let next=getNextListboxIndex(focusedIndexRef.current,ev.key,AST_SEARCH_LANGUAGE_OPTIONS.length);if(next!==null){ev.preventDefault(),setFocused(next);return}if(ev.key==="Enter"||ev.key===" "){let active=document.activeElement,inControl=!!(active&&(rootRef.current?.contains(active)||menuRef.current?.contains(active))),picked=AST_SEARCH_LANGUAGE_OPTIONS[focusedIndexRef.current];inControl&&picked&&(ev.preventDefault(),onChange(picked.value),setOpen(!1),triggerRef.current?.focus())}};return document.addEventListener("mousedown",onDocClick),window.addEventListener("keydown",onKey),window.addEventListener("resize",updatePosition),window.addEventListener("scroll",updatePosition,!0),()=>{document.removeEventListener("mousedown",onDocClick),window.removeEventListener("keydown",onKey),window.removeEventListener("resize",updatePosition),window.removeEventListener("scroll",updatePosition,!0)}},[open,onChange,setFocused,updatePosition]);let activeOption=AST_SEARCH_LANGUAGE_OPTIONS.find(opt=>opt.value===language)??AST_SEARCH_LANGUAGE_OPTIONS[0]??{value:language,label:language,shortLabel:language,extHint:"",group:"single"},bundleOptions=AST_SEARCH_LANGUAGE_OPTIONS.filter(o=>o.group==="bundle"),singleOptions=AST_SEARCH_LANGUAGE_OPTIONS.filter(o=>o.group==="single"),portalContainer=open?resolvePortalContainer(rootRef.current):null,renderOption=opt=>{let idx=AST_SEARCH_LANGUAGE_OPTIONS.indexOf(opt),selected=opt.value===language;return jsxs55("button",{type:"button",role:"option","aria-selected":selected,className:"ce-ast-lang-option","data-active":selected,"data-focused":idx===focusedIndex,onMouseEnter:()=>setFocused(idx),onClick:()=>{onChange(opt.value),setOpen(!1),triggerRef.current?.focus()},children:[jsxs55("span",{className:"ce-ast-lang-option-main",children:[jsx61("span",{className:"ce-ast-lang-check","aria-hidden":"true",children:selected?jsx61(Check,{size:12}):null}),jsx61("span",{className:"ce-ast-lang-option-label",children:opt.label})]}),jsx61("span",{className:"ce-ast-lang-ext",children:opt.extHint})]},opt.value)};return jsxs55("div",{className:"ce-ast-lang-picker",ref:rootRef,children:[jsx61(HostTooltip,{content:`${activeOption.label}${isAuto?` (${t("search.astAutoBadge")})`:""}`,children:jsxs55("button",{ref:triggerRef,type:"button",className:"ce-btn ce-btn-outline ce-ast-lang-trigger","aria-haspopup":"listbox","aria-expanded":open,"aria-label":t("search.astLanguageLabel"),onClick:()=>setOpen(prev=>!prev),children:[jsx61("span",{className:"ce-ast-lang-label",children:activeOption.label}),jsx61("span",{className:"ce-ast-lang-short",children:activeOption.shortLabel}),isAuto&&jsxs55(Fragment22,{children:[jsx61("span",{className:"ce-ast-lang-auto",children:t("search.astAutoBadge")}),jsx61("span",{className:"ce-ast-lang-auto-dot","aria-hidden":"true"})]}),jsx61(ChevronDown,{size:11,"aria-hidden":"true"})]})}),open&&pos&&portalContainer&&createPortal7(jsxs55("div",{ref:menuRef,className:"ce-ast-portal-menu",role:"listbox","aria-label":t("search.astLanguageLabel"),style:{left:`${pos.left}px`,...pos.top!==void 0?{top:`${pos.top}px`}:{},...pos.bottom!==void 0?{bottom:`${pos.bottom}px`}:{},maxHeight:`${pos.maxHeight}px`},children:[jsx61("div",{className:"ce-ast-portal-group-title",children:t("search.astLangGroupBundle")}),bundleOptions.map(renderOption),jsx61("div",{className:"ce-ast-portal-sep",role:"separator"}),jsx61("div",{className:"ce-ast-portal-group-title",children:t("search.astLangGroupSingle")}),singleOptions.map(renderOption)]}),portalContainer)]})}function AstTemplatesPopoverButton({language,currentQuery,onApplyPreset}){let{t}=usePluginI18n(),[open,setOpen]=useState39(!1),[focusedIndex,setFocusedIndex]=useState39(0),focusedIndexRef=useRef34(0),[pos,setPos]=useState39(null),triggerRef=useRef34(null),menuRef=useRef34(null),presets=AST_SEARCH_PRESETS[language]??AST_SEARCH_PRESETS["ts-tsx"],setFocused=useCallback34(idx=>{focusedIndexRef.current=idx,setFocusedIndex(idx)},[]),updatePosition=useCallback34(()=>{let el=triggerRef.current;if(!el||typeof window>"u")return;let rect=el.getBoundingClientRect();setPos(computePopoverPosition(rect,{width:window.innerWidth,height:window.innerHeight},{minWidth:244,preferredHeight:240,align:"right"}))},[]);useEffect41(()=>{if(!open)return;let activeIdx=presets.findIndex(p=>p.pattern===currentQuery.trim());setFocused(activeIdx>=0?activeIdx:0)},[open,presets,currentQuery,setFocused]),useEffect41(()=>{if(!open)return;updatePosition();let onDocClick=ev=>{let target=ev.target;triggerRef.current?.contains(target)||menuRef.current?.contains(target)||setOpen(!1)},onKey=ev=>{if(ev.key==="Escape"){ev.stopPropagation(),setOpen(!1),triggerRef.current?.focus();return}if(ev.key==="Tab"){setOpen(!1);return}let next=getNextListboxIndex(focusedIndexRef.current,ev.key,presets.length);if(next!==null){ev.preventDefault(),setFocused(next);return}if(ev.key==="Enter"||ev.key===" "){let active=document.activeElement,inControl=!!(active&&(triggerRef.current?.contains(active)||menuRef.current?.contains(active))),picked=presets[focusedIndexRef.current];inControl&&picked&&(ev.preventDefault(),onApplyPreset(picked),setOpen(!1),triggerRef.current?.focus())}};return document.addEventListener("mousedown",onDocClick),window.addEventListener("keydown",onKey),window.addEventListener("resize",updatePosition),window.addEventListener("scroll",updatePosition,!0),()=>{document.removeEventListener("mousedown",onDocClick),window.removeEventListener("keydown",onKey),window.removeEventListener("resize",updatePosition),window.removeEventListener("scroll",updatePosition,!0)}},[open,presets,onApplyPreset,setFocused,updatePosition]);let portalContainer=open?resolvePortalContainer(triggerRef.current):null;return jsxs55(Fragment22,{children:[jsx61(HostTooltip,{content:t("search.astTemplatesMenuTitle"),children:jsx61("button",{ref:triggerRef,type:"button",className:"ce-icon-btn ce-search-toolbar-icon-btn","data-active":open,"aria-haspopup":"menu","aria-expanded":open,"aria-label":t("search.astTemplatesMenuTitle"),onClick:()=>setOpen(prev=>!prev),children:jsx61(LayoutTemplate,{size:13,"aria-hidden":"true"})})}),open&&pos&&portalContainer&&createPortal7(jsxs55("div",{ref:menuRef,className:"ce-ast-portal-menu",role:"menu","aria-label":t("search.astTemplatesMenuTitle"),style:{left:`${pos.left}px`,...pos.top!==void 0?{top:`${pos.top}px`}:{},...pos.bottom!==void 0?{bottom:`${pos.bottom}px`}:{},maxHeight:`${pos.maxHeight}px`},children:[jsx61("div",{className:"ce-ast-portal-group-title",children:t("search.astTemplatesMenuTitle")}),presets.map((preset,idx)=>jsxs55("button",{type:"button",role:"menuitem",className:"ce-ast-lang-option ce-ast-template-menu-item","data-active":currentQuery.trim()===preset.pattern,"data-focused":idx===focusedIndex,onMouseEnter:()=>setFocused(idx),onClick:()=>{onApplyPreset(preset),setOpen(!1),triggerRef.current?.focus()},children:[jsx61("span",{className:"ce-ast-template-menu-pattern",children:preset.pattern}),preset.replace?jsx61("span",{className:"ce-ast-lang-ext",children:`\u2192 ${preset.replace}`}):null]},preset.label))]}),portalContainer)]})}function AstEmptyPresetsView({language,onApplyPreset}){let{t}=usePluginI18n(),presets=AST_SEARCH_PRESETS[language]??AST_SEARCH_PRESETS["ts-tsx"];return jsxs55("div",{className:"ce-ast-empty-presets",children:[jsxs55("div",{className:"ce-ast-empty-presets-head",children:[jsx61("div",{className:"ce-ast-empty-presets-title",children:t("search.astEmptyTemplatesTitle")}),jsx61("div",{className:"ce-ast-empty-presets-sub",children:t("search.astEmptyTemplatesSub")})]}),jsx61("div",{className:"ce-ast-empty-presets-list",children:presets.map(preset=>jsxs55("button",{type:"button",className:"ce-ast-empty-preset-card",onClick:()=>onApplyPreset(preset),children:[jsx61("span",{className:"ce-ast-empty-preset-pattern",children:preset.pattern}),preset.replace?jsx61("span",{className:"ce-ast-empty-preset-replace",children:`\u2192 ${preset.replace}`}):null]},preset.label))})]})}function AstRegexMisuseHint({onSwitchToRegex}){let{t}=usePluginI18n();return jsxs55("div",{className:"ce-ast-inline-hint",role:"status",children:[jsx61("span",{className:"ce-ast-inline-hint-text",children:t("search.astRegexHint")}),jsx61("button",{type:"button",className:"ce-ast-preset-chip",onClick:onSwitchToRegex,children:t("search.astSwitchToRegex")})]})}function SaveAsAstRuleButton({disabled,onClick}){let{t}=usePluginI18n();return jsx61(HostTooltip,{content:t("search.astSaveAsRuleTitle"),children:jsxs55("button",{type:"button",className:"ce-btn ce-btn-outline ce-ast-save-rule-btn",disabled,onClick,"aria-label":t("search.astSaveAsRule"),children:[jsx61(ShieldPlus,{size:12,"aria-hidden":"true"}),jsx61("span",{className:"ce-ast-save-rule-label",children:t("search.astSaveAsRule")})]})})}import{jsx as jsx62,jsxs as jsxs56}from"react/jsx-runtime";function ReplaceAllConfirmBanner({pending,replacing,cancelRef,onCancel,onConfirm}){let{t}=usePluginI18n();return jsxs56("div",{className:"ce-replace-confirm",role:"alertdialog","aria-label":t("search.confirmReplaceAria"),onKeyDown:e=>{e.key==="Escape"&&!replacing&&(e.stopPropagation(),onCancel())},children:[jsxs56("div",{className:"ce-replace-confirm-hdr",children:[jsx62(TriangleExclamationPoint,{size:13,className:"ce-dialog-warn-icon","aria-hidden":"true"}),jsx62("span",{children:pending.eligiblePaths.length>0?t("search.confirmReplaceTitle",{matches:pending.eligibleMatchCount,files:pending.eligiblePaths.length}):t("search.confirmReplaceAllDirty")})]}),pending.truncated&&jsx62("p",{className:"ce-replace-confirm-note",children:t("search.confirmReplaceCapped",{reason:pending.truncatedReason==="maxFiles"?t("search.cappedReasonFiles"):pending.truncatedReason==="timeout"?t("search.cappedReasonTimeout"):t("search.cappedReasonMatches"),files:pending.eligiblePaths.length})}),pending.dirtyPaths.length>0&&jsxs56("div",{className:"ce-replace-confirm-dirty",children:[jsx62("strong",{children:t("search.confirmReplaceSkipping",{count:pending.dirtyPaths.length})}),jsxs56("ul",{className:"ce-dialog-dirty-list",children:[pending.dirtyPaths.slice(0,5).map(p=>jsx62("li",{children:p},p)),pending.dirtyPaths.length>5&&jsx62("li",{children:t("search.confirmReplaceMore",{count:pending.dirtyPaths.length-5})})]})]}),jsxs56("div",{className:"ce-replace-confirm-actions",children:[jsx62("button",{ref:cancelRef,type:"button",className:"ce-btn ce-btn-outline",disabled:replacing,onClick:onCancel,children:t("explorer.cancel")}),jsx62("button",{type:"button",className:"ce-btn ce-btn-primary",disabled:replacing||pending.eligiblePaths.length===0,onClick:onConfirm,children:t(replacing?"search.replacing":"search.confirmReplaceBtn")})]})]})}import{jsx as jsx63,jsxs as jsxs57}from"react/jsx-runtime";function renderPreviewWithReplace(preview,matchText,showReplace,replaceQuery,caseSensitive,astReplacement,isAstMode=!1,deletePreviewLabel=""){if(!matchText)return jsx63("span",{className:"ce-row-label",children:preview});let normalizedLines=matchText.replace(/\r\n?/gu,`
`).split(`
`),firstLineMatch=normalizedLines[0]??"",extraLines=normalizedLines.length-1,effectiveReplacement=isAstMode?astReplacement??"":replaceQuery,replacePreview=effectiveReplacement.replace(/\r\n?/gu,`
`).split(`
`)[0]??"",hay=caseSensitive||isAstMode?preview:preview.toLowerCase(),needle=caseSensitive||isAstMode?firstLineMatch:firstLineMatch.toLowerCase(),idx=firstLineMatch?hay.indexOf(needle):-1;if(idx<0)return jsxs57("span",{className:"ce-row-label",children:[preview,extraLines>0?jsxs57("span",{className:"ce-search-multiline-badge",children:["+",extraLines,"L"]}):null]});let before=preview.slice(0,idx),actual=preview.slice(idx,idx+firstLineMatch.length),after=preview.slice(idx+firstLineMatch.length);return showReplace&&isAstMode?jsxs57("span",{className:"ce-row-label ce-search-diff-stack",children:[jsxs57("span",{className:"ce-search-diff-line",children:[before,jsx63("mark",{className:"ce-search-hit ce-search-hit--del",children:actual}),after,extraLines>0?jsxs57("span",{className:"ce-search-multiline-badge",children:["+",extraLines,"L"]}):null]}),jsxs57("span",{className:"ce-search-diff-line",children:[before,jsx63("ins",{className:"ce-search-hit ce-search-hit--ins",children:replacePreview||deletePreviewLabel}),after]})]}):jsxs57("span",{className:"ce-row-label",children:[before,jsx63("mark",{className:showReplace?"ce-search-hit ce-search-hit--del":"ce-search-hit",children:actual}),showReplace&&effectiveReplacement!==""?jsx63("ins",{className:"ce-search-hit ce-search-hit--ins",children:replacePreview}):null,after,extraLines>0?jsxs57("span",{className:"ce-search-multiline-badge",children:["+",extraLines,"L"]}):null]})}function SearchResultsTree({resultsRef,grouped,dirtyTabSet,flatMatchIndexByKey,activeMatchIndex,showReplace,replaceQuery,caseSensitive,isAstEngine,replacing,isResultStale,onKeyDown,onHoverMatch,onOpenMatch,onReplaceFile,onReplaceMatch}){let{t}=usePluginI18n();return jsx63("div",{ref:resultsRef,role:"group",className:"ce-search-results",onKeyDown,children:grouped.map(([filePath,list])=>{let isFileDirty=dirtyTabSet.has(filePath);return jsxs57("div",{className:"ce-search-group",children:[jsx63(HostTooltip,{content:filePath,children:jsxs57("div",{className:"ce-search-group-hdr",children:[jsx63("span",{className:"ce-search-group-path",children:filePath}),jsxs57("span",{className:"ce-search-group-right",children:[isFileDirty&&jsx63(HostTooltip,{content:t("search.unsavedFileTitle"),children:jsx63("span",{className:"ce-pill ce-pill--dirty",children:t("search.unsaved")})}),jsx63("span",{className:"ce-pill ce-pill--muted",children:list.length}),showReplace&&jsx63(HostTooltip,{content:isFileDirty?t("search.saveBeforeReplaceTitle"):t("search.replaceInFileTitle",{name:basename(filePath)}),children:jsx63("button",{type:"button",className:"ce-icon-btn ce-icon-btn--sm",disabled:replacing||isFileDirty||isResultStale,"aria-label":t("search.replaceInFileAria",{path:filePath}),onClick:()=>onReplaceFile(filePath),children:jsx63(ArrowUpDown,{size:12,"aria-hidden":"true"})})})]})]})}),list.map(m=>{let matchKey=`${m.path}:${m.line}:${m.column}`,flatIdx=flatMatchIndexByKey.get(matchKey)??-1,isActive=flatIdx>=0&&flatIdx===activeMatchIndex;return jsxs57("div",{className:"ce-search-match-row",children:[jsxs57("button",{id:flatIdx>=0?`ce-search-match-${flatIdx}`:void 0,type:"button",className:"ce-row ce-search-match","data-active":isActive?"true":void 0,"aria-current":isActive?"true":void 0,onMouseEnter:()=>{flatIdx>=0&&onHoverMatch(flatIdx)},onClick:()=>onOpenMatch(m,flatIdx),children:[jsx63("span",{className:"ce-search-line",children:`:${m.line}`}),renderPreviewWithReplace(m.preview,m.matchText,showReplace,replaceQuery,caseSensitive,m.replacement,isAstEngine,t("search.astDeletePreview"))]}),showReplace&&jsx63(HostTooltip,{content:isFileDirty?t("search.saveBeforeReplaceTitle"):t("search.replaceMatchTitle",{line:m.line}),children:jsx63("button",{type:"button",className:"ce-icon-btn ce-icon-btn--sm ce-search-match-replace-btn",disabled:replacing||isFileDirty||isResultStale,"aria-label":t("search.replaceMatchAria",{path:m.path,line:m.line}),onClick:()=>onReplaceMatch(m),children:jsx63(CornerDownRight,{size:12,"aria-hidden":"true"})})})]},matchKey)})]},filePath)})})}import{Fragment as Fragment23,jsx as jsx64,jsxs as jsxs58}from"react/jsx-runtime";function ClearableCodeInput({inputRef,className,value,disabled=!1,placeholder,ariaLabel,ariaActiveDescendant,onChange,onClear,onKeyDown}){let{t}=usePluginI18n();return jsxs58("div",{className:"ce-search-input-wrap",children:[jsx64(HostTextarea,{ref:inputRef,rows:1,className:`${className} ce-input--multiline ce-input--clearable`,value,disabled,onChange:e=>onChange(e.target.value),onKeyDown,placeholder,"aria-label":ariaLabel,"aria-activedescendant":ariaActiveDescendant,spellCheck:!1}),value&&!disabled&&jsx64(HostTooltip,{content:t("search.clearQuery"),children:jsx64("button",{type:"button",className:"ce-search-input-clear","aria-label":t("search.clearQuery"),onClick:onClear,children:jsx64(X,{size:12,"aria-hidden":"true"})})})]})}function SearchFilterDrawer({includePattern,excludePattern,onIncludeChange,onExcludeChange}){let{t}=usePluginI18n();return jsxs58("div",{className:"ce-search-filters",children:[jsxs58("label",{className:"ce-search-filter-field",children:[jsx64("span",{className:"ce-search-filter-label",children:t("search.filesToInclude")}),jsx64("input",{type:"text",className:"ce-input ce-input--filter",value:includePattern,onChange:e=>onIncludeChange(e.target.value),placeholder:t("search.includePlaceholder"),spellCheck:!1})]}),jsxs58("label",{className:"ce-search-filter-field",children:[jsx64("span",{className:"ce-search-filter-label",children:t("search.filesToExclude")}),jsx64("input",{type:"text",className:"ce-input ce-input--filter",value:excludePattern,onChange:e=>onExcludeChange(e.target.value),placeholder:t("search.excludePlaceholder"),spellCheck:!1})]})]})}function TextSearchFlags({caseSensitive,wholeWord,useRegex,onToggleCase,onToggleWholeWord,onToggleRegex}){let{t}=usePluginI18n();return jsxs58(Fragment23,{children:[jsx64(HostTooltip,{content:t("search.caseSensitive"),children:jsx64("button",{type:"button",className:"ce-btn ce-btn-outline ce-search-flag-btn","data-active":caseSensitive,"aria-pressed":caseSensitive,onClick:onToggleCase,children:"Aa"})}),jsx64(HostTooltip,{content:t("search.wholeWord"),children:jsx64("button",{type:"button",className:"ce-btn ce-btn-outline ce-search-flag-btn","data-active":wholeWord,"aria-pressed":wholeWord,onClick:onToggleWholeWord,children:jsx64("span",{className:"ce-search-word-glyph",children:"ab"})})}),jsx64(HostTooltip,{content:t("search.regex"),children:jsx64("button",{type:"button",className:"ce-btn ce-btn-outline ce-search-flag-btn","data-active":useRegex,"aria-pressed":useRegex,onClick:onToggleRegex,children:".*"})})]})}var MAX_SEARCH_TEXTAREA_HEIGHT=96;function syncTextareaHeight(el){el&&(el.style.height="auto",el.style.height=`${Math.min(el.scrollHeight,MAX_SEARCH_TEXTAREA_HEIGHT)}px`)}import{jsx as jsx65,jsxs as jsxs59}from"react/jsx-runtime";function WorkspaceSearchForm({isAstEngine,query,replaceQuery,showReplace,showFilters,astLanguage,astLanguageAuto,astDeleteMatch,caseSensitive,wholeWord,useRegex,includePattern,excludePattern,hasActiveFilters,showRegexMisuseHint,loading,replacing,isResultStale,groupedCount,activeMatchIndex,searchInputRef,replaceInputRef,onSubmit,onToggleReplace,onQueryChange,onClearQuery,onSearchKeyDown,onReplaceQueryChange,onClearReplaceQuery,onToggleAstDeleteMatch,onRequestReplaceAll,onSwitchToRegex,onAstLanguageChange,onToggleCase,onToggleWholeWord,onToggleRegex,onToggleFilters,onApplyAstPreset,onIncludeChange,onExcludeChange}){let{t}=usePluginI18n();return jsxs59("form",{className:"ce-search-form",onSubmit,children:[jsxs59("div",{className:"ce-search-row",children:[jsx65(HostTooltip,{content:t("search.toggleReplace"),children:jsx65("button",{type:"button",className:"ce-icon-btn ce-search-toggle-replace","aria-expanded":showReplace,"aria-label":t("search.toggleReplace"),onClick:onToggleReplace,children:showReplace?jsx65(ChevronDown,{size:13,"aria-hidden":"true"}):jsx65(ChevronRight,{size:13,"aria-hidden":"true"})})}),jsx65(ClearableCodeInput,{inputRef:searchInputRef,className:"ce-input ce-input--search",value:query,placeholder:t(isAstEngine?"search.astPlaceholder":"search.placeholder"),ariaLabel:t(isAstEngine?"search.astPlaceholder":"search.placeholder"),ariaActiveDescendant:activeMatchIndex>=0?`ce-search-match-${activeMatchIndex}`:void 0,onChange:onQueryChange,onClear:onClearQuery,onKeyDown:onSearchKeyDown})]}),showReplace&&jsxs59("div",{className:"ce-search-row ce-search-row--replace",children:[jsx65(ClearableCodeInput,{inputRef:replaceInputRef,className:"ce-input ce-input--replace",value:astDeleteMatch&&isAstEngine?"":replaceQuery,disabled:isAstEngine&&astDeleteMatch,placeholder:t(isAstEngine?astDeleteMatch?"search.astDeleteNode":"search.astReplacePlaceholder":"search.replacePlaceholder"),ariaLabel:t(isAstEngine?"search.astReplacePlaceholder":"search.replacePlaceholder"),onChange:onReplaceQueryChange,onClear:onClearReplaceQuery}),isAstEngine&&jsx65(HostTooltip,{content:t("search.astDeleteNodeTitle"),children:jsx65("button",{type:"button",className:"ce-btn ce-btn-outline ce-search-delete-node-btn","data-active":astDeleteMatch,"aria-pressed":astDeleteMatch,"aria-label":t("search.astDeleteNode"),onClick:onToggleAstDeleteMatch,children:jsx65(Eraser,{size:12,"aria-hidden":"true"})})}),jsx65(HostTooltip,{content:t(isResultStale?"search.replaceStaleTitle":"search.replaceAllTitle"),children:jsxs59("button",{type:"button",className:"ce-btn ce-btn-primary ce-search-replace-all-btn",disabled:replacing||loading||groupedCount===0||!query.trim()||isResultStale,onClick:onRequestReplaceAll,"aria-label":t("search.replaceAll"),children:[jsx65(ArrowUpDown,{size:12,"aria-hidden":"true"}),jsx65("span",{className:"ce-replace-all-label",children:t("search.replaceAll")})]})})]}),showRegexMisuseHint&&jsx65(AstRegexMisuseHint,{onSwitchToRegex}),jsxs59("div",{className:"ce-search-controls",children:[jsxs59("div",{className:"ce-search-flags",children:[isAstEngine?jsx65(AstLanguagePicker,{language:astLanguage,isAuto:astLanguageAuto,onChange:onAstLanguageChange}):jsx65(TextSearchFlags,{caseSensitive,wholeWord,useRegex,onToggleCase,onToggleWholeWord,onToggleRegex}),jsx65(HostTooltip,{content:t("search.toggleFilters"),children:jsx65("button",{type:"button",className:"ce-icon-btn ce-search-toolbar-icon-btn","data-active":showFilters||hasActiveFilters,"aria-expanded":showFilters,"aria-label":t("search.toggleFilters"),onClick:onToggleFilters,children:jsx65(SlidersHorizontal,{size:13,"aria-hidden":"true"})})})]}),jsxs59("div",{className:"ce-search-toolbar-right",children:[isAstEngine&&jsx65(AstTemplatesPopoverButton,{language:astLanguage,currentQuery:query,onApplyPreset:onApplyAstPreset}),jsx65(HostTooltip,{content:t(loading?"search.searching":"search.rerunSearch"),children:jsx65("button",{type:"submit",className:"ce-icon-btn ce-search-toolbar-icon-btn",disabled:loading||replacing||!query.trim(),"aria-label":t(loading?"search.searching":"search.rerunSearch"),children:jsx65(RefreshCw,{size:13,className:loading?"ce-spin":void 0,"aria-hidden":"true"})})})]})]}),showFilters&&jsx65(SearchFilterDrawer,{includePattern,excludePattern,onIncludeChange,onExcludeChange})]})}import{useCallback as useCallback36,useEffect as useEffect42,useMemo as useMemo27,useRef as useRef35,useState as useState40}from"react";async function runEngineSearch(input){let inc=input.includePattern.trim(),exc=input.excludePattern.trim();if(input.engine==="ast"&&input.projectId){let effectiveReplace=input.astDeleteMatch?"":input.replaceQuery,raw=await searchAstWorkspace(input.projectId,{pattern:input.query,...input.showReplace?{rewrite:effectiveReplace}:{},language:input.astLanguage,include:inc||void 0,exclude:exc||void 0,maxMatches:120},input.signal);return{result:mapAstSearchResponseToSearchResult(raw),executedParams:{engine:"ast",query:input.query,caseSensitive:!0,wholeWord:!1,useRegex:!1,includePattern:inc,excludePattern:exc,astLanguage:input.astLanguage,astReplaceQuery:input.showReplace?effectiveReplace:"",astDeleteMatch:input.astDeleteMatch}}}return{result:await input.sdk.worker.call("search.grep",{query:input.query,caseSensitive:input.caseSensitive,wholeWord:input.wholeWord,regex:input.useRegex,include:inc||void 0,exclude:exc||void 0,maxMatches:120},{projectId:input.projectId}),executedParams:{engine:"text",query:input.query,caseSensitive:input.caseSensitive,wholeWord:input.wholeWord,useRegex:input.useRegex,includePattern:inc,excludePattern:exc}}}async function syncCleanOpenTabsAfterAstReplace(params){let{changedPaths,projectId,callWorker,getLiveEditorTabs}=params;for(let changedPath of changedPaths){let preTab=getEditorTab(getLiveEditorTabs().state,changedPath);if(!(!preTab||preTab.isDirty))try{let fileData=await callWorker("fs.readFile",{path:changedPath},{projectId}),statData=await callWorker("fs.stat",{path:changedPath},{projectId}).catch(()=>null),liveTabs=getLiveEditorTabs(),postTab=getEditorTab(liveTabs.state,changedPath);if(postTab&&!postTab.isDirty&&typeof fileData?.content=="string"){let mtimeMs=typeof statData?.mtimeMs=="number"&&Number.isFinite(statData.mtimeMs)?statData.mtimeMs:void 0,fileSize=statData?.size!==void 0&&Number.isFinite(Number(statData.size))?Number(statData.size):void 0;liveTabs.markLoaded(changedPath,fileData.content,{mtimeMs,fileSize,forceReload:!0})}}catch{}}}async function runEngineReplace(input){let{getLiveEditorTabs,livePaths,liveSkip,projectId,sdk,t}=input,inc=input.includePattern.trim(),exc=input.excludePattern.trim();if(input.engine==="ast"&&projectId){let effectiveRewrite=input.astDeleteMatch?"":input.replaceQuery,firstLivePath=livePaths[0];if(input.singleMatch&&firstLivePath===void 0){let refreshed3=await runEngineSearch({...input,showReplace:!0});return{summaryMessage:t("search.astReplaceConflict"),toastTone:"warning",toastDurationMs:3200,refreshed:refreshed3}}let astRes=await replaceAstWorkspace(projectId,{pattern:input.query,rewrite:effectiveRewrite,language:input.astLanguage,include:inc||void 0,exclude:exc||void 0,...firstLivePath!==void 0&&input.singleMatch&&input.singleMatch.endLine!==void 0&&input.singleMatch.endColumn!==void 0&&input.singleMatch.expectedText!==void 0?{singleMatch:{path:firstLivePath,line:input.singleMatch.line,column:input.singleMatch.column,endLine:input.singleMatch.endLine,endColumn:input.singleMatch.endColumn,expectedText:input.singleMatch.expectedText}}:{paths:[...livePaths],skipPaths:[...liveSkip]}}),summaryMessage2,toastTone="info",toastDurationMs=2200;if(astRes.conflict)summaryMessage2=t("search.astReplaceConflict"),toastTone="warning",toastDurationMs=3200;else{await syncCleanOpenTabsAfterAstReplace({changedPaths:astRes.changedPaths,projectId,callWorker:(method,payload,opts)=>sdk.worker.call(method,payload,opts),getLiveEditorTabs});let dirtySkippedSet2=new Set([...liveSkip,...astRes.skippedPaths]),hasSkips2=dirtySkippedSet2.size>0;summaryMessage2=hasSkips2?t("search.replacedWithSkips",{count:astRes.replacements,files:astRes.filesChanged,notes:t("search.skipDirtyNote",{count:dirtySkippedSet2.size})}):t("search.replacedDone",{count:astRes.replacements,files:astRes.filesChanged}),toastTone=hasSkips2?"warning":"info",toastDurationMs=hasSkips2?3400:2200}let refreshed2=await runEngineSearch({...input,showReplace:!0});return{summaryMessage:summaryMessage2,toastTone,toastDurationMs,refreshed:refreshed2}}let res=await sdk.worker.call("search.replace",{query:input.query,replacement:input.replaceQuery,caseSensitive:input.caseSensitive,wholeWord:input.wholeWord,regex:input.useRegex,paths:[...livePaths],skipPaths:[...liveSkip],singleMatch:input.singleMatch},{projectId}),liveTabs=getLiveEditorTabs();for(let replaced of res.replacedFiles??[]){let openTab=getEditorTab(liveTabs.state,replaced.path);openTab&&!openTab.isDirty&&liveTabs.markLoaded(replaced.path,replaced.content,{mtimeMs:replaced.mtimeMs,fileSize:replaced.fileSize,forceReload:!0})}let dirtySkippedSet=new Set([...liveSkip,...(res.skippedFiles??[]).filter(f=>f.reason==="dirty-tab").map(f=>f.path)]),otherSkippedCount=(res.skippedFiles??[]).filter(f=>f.reason!=="dirty-tab").length,skipNotes=[];dirtySkippedSet.size>0&&skipNotes.push(t("search.skipDirtyNote",{count:dirtySkippedSet.size})),otherSkippedCount>0&&skipNotes.push(t("search.skipOtherNote",{count:otherSkippedCount}));let hasSkips=skipNotes.length>0,summaryMessage=hasSkips?t("search.replacedWithSkips",{count:res.totalReplacements,files:res.replacedFiles.length,notes:skipNotes.join(", ")}):t("search.replacedDone",{count:res.totalReplacements,files:res.replacedFiles.length}),refreshed=await runEngineSearch(input);return{summaryMessage,toastTone:hasSkips?"warning":"info",toastDurationMs:hasSkips?3400:2200,refreshed}}function computeIsSearchResultStale(input){let{result,executedParams,isAstEngine}=input;return!result||!executedParams?!1:(executedParams.engine??"text")!==input.engine||executedParams.query!==input.query.trim()||executedParams.includePattern!==input.includePattern.trim()||executedParams.excludePattern!==input.excludePattern.trim()||(isAstEngine?executedParams.astLanguage!==input.astLanguage||input.showReplace&&((executedParams.astReplaceQuery??"")!==(input.astDeleteMatch?"":input.replaceQuery)||!!executedParams.astDeleteMatch!==input.astDeleteMatch):executedParams.caseSensitive!==input.caseSensitive||executedParams.wholeWord!==input.wholeWord||executedParams.useRegex!==input.useRegex)}function groupSearchMatches(result){let map=new Map,matches=Array.isArray(result?.matches)?result.matches:[];for(let m of matches){let list=map.get(m.path)??[];list.push(m),map.set(m.path,list)}return[...map.entries()]}function flattenGroupedMatches(grouped){let out=[];for(let[,list]of grouped)for(let m of list)out.push(m);return out}function buildFlatMatchIndexMap(flatMatches){let map=new Map;return flatMatches.forEach((m,idx)=>map.set(`${m.path}:${m.line}:${m.column}`,idx)),map}import{useCallback as useCallback35}from"react";function useWorkspaceReplace({engine,projectId,sdk,query,showReplace,replaceQuery,astLanguage,astDeleteMatch,caseSensitive,wholeWord,useRegex,includePattern,excludePattern,replacing,grouped,dirtyTabSet,result,searchPanel,editorTabsRef,searchGenRef,astAbortRef,setReplacing,setPendingReplaceAll,setReplaceSummary}){let{t}=usePluginI18n(),performReplace=useCallback35(async options=>{let q=query.trim();if(!q||replacing||options.paths.length===0)return;let liveDirtySet=new Set(editorTabsRef.current.state.tabs.filter(tab=>tab.isDirty).map(tab=>tab.path)),liveSkip=new Set(options.skipPaths??[]),livePaths=[];for(let p of options.paths)liveDirtySet.has(p)?liveSkip.add(p):livePaths.push(p);if(livePaths.length===0){let msg=t("search.skippedAllDirty");setPendingReplaceAll(null),setReplaceSummary(msg),sdk.ui.toast({message:msg,tone:"warning",durationMs:2800});return}let gen=++searchGenRef.current;astAbortRef.current?.abort(),setReplacing(!0),setPendingReplaceAll(null),searchPanel.setError("");try{let out=await runEngineReplace({engine,projectId,sdk,query:q,showReplace,replaceQuery,astLanguage,astDeleteMatch,caseSensitive,wholeWord,useRegex,includePattern,excludePattern,livePaths,liveSkip,getLiveEditorTabs:()=>editorTabsRef.current,singleMatch:options.singleMatch,t});if(searchGenRef.current!==gen)return;setReplaceSummary(out.summaryMessage),sdk.ui.toast({message:out.summaryMessage,tone:out.toastTone,durationMs:out.toastDurationMs}),searchPanel.setResult(out.refreshed.result,out.refreshed.executedParams)}catch(err){if(searchGenRef.current!==gen)return;let message=err instanceof Error?err.message:String(err);searchPanel.setError(message),sdk.ui.toast({message,tone:"error",durationMs:3200})}finally{searchGenRef.current===gen&&setReplacing(!1)}},[astAbortRef,astDeleteMatch,astLanguage,caseSensitive,editorTabsRef,engine,excludePattern,includePattern,projectId,query,replaceQuery,replacing,sdk,searchGenRef,searchPanel,setPendingReplaceAll,setReplaceSummary,setReplacing,showReplace,t,useRegex,wholeWord]);return{performReplace,handleRequestReplaceAll:()=>{if(grouped.length===0||!query.trim()||replacing)return;let eligiblePaths=[],dirtyPaths=[],eligibleMatchCount=0;for(let[filePath,list]of grouped)dirtyTabSet.has(filePath)?dirtyPaths.push(filePath):(eligiblePaths.push(filePath),eligibleMatchCount+=list.length);setPendingReplaceAll({eligiblePaths,dirtyPaths,eligibleMatchCount,truncated:!!result?.truncated,truncatedReason:result?.truncatedReason??null})},handleReplaceSingleFile:filePath=>{if(dirtyTabSet.has(filePath)){let msg=t("search.skippedSingleDirty",{name:basename(filePath)});setReplaceSummary(msg),sdk.ui.toast({message:msg,tone:"warning",durationMs:2800});return}performReplace({paths:[filePath]})},handleReplaceSingleMatch:match=>{if(dirtyTabSet.has(match.path)){let msg=t("search.skippedSingleDirty",{name:basename(match.path)});setReplaceSummary(msg),sdk.ui.toast({message:msg,tone:"warning",durationMs:2800});return}performReplace({paths:[match.path],singleMatch:{line:match.line,column:match.column,endLine:match.endLine,endColumn:match.endColumn,expectedText:match.matchText}})}}}function useWorkspaceSearchController({projectId,sdk,actions}){let{t}=usePluginI18n(),searchPanel=actions.useWorkspaceSearch(projectId),editorTabs=actions.useEditorTabs(projectId),{engine,astLanguage,astLanguageAuto,astDeleteMatch,query,replaceQuery,caseSensitive,wholeWord,useRegex,includePattern,excludePattern,showReplace,showFilters,executedParams,result,error}=searchPanel.state,isAstEngine=engine==="ast",[loading,setLoading]=useState40(!1),[replacing,setReplacing]=useState40(!1),[pendingReplaceAll,setPendingReplaceAll]=useState40(null),[replaceSummary,setReplaceSummary]=useState40(""),[activeMatchIndex,setActiveMatchIndex]=useState40(-1),[astRuleModalOpen,setAstRuleModalOpen]=useState40(!1),searchGenRef=useRef35(0),astAbortRef=useRef35(null),lastEngineRef=useRef35(engine),searchInputRef=useRef35(null),replaceInputRef=useRef35(null),resultsRef=useRef35(null),queryRef=useRef35(query);queryRef.current=query;let confirmCancelRef=useRef35(null),editorTabsRef=useRef35(editorTabs);editorTabsRef.current=editorTabs,useEffect42(()=>(searchGenRef.current+=1,astAbortRef.current?.abort(),setLoading(!1),setReplacing(!1),setPendingReplaceAll(null),setReplaceSummary(""),setAstRuleModalOpen(!1),()=>{searchGenRef.current+=1,astAbortRef.current?.abort()}),[projectId]);let activeEditorPath=editorTabs.state.activePath;useEffect42(()=>{if(!astLanguageAuto||!activeEditorPath)return;let inferred=inferAstSearchLanguageFromPath(activeEditorPath);inferred!==astLanguage&&searchPanel.setAstLanguage(inferred,!0)},[activeEditorPath,astLanguage,astLanguageAuto,searchPanel]);let dirtyTabSet=useMemo27(()=>{let set=new Set;for(let tab of editorTabs.state.tabs)tab.isDirty&&set.add(tab.path);return set},[editorTabs.state.tabs]),isResultStale=computeIsSearchResultStale({result,executedParams,engine,isAstEngine,query,replaceQuery,includePattern,excludePattern,astLanguage,astDeleteMatch,showReplace,caseSensitive,wholeWord,useRegex});useEffect42(()=>{isResultStale&&pendingReplaceAll&&setPendingReplaceAll(null)},[isResultStale,pendingReplaceAll]),useEffect42(()=>{syncTextareaHeight(searchInputRef.current)},[query]),useEffect42(()=>{showReplace&&syncTextareaHeight(replaceInputRef.current)},[replaceQuery,showReplace]),useEffect42(()=>{pendingReplaceAll&&requestAnimationFrame(()=>confirmCancelRef.current?.focus())},[pendingReplaceAll]);let executeSearch=useCallback36(async(explicitQuery,overrides)=>{let q=(explicitQuery??query).trim();if(!q)return;if(isAstEngine){if(!projectId)return;if(isOverlyBroadAstPatternClient(q)){searchPanel.setError(t("search.astBroadPattern"));return}}let gen=++searchGenRef.current;astAbortRef.current?.abort();let controller=isAstEngine?new AbortController:null;astAbortRef.current=controller,setLoading(!0),setPendingReplaceAll(null),searchPanel.setError("");try{let out=await runEngineSearch({engine,projectId,sdk,query:q,showReplace,replaceQuery:overrides?.replace??replaceQuery,astLanguage,astDeleteMatch:overrides?.deleteMatch??astDeleteMatch,caseSensitive,wholeWord,useRegex,includePattern,excludePattern,signal:controller?.signal});if(searchGenRef.current!==gen||controller?.signal.aborted)return;searchPanel.setResult(out.result,out.executedParams)}catch(err){if(searchGenRef.current!==gen||controller?.signal.aborted)return;searchPanel.setError(err instanceof Error?err.message:String(err))}finally{searchGenRef.current===gen&&setLoading(!1)}},[astDeleteMatch,astLanguage,caseSensitive,engine,excludePattern,includePattern,isAstEngine,projectId,query,replaceQuery,sdk,searchPanel,showReplace,t,useRegex,wholeWord]);useEffect42(()=>{lastEngineRef.current!==engine&&(lastEngineRef.current=engine,setActiveMatchIndex(-1),query.trim()&&executeSearch(query))},[engine,executeSearch,query]),useEffect42(()=>{if(!isAstEngine||!showReplace||!result||!executedParams||(executedParams.engine??"text")!=="ast"||executedParams.query!==query.trim()||executedParams.astLanguage!==astLanguage||executedParams.includePattern!==includePattern.trim()||executedParams.excludePattern!==excludePattern.trim())return;let targetReplace=astDeleteMatch?"":replaceQuery;if((executedParams.astReplaceQuery??"")===targetReplace&&!!executedParams.astDeleteMatch===astDeleteMatch)return;let timer=window.setTimeout(()=>{executeSearch()},260);return()=>window.clearTimeout(timer)},[astDeleteMatch,astLanguage,executeSearch,excludePattern,executedParams,includePattern,isAstEngine,query,replaceQuery,result,showReplace]);let runSearch=e=>{e?.preventDefault(),setReplaceSummary(""),executeSearch()},grouped=useMemo27(()=>groupSearchMatches(result),[result]),flatMatches=useMemo27(()=>flattenGroupedMatches(grouped),[grouped]),flatMatchIndexByKey=useMemo27(()=>buildFlatMatchIndexMap(flatMatches),[flatMatches]);useEffect42(()=>{setActiveMatchIndex(-1)},[result,projectId]),useEffect42(()=>actions.subscribeFocusSearch(opts=>{let input=searchInputRef.current;if(!(!input||input.offsetParent===null)){if(opts?.showReplace&&(searchPanel.setShowReplace(!0),setPendingReplaceAll(null),queryRef.current.trim())){requestAnimationFrame(()=>{let rep=replaceInputRef.current;rep&&rep.offsetParent!==null?(rep.focus(),rep.select()):(input.focus(),input.select())});return}input.focus(),input.select()}}),[actions,searchPanel]),useEffect42(()=>{activeMatchIndex<0||!resultsRef.current||resultsRef.current.querySelector('[data-active="true"]')?.scrollIntoView({block:"nearest"})},[activeMatchIndex]);let handleSearchKeyDown=useCallback36((event,fromInput)=>{if(pendingReplaceAll)return;if(fromInput&&event.key==="Enter"){if(event.shiftKey||event.altKey||event.ctrlKey||event.metaKey)return;if(activeMatchIndex<0){event.preventDefault(),setReplaceSummary(""),executeSearch();return}}if(fromInput&&activeMatchIndex<0&&(event.key==="ArrowUp"||event.key==="ArrowDown")&&queryRef.current.includes(`
`))return;let nav=resolveListNavigationKey(event.key,activeMatchIndex,flatMatches.length);if(nav.action==="move")event.preventDefault(),setActiveMatchIndex(nav.nextIndex);else if(nav.action==="select"){let match=flatMatches[nav.nextIndex];match&&(event.preventDefault(),actions.openFileSurface(match.path,match.line,match.column,projectId))}else nav.action==="escape"&&(event.preventDefault(),activeMatchIndex>=0?(setActiveMatchIndex(-1),searchInputRef.current?.focus()):focusMonacoEditorInput())},[actions,activeMatchIndex,executeSearch,flatMatches,pendingReplaceAll,projectId]),{performReplace,handleRequestReplaceAll,handleReplaceSingleFile,handleReplaceSingleMatch}=useWorkspaceReplace({engine,projectId,sdk,query,showReplace,replaceQuery,astLanguage,astDeleteMatch,caseSensitive,wholeWord,useRegex,includePattern,excludePattern,replacing,grouped,dirtyTabSet,result,searchPanel,editorTabsRef,searchGenRef,astAbortRef,setReplacing,setPendingReplaceAll,setReplaceSummary}),handleApplyAstPreset=preset=>{setActiveMatchIndex(-1),setReplaceSummary(""),searchPanel.setQuery(preset.pattern),searchPanel.setReplaceQuery(preset.replace),searchPanel.setAstDeleteMatch(!1),preset.replace&&!showReplace&&searchPanel.setShowReplace(!0),executeSearch(preset.pattern,{replace:preset.replace,deleteMatch:!1})},handleSwitchEngine=(nextEngine,opts)=>{astAbortRef.current?.abort(),setPendingReplaceAll(null),setReplaceSummary(""),searchPanel.setEngine(nextEngine,opts)},hasActiveFilters=!!(includePattern.trim()||excludePattern.trim()),totalMatches=result?.matches?.length??0,showRegexMisuseHint=isAstEngine&&detectRegexMisuseInAstPattern(query),firstMatchedItem=flatMatches[0]??null;return{t,searchPanel,engine,astLanguage,astLanguageAuto,astDeleteMatch,query,replaceQuery,caseSensitive,wholeWord,useRegex,includePattern,excludePattern,showReplace,showFilters,result,error,isAstEngine,loading,replacing,pendingReplaceAll,setPendingReplaceAll,replaceSummary,setReplaceSummary,activeMatchIndex,setActiveMatchIndex,astRuleModalOpen,setAstRuleModalOpen,searchInputRef,replaceInputRef,resultsRef,confirmCancelRef,dirtyTabSet,isResultStale,grouped,flatMatchIndexByKey,hasActiveFilters,totalMatches,showRegexMisuseHint,firstMatchedItem,runSearch,handleSearchKeyDown,performReplace,handleRequestReplaceAll,handleReplaceSingleFile,handleReplaceSingleMatch,handleApplyAstPreset,handleSwitchEngine}}import{jsx as jsx66,jsxs as jsxs60}from"react/jsx-runtime";function WorkspaceSearchSurface({projectId,sdk,actions,variant="surface"}){let ctrl=useWorkspaceSearchController({projectId,sdk,actions}),{t,searchPanel}=ctrl;return jsxs60("div",{"data-plugin-id":PLUGIN_ID,className:variant==="sidebar"?"ce-surface ce-surface--sidebar-search":"ce-surface",children:[jsx66(SearchEngineSwitch,{engine:ctrl.engine,onChange:ctrl.handleSwitchEngine}),jsx66(WorkspaceSearchForm,{isAstEngine:ctrl.isAstEngine,query:ctrl.query,replaceQuery:ctrl.replaceQuery,showReplace:ctrl.showReplace,showFilters:ctrl.showFilters,astLanguage:ctrl.astLanguage,astLanguageAuto:ctrl.astLanguageAuto,astDeleteMatch:ctrl.astDeleteMatch,caseSensitive:ctrl.caseSensitive,wholeWord:ctrl.wholeWord,useRegex:ctrl.useRegex,includePattern:ctrl.includePattern,excludePattern:ctrl.excludePattern,hasActiveFilters:ctrl.hasActiveFilters,showRegexMisuseHint:ctrl.showRegexMisuseHint,loading:ctrl.loading,replacing:ctrl.replacing,isResultStale:ctrl.isResultStale,groupedCount:ctrl.grouped.length,activeMatchIndex:ctrl.activeMatchIndex,searchInputRef:ctrl.searchInputRef,replaceInputRef:ctrl.replaceInputRef,onSubmit:ctrl.runSearch,onToggleReplace:()=>{searchPanel.setShowReplace(!ctrl.showReplace),ctrl.setPendingReplaceAll(null)},onQueryChange:val=>{ctrl.setActiveMatchIndex(-1),searchPanel.setQuery(val)},onClearQuery:()=>{ctrl.setActiveMatchIndex(-1),ctrl.setPendingReplaceAll(null),ctrl.setReplaceSummary(""),searchPanel.setQuery(""),ctrl.searchInputRef.current?.focus()},onSearchKeyDown:e=>ctrl.handleSearchKeyDown(e,!0),onReplaceQueryChange:val=>{ctrl.astDeleteMatch&&searchPanel.setAstDeleteMatch(!1),searchPanel.setReplaceQuery(val)},onClearReplaceQuery:()=>{searchPanel.setReplaceQuery(""),ctrl.replaceInputRef.current?.focus()},onToggleAstDeleteMatch:()=>searchPanel.setAstDeleteMatch(!ctrl.astDeleteMatch),onRequestReplaceAll:ctrl.handleRequestReplaceAll,onSwitchToRegex:()=>ctrl.handleSwitchEngine("text",{carryQuery:ctrl.query,enableRegex:!0}),onAstLanguageChange:lang=>searchPanel.setAstLanguage(lang,!1),onToggleCase:()=>searchPanel.setCaseSensitive(!ctrl.caseSensitive),onToggleWholeWord:()=>searchPanel.setWholeWord(!ctrl.wholeWord),onToggleRegex:()=>searchPanel.setUseRegex(!ctrl.useRegex),onToggleFilters:()=>searchPanel.setShowFilters(!ctrl.showFilters),onApplyAstPreset:ctrl.handleApplyAstPreset,onIncludeChange:searchPanel.setIncludePattern,onExcludeChange:searchPanel.setExcludePattern}),ctrl.pendingReplaceAll&&jsx66(ReplaceAllConfirmBanner,{pending:ctrl.pendingReplaceAll,replacing:ctrl.replacing,cancelRef:ctrl.confirmCancelRef,onCancel:()=>ctrl.setPendingReplaceAll(null),onConfirm:()=>{ctrl.pendingReplaceAll&&ctrl.performReplace({paths:ctrl.pendingReplaceAll.eligiblePaths,skipPaths:ctrl.pendingReplaceAll.dirtyPaths})}}),ctrl.error&&jsx66("div",{className:"ce-error",role:"alert",children:ctrl.error}),ctrl.replaceSummary&&!ctrl.error&&jsx66("div",{className:"ce-search-replace-status",role:"status",children:ctrl.replaceSummary}),ctrl.isAstEngine&&ctrl.result?.binaryUnavailable&&jsx66("div",{className:"ce-ast-inline-hint",role:"status",children:jsx66("span",{className:"ce-ast-inline-hint-text",children:t("search.astBinaryUnavailable")})}),jsxs60("div",{className:"ce-search-summary ce-search-summary--with-actions",children:[jsx66("span",{children:ctrl.result?`${t("search.summary",{matches:ctrl.totalMatches,files:ctrl.grouped.length,scanned:ctrl.result.scannedFiles||0})}${ctrl.result.truncated?t("search.summaryCapped"):""}${ctrl.isResultStale?t("search.summaryStale"):""}`:t("search.tip")}),ctrl.isAstEngine&&jsx66(SaveAsAstRuleButton,{disabled:!ctrl.query.trim()||!projectId,onClick:()=>ctrl.setAstRuleModalOpen(!0)})]}),ctrl.isAstEngine&&!ctrl.query.trim()&&!ctrl.result&&!ctrl.loading&&!ctrl.error?jsx66(AstEmptyPresetsView,{language:ctrl.astLanguage,onApplyPreset:ctrl.handleApplyAstPreset}):jsx66(SearchResultsTree,{resultsRef:ctrl.resultsRef,grouped:ctrl.grouped,dirtyTabSet:ctrl.dirtyTabSet,flatMatchIndexByKey:ctrl.flatMatchIndexByKey,activeMatchIndex:ctrl.activeMatchIndex,showReplace:ctrl.showReplace,replaceQuery:ctrl.replaceQuery,caseSensitive:ctrl.caseSensitive,isAstEngine:ctrl.isAstEngine,replacing:ctrl.replacing,isResultStale:ctrl.isResultStale,onKeyDown:e=>ctrl.handleSearchKeyDown(e,!1),onHoverMatch:ctrl.setActiveMatchIndex,onOpenMatch:(m,flatIdx)=>{flatIdx>=0&&ctrl.setActiveMatchIndex(flatIdx),actions.openFileSurface(m.path,m.line,m.column,projectId)},onReplaceFile:ctrl.handleReplaceSingleFile,onReplaceMatch:ctrl.handleReplaceSingleMatch}),ctrl.astRuleModalOpen&&jsx66(AstRulesModal,{projectId,initialTab:"builder",initialDraft:buildAstRuleDraftFromSearch({pattern:ctrl.query,replaceQuery:ctrl.replaceQuery,language:ctrl.astLanguage,deleteMatch:ctrl.astDeleteMatch,firstMatch:ctrl.firstMatchedItem}),onClose:()=>ctrl.setAstRuleModalOpen(!1)})]})}import{jsx as jsx67}from"react/jsx-runtime";var cleanupStyles=null,cleanupDisposables=[],quickOpenListeners=new Set,focusSearchListeners=new Set,focusOutlineListeners=new Set,revealInExplorerListeners=new Set,aiInlineFixListeners=new Set;function activate(sdk){setCodeExplorerHostUi(sdk),cleanupStyles=injectStyles(),cleanupDisposables=[];let diagnostics=createDiagnosticsRuntime(sdk),ensureAiTouched=()=>{},editorGroups=createEditorGroupsRuntime(sdk,projectId=>ensureAiTouched(projectId)),aiTouched=createAiTouchedRuntime(sdk,editorGroups.syncOpenTabsFromDisk);ensureAiTouched=aiTouched.ensureAiTouchedChannel;let panels=createWorkspacePanelsRuntime(sdk);cleanupDisposables.push(()=>{diagnostics.dispose(),editorGroups.dispose(),aiTouched.dispose(),panels.dispose()});let actions={openFileSurface(filePath,highlightLine,highlightColumn,projectId){projectId!==void 0&&editorGroups.openFileInProjectGroup(projectId,filePath,highlightLine,highlightColumn),sdk.ui.openSurface({surfaceId:"code-viewer",resourceKey:CODE_EDITOR_RESOURCE_KEY,title:"Code Editor",params:{path:filePath,...projectId?{projectId}:{},...highlightLine?{highlightLine}:{},...highlightColumn?{highlightColumn}:{}}})},prefetchFileContent(filePath,projectId){!filePath||classifyEditorFile(filePath).isMedia||sdk.ui.getFileViewers?.(filePath).some(v=>v.binary)||sdk.workbench?.files?.prefetchContent?.({path:filePath,projectId})},openDiffSurface(filePath){executeOpenDiffDelegation(sdk.commands?.execute,sdk.ui.toast,filePath)},openSearchSurface(){sdk.ui.openSurface({surfaceId:"workspace-search",resourceKey:"workspace-search",title:"Code Search"})},usePinnedFiles:panels.usePinnedFiles,renamePinnedPath(projectId,fromPath,toPath){panels.updatePinnedList(projectId,prev=>remapPinnedPaths(prev,fromPath,toPath))},removePinnedByPrefix(projectId,targetPath){panels.updatePinnedList(projectId,prev=>removePinnedByPrefix(prev,targetPath))},useProjectDiagnostics:diagnostics.useProjectDiagnostics,reportEditorDiagnostics:diagnostics.reportEditorDiagnostics,useEditorTabs:editorGroups.useEditorTabs,useNavigationHistory:editorGroups.useNavigationHistory,useReferencesPanel:panels.useReferencesPanel,useWorkspaceSearch:panels.useWorkspaceSearch,subscribeQuickOpen(listener){return quickOpenListeners.add(listener),()=>{quickOpenListeners.delete(listener)}},subscribeFocusSearch(listener){return focusSearchListeners.add(listener),()=>{focusSearchListeners.delete(listener)}},subscribeFocusOutline(listener){return focusOutlineListeners.add(listener),()=>{focusOutlineListeners.delete(listener)}},revealPathInExplorer(filePath){if(filePath){sdk.ui.focusSlot?.("ide-sidebar","explorer");for(let listener of revealInExplorerListeners)try{listener(filePath)}catch{}}},subscribeRevealInExplorer(listener){return revealInExplorerListeners.add(listener),()=>{revealInExplorerListeners.delete(listener)}},useAiTouchedFiles:aiTouched.useAiTouchedFiles,clearAiTouchedFiles:aiTouched.clearAiTouchedFiles,requestAiInlineFix(projectId,filePath,diagnostic){let request={projectId,filePath,diagnostic};for(let listener of aiInlineFixListeners)try{listener(request)}catch{}},subscribeAiInlineFix(listener){return aiInlineFixListeners.add(listener),()=>{aiInlineFixListeners.delete(listener)}}},renderFileTree=props=>jsx67(FileTreeSidebar,{...props,sdk,actions}),renderSidebarSearch=props=>jsx67(WorkspaceSearchSurface,{projectId:props.projectId,sdk,actions,variant:"sidebar"}),renderExtensionsSidebar=props=>jsx67(ExtensionsSidebar,{...props,sdk}),renderProblemsPanel=props=>jsx67(ProblemsPanelSlot,{...props,sdk,actions}),renderBranchStatus=props=>jsx67(BranchStatusBar,{...props,sdk,actions}),renderQuickOpen=props=>jsx67(QuickOpenPalette,{...props,sdk,actions}),renderCodeViewer=props=>jsx67(CodeViewerSurface,{...props,sdk,actions}),renderWorkspaceSearch=props=>jsx67(WorkspaceSearchSurface,{projectId:props.projectId,sdk,actions,variant:"surface"}),initialLocale=resolvePluginLocale(),slotLabel=key=>formatPluginMessage(initialLocale,key),emitFocusListeners=listeners=>{let notify=()=>{for(let listener of listeners)try{listener()}catch{}};typeof requestAnimationFrame=="function"?requestAnimationFrame(notify):notify()},triggerFocusSearch=(showReplace=!1)=>{sdk.ui.focusSlot?.("ide-sidebar","workspace-search")||actions.openSearchSurface();let notify=()=>{for(let listener of focusSearchListeners)try{listener({showReplace})}catch{}};typeof requestAnimationFrame=="function"?requestAnimationFrame(notify):notify()},triggerFocusOutline=()=>{sdk.ui.focusSlot?.("ide-sidebar","file-tree"),emitFocusListeners(focusOutlineListeners)};if(typeof window<"u"){let onGlobalKeyDown=event=>{let action=matchIdeShortcut(event,void 0,sdk.workbench.getShortcutPreferences?.());if(!(!action||!isWorkbenchVisibleInDom()||isModalDialogOpenInDom())){if(action==="focus-extensions"){let mdSelector='[data-atelier-markdown-editing="true"]:not([data-atelier-vim-blocking="true"])';if(event.target instanceof Element&&event.target.closest(mdSelector)!==null||document.activeElement instanceof Element&&document.activeElement.closest(mdSelector)!==null)return}event.preventDefault(),event.stopPropagation(),action==="focus-search"?triggerFocusSearch(!1):action==="focus-replace"?triggerFocusSearch(!0):action==="focus-outline"?triggerFocusOutline():action==="focus-explorer"?sdk.ui.focusSlot?.("ide-sidebar","file-tree"):action==="focus-problems"?sdk.ui.focusSlot?.("ide-bottom-panel","problems"):action==="focus-extensions"&&sdk.ui.focusSlot?.("ide-sidebar","editor-extensions")}};window.addEventListener("keydown",onGlobalKeyDown,!0),cleanupDisposables.push(()=>{window.removeEventListener("keydown",onGlobalKeyDown,!0)})}cleanupDisposables.push(sdk.ui.registerSlot({id:"file-tree",slot:"ide-sidebar",title:slotLabel("slot.explorer"),label:slotLabel("slot.explorer"),icon:"file-text",order:10,keepAlive:!0,projectScoped:!0,render:renderFileTree}),sdk.ui.registerSlot({id:"workspace-search",slot:"ide-sidebar",title:slotLabel("slot.search"),label:slotLabel("slot.search"),icon:"search",order:20,keepAlive:!0,projectScoped:!0,render:renderSidebarSearch}),sdk.ui.registerSlot({id:"editor-extensions",slot:"ide-sidebar",title:slotLabel("slot.extensions"),label:slotLabel("slot.extensions"),icon:"blocks",order:30,keepAlive:!0,projectScoped:!0,render:renderExtensionsSidebar}),sdk.ui.registerSlot({id:"problems",slot:"ide-bottom-panel",title:slotLabel("slot.problemsFull"),label:slotLabel("slot.problems"),icon:"panel-bottom",order:10,keepAlive:!0,projectScoped:!0,render:renderProblemsPanel}),sdk.ui.registerSlot({id:"branch-status",slot:"status-bar",title:slotLabel("slot.branchStatus"),order:30,render:renderBranchStatus}),sdk.ui.registerSlot({id:"quick-open",slot:"ide-header-actions",title:slotLabel("slot.quickOpen"),order:10,render:renderQuickOpen}),sdk.ui.registerSurface({id:"code-viewer",title:slotLabel("surface.codeViewer"),icon:"file-text",singleton:!0,hostGroup:"ide-main",render:renderCodeViewer}),sdk.ui.registerSurface({id:"workspace-search",title:slotLabel("surface.workspaceSearch"),icon:"search",singleton:!0,hostGroup:"ide-main",render:renderWorkspaceSearch}),sdk.ui.registerCommand({id:"open-diff",title:"Code Explorer: Open Git Diff",titleZh:"\u4EE3\u7801\u5DE5\u4F5C\u53F0\uFF1A\u6253\u5F00 Git \u5DEE\u5F02",description:"Inspect Git changes for the current file in Code Explorer",descriptionZh:"\u5728\u4EE3\u7801\u5DE5\u4F5C\u53F0\u4E2D\u67E5\u770B\u6587\u4EF6\u7684 Git \u53D8\u66F4\u5DEE\u5F02",run:()=>actions.openDiffSurface("")}),sdk.ui.registerCommand({id:"open-search",title:"Code Explorer: Search in Workspace",titleZh:"\u4EE3\u7801\u5DE5\u4F5C\u53F0\uFF1A\u5DE5\u4F5C\u533A\u641C\u7D22",description:"Search text or AST patterns across the workspace",descriptionZh:"\u5728\u5F53\u524D\u9879\u76EE\u4E2D\u641C\u7D22\u6587\u672C\u6216 AST \u7ED3\u6784\u4EE3\u7801",run:()=>triggerFocusSearch(!1)}),sdk.ui.registerCommand({id:"open-replace",title:"Code Explorer: Replace in Workspace",titleZh:"\u4EE3\u7801\u5DE5\u4F5C\u53F0\uFF1A\u5DE5\u4F5C\u533A\u66FF\u6362",description:"Find and replace across files in the workspace",descriptionZh:"\u5728\u5F53\u524D\u9879\u76EE\u4E2D\u6279\u91CF\u67E5\u627E\u5E76\u66FF\u6362\u4EE3\u7801",run:()=>triggerFocusSearch(!0)}),sdk.ui.registerCommand({id:"focus-outline",title:"Code Explorer: Go to Symbol in Outline",titleZh:"\u4EE3\u7801\u5DE5\u4F5C\u53F0\uFF1A\u8DF3\u8F6C\u4EE3\u7801\u7B26\u53F7",description:"Jump to functions, classes, and symbols in the outline",descriptionZh:"\u5728\u6587\u4EF6\u5927\u7EB2\u4E2D\u5FEB\u901F\u5B9A\u4F4D\u51FD\u6570\u3001\u7C7B\u4E0E\u7B26\u53F7",run:()=>triggerFocusOutline()}),sdk.ui.registerCommand({id:"quick-open",title:"Code Explorer: Quick Open File",titleZh:"\u4EE3\u7801\u5DE5\u4F5C\u53F0\uFF1A\u5FEB\u901F\u6253\u5F00\u6587\u4EF6",description:"Fuzzy-search and open project files by name",descriptionZh:"\u6309\u6587\u4EF6\u540D\u6A21\u7CCA\u641C\u7D22\u5E76\u6253\u5F00\u9879\u76EE\u6587\u4EF6",run:()=>{for(let listener of quickOpenListeners)try{listener()}catch{}}}))}function deactivate(){clearCodeExplorerHostUi(),quickOpenListeners.clear(),focusSearchListeners.clear(),focusOutlineListeners.clear(),aiInlineFixListeners.clear();for(let dispose of cleanupDisposables)try{dispose()}catch{}cleanupDisposables=[],cleanupStyles?.(),cleanupStyles=null}export{activate,deactivate};
