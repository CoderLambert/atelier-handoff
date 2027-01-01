/**
 * @file 装配工作台翻译、语言切换和错误展示。
 * @implementation 按错误码映射子任务停止与其他请求失败提示，统一装配工作台翻译、语言切换和偏好保存。
 * @updated 2027-01-01T20:36:00+08:00
 */
import { STORAGE_KEYS } from '@/app/storage-keys';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { desktopUiLanguageClient, isDesktopUiLanguageAvailable } from '@/desktop-rpc/ui-language';
import { catalogs, createUiI18n, type UiNamespace } from '@shared/i18n';
import {
  defaultUiLocale,
  resolveUiLocale,
  uiLocaleSchema,
  type UiLocale,
} from '@shared/i18n/locale';

export type { UiLocale } from '@shared/i18n/locale';

const storageKey = STORAGE_KEYS.uiLanguage;
export const uiI18n = createUiI18n(defaultUiLocale);

async function withDeadline<T>(result: Promise<T>): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    return await Promise.race([
      result,
      new Promise<never>((_resolve, reject) => {
        timer = setTimeout(() => reject(new Error('UI_LANGUAGE_READ_TIMEOUT')), 1500);
      }),
    ]);
  } finally {
    clearTimeout(timer);
  }
}

export async function initializeUiLanguage(): Promise<void> {
  let locale: UiLocale = defaultUiLocale;
  try {
    locale = resolveUiLocale(
      isDesktopUiLanguageAvailable()
        ? await withDeadline(desktopUiLanguageClient.get())
        : localStorage.getItem(storageKey),
    );
  } catch {
    // An unreadable preference still allows the workspace to open in its default language.
  }
  await uiI18n.changeLanguage(locale);
  applyDocumentLanguage();
  uiI18n.on('languageChanged', applyDocumentLanguage);
}

export function getUiLocale(): UiLocale {
  return resolveUiLocale(uiI18n.resolvedLanguage ?? uiI18n.language);
}

function applyDocumentLanguage(): void {
  document.documentElement.lang = getUiLocale();
  document.title = getTranslator('common')('app.title');
}

export function useUiTranslation<Namespace extends UiNamespace>(namespace: Namespace) {
  const { t } = useTranslation(namespace, { i18n: uiI18n, useSuspense: false });
  return { t, locale: getUiLocale() };
}

export function getTranslator<Namespace extends UiNamespace>(namespace: Namespace) {
  return uiI18n.getFixedT(null, namespace);
}

type CatalogKey<Namespace extends UiNamespace> = Namespace extends UiNamespace
  ? Extract<keyof (typeof catalogs)[Namespace], string>
  : never;

function isCatalogKey<Namespace extends UiNamespace>(
  namespace: Namespace,
  key: string,
): key is CatalogKey<Namespace> {
  return Object.hasOwn(catalogs[namespace], key);
}

function isUiNamespace(value: string): value is UiNamespace {
  return Object.hasOwn(catalogs, value);
}

/**
 * Translate a key that only exists at runtime after validating it against the
 * single shared catalog, so callers never need `t(key as never)`.
 *
 * Limitations: supports flat catalog keys and `{{var}}` interpolation only (no
 * i18next pluralization or `$t(...)` nesting). Because this reads `uiI18n`
 * imperatively, React components calling it must still subscribe via
 * `useUiTranslation(...)` (or depend on `locale`) to re-render on language change.
 */
export function translateDynamic(
  namespace: UiNamespace,
  key: string,
  params?: Record<string, string | number>,
): string {
  if (!isCatalogKey(namespace, key)) return key;
  // i18next's typed `t()` cannot accept a union of runtime-resolved keys, so
  // read the validated catalog entry and run it through the same interpolator.
  const locale = getUiLocale();
  const raw: unknown =
    uiI18n.getResource(locale, namespace, key) ??
    uiI18n.getResource(defaultUiLocale, namespace, key);
  if (typeof raw !== 'string') return key;
  if (!params) return raw;
  return uiI18n.services.interpolator.interpolate(
    raw,
    params,
    locale,
    uiI18n.options.interpolation ?? {},
  );
}

/** Translate a namespaced message key such as `git:action.pull`. */
export function translateUiMessage(key: string, params?: Record<string, string | number>): string {
  const separator = key.indexOf(':');
  if (separator < 0) return translateDynamic('common', key, params);
  const namespace = key.slice(0, separator);
  const messageKey = key.slice(separator + 1);
  if (!isUiNamespace(namespace) || messageKey.length === 0) return key;
  return translateDynamic(namespace, messageKey, params);
}

