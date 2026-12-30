/**
 * @file OAuth 2.0 认证操作 Hook（Token 获取、PKCE 会话启动/轮询、换码与清除）。
 * @implementation 封装 AuthConfigPanel 中 OAuth 2.0 异步状态、轮询定时器与挂载保护逻辑，确保组件卸载或作用域切换时安全清理。
 * @updated 2026-12-29T23:33:16-08:00
 */
import { useEffect, useRef, useState } from 'react';
import type { AtelierHostSDK } from '@atelier/plugin-sdk';
import type { AuthConfig, OAuth2AuthConfig } from '../../../shared/types.js';
import type { StudioMessageKey } from '../../i18n.js';
import type { ApiStudioStoreController } from '../../store.js';

export interface PkceSessionState {
  sessionId: string;
  authorizeUrl: string;
  redirectUri: string;
  listeningLocalhost: boolean;
}

export function createDefaultOAuth2Config(): OAuth2AuthConfig {
  return {
    type: 'oauth2',
    grantType: 'client_credentials',
    tokenUrl: '',
    authUrl: '',
    clientId: '',
    clientSecret: '',
    scope: '',
    redirectUri: '',
    usePkce: true,
    tokenPrefix: 'Bearer',
  };
}

interface UseOAuth2ActionsParams {
  scopeKind: 'endpoint' | 'folder' | 'collection';
  scopeId: string;
  auth: AuthConfig;
  onChange: (next: AuthConfig) => void;
  actions: ApiStudioStoreController['actions'];
  sdk: AtelierHostSDK;
  t: (key: StudioMessageKey) => string;
}

