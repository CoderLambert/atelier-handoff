/**
 * @file Gemini 联网搜索模型择优与思考档位配置纯函数。
 * @implementation 根据可用模型列表选择最新或最快的 Gemini Flash 搜索模型并计算最小思考预算/等级配置。
 * @updated 2026-12-26T10:10:00-06:00
 */

export function supportsMinimalOrOffThinking(modelId: string): boolean {
  const normalized = modelId.includes(':') ? modelId.slice(modelId.indexOf(':') + 1) : modelId;
  if (/flash-lite/iu.test(normalized)) return true;
  if (/^gemini-2\.5-flash(?:$|[-.])/iu.test(normalized)) return true;
  if (/^gemini-3(?:\.[0-6])?-flash(?:$|[-.])/iu.test(normalized)) return true;
  return false;
}

export function buildGeminiSearchThinkingConfig(
  modelId: string,
): { thinkingLevel: 'minimal' | 'low' } | { thinkingBudget: 0 } | undefined {
  const normalized = modelId.includes(':') ? modelId.slice(modelId.indexOf(':') + 1) : modelId;
  // Flash-Lite models default to minimal/off thinking; keep their native minimum.
  if (/flash-lite/iu.test(normalized)) {
    return undefined;
  }
  // Gemini 3.0 - 3.6 Flash officially support thinkingLevel: 'minimal'.
  if (/^gemini-3(?:\.[0-6])?-flash(?:$|[-.])/iu.test(normalized)) {
    return { thinkingLevel: 'minimal' };
  }
  // Gemini 3.7+, Gemini 4+, and Pro models support thinkingLevel: 'low' as minimum.
  if (/^gemini-(?:[3-9]|\d{2,})(?:\.\d+)?(?=$|[-.])/iu.test(normalized)) {
    return { thinkingLevel: 'low' };
  }
  if (/^gemini-2\.5(?=$|[-.])/iu.test(normalized)) {
    return /flash/iu.test(normalized) ? { thinkingBudget: 0 } : { thinkingLevel: 'low' };
  }
  return undefined;
}

export function pickLatestGeminiFlashModel(modelIds: readonly string[]): string | undefined {
  const excludedPattern = /(?:embedding|image|audio|tts|live|robotics|computer-use|vision|aqa)/iu;
  const flashPattern = /^gemini-(\d+(?:\.\d+)?)-flash(?:$|[-.])/iu;
  const scored: Array<{
    id: string;
    major: number;
    minor: number;
    isLite: boolean;
    isPreview: boolean;
  }> = [];

  for (const rawId of modelIds) {
    const id = rawId.includes(':') ? rawId.slice(rawId.indexOf(':') + 1) : rawId;
    if (excludedPattern.test(id)) continue;
    const match = flashPattern.exec(id);
    if (!match?.[1]) continue;
    const [majorStr, minorStr = '0'] = match[1].split('.');
    const major = Number(majorStr);
    const minor = Number(minorStr);
    if (!Number.isFinite(major) || !Number.isFinite(minor)) continue;
    scored.push({
      id,
      major,
      minor,
      isLite: /lite/iu.test(id),
      isPreview: /(?:preview|exp|beta|alpha)/iu.test(id),
    });
  }

  scored.sort((a, b) => {
    if (a.major !== b.major) return b.major - a.major;
    if (a.minor !== b.minor) return b.minor - a.minor;
    if (a.isLite !== b.isLite) return a.isLite ? 1 : -1;
    if (a.isPreview !== b.isPreview) return a.isPreview ? 1 : -1;
    return a.id.length - b.id.length;
  });
  return scored[0]?.id;
}

export function pickFastestGeminiSearchModel(modelIds: readonly string[]): string | undefined {
  const excludedPattern = /(?:embedding|image|audio|tts|live|robotics|computer-use|vision|aqa)/iu;
  const flashPattern = /^gemini-(\d+(?:\.\d+)?)-flash(?:$|[-.])/iu;
  const scored: Array<{
    id: string;
    tier: number;
    major: number;
    minor: number;
    isPreview: boolean;
  }> = [];

  for (const rawId of modelIds) {
    const id = rawId.includes(':') ? rawId.slice(rawId.indexOf(':') + 1) : rawId;
    if (excludedPattern.test(id)) continue;
    if (!supportsMinimalOrOffThinking(id)) continue;
    const match = flashPattern.exec(id);
    if (!match?.[1]) continue;
    const [majorStr, minorStr = '0'] = match[1].split('.');
    const major = Number(majorStr);
    const minor = Number(minorStr);
    if (!Number.isFinite(major) || !Number.isFinite(minor)) continue;
    const isLite = /lite/iu.test(id);
    // Prefer Gemini 3+ flash-lite (default minimal) > Gemini 3.0-3.6 flash (minimal) > Gemini 2.5 flash-lite/flash (off/budget 0)
    const tier = major >= 3 ? (isLite ? 3 : 2) : isLite ? 1 : 0;
    scored.push({
      id,
      tier,
      major,
      minor,
      isPreview: /(?:preview|exp|beta|alpha)/iu.test(id),
    });
  }

  scored.sort((a, b) => {
    if (a.tier !== b.tier) return b.tier - a.tier;
    if (a.major !== b.major) return b.major - a.major;
    if (a.minor !== b.minor) return b.minor - a.minor;
    if (a.isPreview !== b.isPreview) return a.isPreview ? 1 : -1;
    return a.id.length - b.id.length;
  });
  return scored[0]?.id;
}