export function useUiLanguage() {
  const { locale, t } = useUiTranslation('common');
  const [pending, setPending] = useState(false);
  const [failed, setFailed] = useState(false);
  async function saveLocale(next: UiLocale): Promise<void> {
    if (pending) return;
    setPending(true);
    setFailed(false);
    try {
      const requested = uiLocaleSchema.parse(next);
      if (isDesktopUiLanguageAvailable()) {
        const saved = uiLocaleSchema.parse(await desktopUiLanguageClient.set(requested));
        await uiI18n.changeLanguage(saved);
      } else {
        localStorage.setItem(storageKey, requested);
        await uiI18n.changeLanguage(requested);
      }
    } catch {
      setFailed(true);
    } finally {
      setPending(false);
    }
  }
  return { locale, saveLocale, pending, error: failed ? t('language.saveFailed') : null };
}

const errors = new Map<string, keyof typeof import('@shared/i18n/catalogs/common').common>([
  ['TEXT_ENHANCEMENT_TIMEOUT', 'enhancement.timeout'],
  ['TEXT_ENHANCEMENT_INVALID', 'enhancement.invalid'],
  ['TEXT_ENHANCEMENT_UNAVAILABLE', 'enhancement.unavailable'],
  ['CONFLICT', 'errors.conflict'],
  ['RUN_CHANGED', 'errors.conflict'],
  ['OPERATION_CHANGED', 'errors.conflict'],
  ['NOT_FOUND', 'errors.unavailable'],
  ['ATTACHMENT_UNAVAILABLE', 'errors.unavailable'],
  ['ARTIFACT_UNAVAILABLE', 'errors.unavailable'],
  ['INVALID_INPUT', 'errors.invalidInput'],
  ['INVALID_GATEWAY', 'errors.invalidInput'],
  ['PERMISSION_RESPONSE_MISMATCH', 'errors.permissionResponseMismatch'],
  ['PERMISSION_EXPIRED', 'errors.permissionExpired'],
  ['PERMISSION_CHANGED', 'errors.permissionExpired'],
  ['SERVER_BUSY', 'errors.busy'],
  ['FILE_ACTION_UNAVAILABLE', 'errors.fileActionUnavailable'],
  ['FILE_COPY_MISSING', 'errors.fileCopyMissing'],
  ['INVALID_MODEL_CATALOG', 'errors.modelCatalogInvalid'],
  ['UPLOAD_TOO_LARGE', 'errors.fileTooLarge'],
  ['ARTIFACT_TOO_LARGE', 'errors.fileTooLarge'],
  ['FILE_TOO_LARGE', 'errors.fileTooLarge'],
  ['CONTEXT_TOO_LARGE', 'errors.fileTooLarge'],
  ['PATH_DENIED', 'errors.pathDenied'],
  ['SESSION_ARCHIVED', 'errors.sessionArchived'],
  ['RUN_ACTIVE', 'errors.runActive'],
  ['SUBAGENT_STOP_UNAVAILABLE', 'errors.subagentStopUnavailable'],
  ['SUBAGENT_NOT_ACTIVE', 'errors.subagentNotActive'],
  ['RUN_NOT_ACTIVE', 'errors.runNotActive'],
  ['BASH_CONTROL_UNAVAILABLE', 'errors.bashControlUnavailable'],
  ['BASH_CONTROL_BUSY', 'errors.bashControlBusy'],
  ['BASH_CONTROL_UNCONFIRMED', 'errors.bashControlUnconfirmed'],
]);

type GitErrorKey = Extract<
  keyof typeof import('@shared/i18n/catalogs/git').git,
  `errors.${string}`
>;