export function useOAuth2Actions({
  scopeKind,
  scopeId,
  auth,
  onChange,
  actions,
  sdk,
  t,
}: UseOAuth2ActionsParams) {
  const [busy, setBusy] = useState(false);
  const [oauthError, setOauthError] = useState<string | null>(null);
  const [pkceSession, setPkceSession] = useState<PkceSessionState | null>(null);
  const [manualCodeInput, setManualCodeInput] = useState('');
  const pollTimerRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const authRef = useRef(auth);
  authRef.current = auth;
  const isMountedRef = useRef(true);
  const scopeGenRef = useRef(0);

  useEffect(() => {
    isMountedRef.current = true;
    return () => {
      isMountedRef.current = false;
      scopeGenRef.current += 1;
      if (pollTimerRef.current) {
        clearInterval(pollTimerRef.current);
        pollTimerRef.current = null;
      }
    };
  }, []);

  // Reset PKCE session if scope changes
  useEffect(() => {
    scopeGenRef.current += 1;
    setPkceSession(null);
    setManualCodeInput('');
    setOauthError(null);
    setBusy(false);
    if (pollTimerRef.current) {
      clearInterval(pollTimerRef.current);
      pollTimerRef.current = null;
    }
  }, [scopeKind, scopeId]);

  const handleFetchToken = async (grantType: 'client_credentials' | 'refresh_token') => {
    if (auth.type !== 'oauth2') return;
    const gen = scopeGenRef.current;
    setBusy(true);
    setOauthError(null);
    try {
      const res = await actions.fetchOAuth2Token(scopeKind, scopeId, auth, grantType);
      if (!isMountedRef.current || scopeGenRef.current !== gen) return;
      onChange({
        ...auth,
        clientSecret: '',
        hasStoredSecret: res.hasStoredSecret,
        hasAccessToken: res.hasAccessToken,
        hasRefreshToken: res.hasRefreshToken,
        expiresAt: res.expiresAt,
      });
      sdk.ui.toast({ message: t('oauth2TokenActive'), tone: 'success', durationMs: 2200 });
    } catch (err) {
      if (!isMountedRef.current || scopeGenRef.current !== gen) return;
      setOauthError(err instanceof Error ? err.message : String(err));
    } finally {
      if (isMountedRef.current && scopeGenRef.current === gen) {
        setBusy(false);
      }
    }
  };

  const handleExchangeCode = async (sessionId: string, codeOrUrl: string) => {
    const curAuth = authRef.current;
    if (curAuth.type !== 'oauth2') return;
    const gen = scopeGenRef.current;
    setBusy(true);
    setOauthError(null);
    try {
      const res = await actions.exchangeOAuth2Code(
        scopeKind,
        scopeId,
        sessionId,
        curAuth,
        codeOrUrl,
      );
      if (!isMountedRef.current || scopeGenRef.current !== gen) return;
      setPkceSession(null);
      setManualCodeInput('');
      onChange({
        ...curAuth,
        clientSecret: '',
        hasStoredSecret: res.hasStoredSecret,
        hasAccessToken: res.hasAccessToken,
        hasRefreshToken: res.hasRefreshToken,
        expiresAt: res.expiresAt,
      });
      sdk.ui.toast({ message: t('oauth2TokenActive'), tone: 'success', durationMs: 2200 });
    } catch (err) {
      if (!isMountedRef.current || scopeGenRef.current !== gen) return;
      setOauthError(err instanceof Error ? err.message : String(err));
    } finally {
      if (isMountedRef.current && scopeGenRef.current === gen) {
        setBusy(false);
      }
    }
  };

  const handleStartPkce = async () => {
    if (auth.type !== 'oauth2') return;
    const gen = scopeGenRef.current;
    setBusy(true);
    setOauthError(null);
    try {
      const session = await actions.startOAuth2Pkce(auth);
      if (!isMountedRef.current || scopeGenRef.current !== gen) return;
      setPkceSession(session);
      if (session.listeningLocalhost) {
        if (pollTimerRef.current) clearInterval(pollTimerRef.current);
        let pollInFlight = false;
        pollTimerRef.current = setInterval(() => {
          void (async () => {
            if (pollInFlight || !isMountedRef.current || scopeGenRef.current !== gen) return;
            pollInFlight = true;
            try {
              const st = await actions.pollOAuth2Pkce(session.sessionId);
              if (!isMountedRef.current || scopeGenRef.current !== gen) return;
              if (!st.found) {
                if (pollTimerRef.current) clearInterval(pollTimerRef.current);
                pollTimerRef.current = null;
                return;
              }
              if (st.error) {
                setOauthError(st.error);
                if (pollTimerRef.current) clearInterval(pollTimerRef.current);
                pollTimerRef.current = null;
              } else if (st.completed && st.receivedCode) {
                if (pollTimerRef.current) clearInterval(pollTimerRef.current);
                pollTimerRef.current = null;
                await handleExchangeCode(session.sessionId, '');
              }
            } catch {
              /* ignore transient poll error */
            } finally {
              pollInFlight = false;
            }
          })();
        }, 1200);
      }
    } catch (err) {
      if (!isMountedRef.current || scopeGenRef.current !== gen) return;
      setOauthError(err instanceof Error ? err.message : String(err));
    } finally {
      if (isMountedRef.current && scopeGenRef.current === gen) {
        setBusy(false);
      }
    }
  };

  const handleClearToken = async () => {
    if (auth.type !== 'oauth2') return;
    const gen = scopeGenRef.current;
    setBusy(true);
    setOauthError(null);
    try {
      await actions.clearOAuth2Token(scopeKind, scopeId);
      if (!isMountedRef.current || scopeGenRef.current !== gen) return;
      onChange({
        ...auth,
        hasAccessToken: false,
        hasRefreshToken: false,
        expiresAt: undefined,
      });
    } catch (err) {
      if (!isMountedRef.current || scopeGenRef.current !== gen) return;
      setOauthError(err instanceof Error ? err.message : String(err));
    } finally {
      if (isMountedRef.current && scopeGenRef.current === gen) {
        setBusy(false);
      }
    }
  };

  return {
    busy,
    oauthError,
    setOauthError,
    pkceSession,
    manualCodeInput,
    setManualCodeInput,
    handleFetchToken,
    handleStartPkce,
    handleExchangeCode,
    handleClearToken,
  };
}