const gitErrors = new Map<string, GitErrorKey>([
  ['GIT_UNAVAILABLE', 'errors.unavailable'],
  ['GIT_NOT_REPOSITORY', 'errors.notRepository'],
  ['GIT_INVALID_BRANCH', 'errors.invalidBranch'],
  ['GIT_BRANCH_EXISTS', 'errors.branchExists'],
  ['GIT_BASE_MISSING', 'errors.baseMissing'],
  ['GIT_BASE_CHANGED', 'errors.baseChanged'],
  ['GIT_DIRECTORY_DIRTY', 'errors.dirty'],
  ['GIT_DIRECTORY_BUSY', 'errors.busy'],
  ['GIT_DIRECTORY_OVERLAP', 'errors.overlap'],
  ['GIT_WORKTREE_CHANGED', 'errors.changed'],
  ['GIT_WORKTREE_MISSING', 'errors.missing'],
  ['GIT_RESTORE_BRANCH_REQUIRED', 'errors.branchRequired'],
  ['GIT_SNAPSHOT_CORRUPT', 'errors.snapshotCorrupt'],
  ['GIT_RESTORE_UNAVAILABLE', 'errors.occupied'],
  ['GIT_DESTINATION_EXISTS', 'errors.occupied'],
  ['GIT_IN_PROGRESS', 'errors.inProgress'],
  ['GIT_OUTPUT_LIMIT', 'errors.outputLimit'],
  ['GIT_FILE_CHANGED', 'errors.fileChanged'],
  ['GIT_OPERATION_FAILED', 'errors.previousFailed'],
  ['GIT_PLAN_STALE', 'errors.planStale'],
  ['GIT_PLAN_DEPENDENCY', 'errors.planDependency'],
  ['GIT_PLAN_UNSUPPORTED', 'errors.planUnsupported'],
  ['GIT_PLAN_CREDENTIAL', 'errors.planCredential'],
  ['GIT_PLAN_INSTRUCTION_PRIVATE', 'errors.planInstructionPrivate'],
  ['GIT_PLAN_REVISION_FAILED', 'errors.planRevisionFailed'],
  ['GIT_PLAN_REVISION_INVALID', 'errors.planRevisionInvalid'],
  ['GIT_PLAN_ANALYSIS_EXPIRED', 'errors.planAnalysisExpired'],
  ['GIT_PLAN_ANALYSIS_STALE', 'errors.planAnalysisStale'],
  ['GIT_PLAN_UNSAFE_HUNK', 'errors.planUnsupported'],
  ['GIT_PLAN_INVALID', 'errors.planInvalid'],
  ['GIT_PLAN_UNKNOWN_UNIT', 'errors.planInvalid'],
  ['GIT_PLAN_DUPLICATE_UNIT', 'errors.planInvalid'],
  ['GIT_PLAN_UNASSIGNED_UNIT', 'errors.planInvalid'],
  ['GIT_PLAN_EMPTY_GROUP', 'errors.planInvalid'],
  ['GIT_PLAN_PREVIEW_LIMIT', 'errors.planLimit'],
  ['GIT_PLAN_LIMIT', 'errors.planLimit'],
  ['GIT_PLAN_RECOVERY_REQUIRED', 'errors.planRecovery'],
  ['GIT_PLAN_UNFINISHED', 'errors.planRecovery'],
  ['GIT_PLAN_LOCK_LOST', 'errors.planRecovery'],
  ['GIT_PLAN_COORDINATION', 'errors.planRecovery'],
  ['GIT_PLAN_DETACHED_HEAD', 'errors.planDetached'],
  ['GIT_PLAN_INDEX_UNSUPPORTED', 'errors.planIndex'],
  ['GIT_PLAN_INDEX_UNSAFE', 'errors.planIndex'],
  ['GIT_PLAN_PLATFORM', 'errors.planPlatform'],
  ['GIT_PLAN_REQUEST_CONFLICT', 'errors.planConflict'],
  ['GIT_COMMIT_EMPTY', 'errors.commitEmpty'],
  ['GIT_COMMIT_STALE', 'errors.commitStale'],
  ['GIT_COMMIT_IDENTITY', 'errors.commitIdentity'],
  ['GIT_COMMIT_SIGNING', 'errors.commitSigning'],
  ['GIT_COMMIT_WRITE', 'errors.commitWrite'],
]);

type SideChatErrorKey =
  | 'sideChat.anchorIncomplete'
  | 'sideChat.configuring'
  | 'sideChat.deleteParentChanged'
  | 'sideChat.imagesOnly'
  | 'sideChat.routeChanged'
  | 'sideChat.routeUnavailable'
  | 'sideChat.modeDenied'
  | 'sideChat.worktreeRequired';

const sideChatErrors = new Map<string, SideChatErrorKey>([
  ['SIDE_CHAT_ANCHOR_INCOMPLETE', 'sideChat.anchorIncomplete'],
  ['SIDE_CHAT_CONFIGURING', 'sideChat.configuring'],
  ['SIDE_CHAT_DELETE_CHANGED', 'sideChat.deleteParentChanged'],
  ['SIDE_CHAT_IMAGE_ONLY', 'sideChat.imagesOnly'],
  ['SIDE_CHAT_ROUTE_CHANGED', 'sideChat.routeChanged'],
  ['SIDE_CHAT_ROUTE_UNAVAILABLE', 'sideChat.routeUnavailable'],
  ['SIDE_CHAT_MODE_DENIED', 'sideChat.modeDenied'],
  ['SIDE_CHAT_WORKTREE_REQUIRED', 'sideChat.worktreeRequired'],
]);

export function translateError(error: unknown, fallback: string): string {
  const code = error && typeof error === 'object' && 'code' in error ? error.code : undefined;
  if (typeof code === 'string' && code.startsWith('GIT_'))
    return getTranslator('git')(gitErrors.get(code) ?? 'errors.failed');
  const sideChatKey = typeof code === 'string' ? sideChatErrors.get(code) : undefined;
  if (sideChatKey) return getTranslator('chat')(sideChatKey);
  const key = typeof code === 'string' ? errors.get(code) : undefined;
  return key ? getTranslator('common')(key) : fallback;
}
