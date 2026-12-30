/**
 * @file 封装串联 Playwright test.step、运行期守卫结算与按需截屏的步骤执行器。
 * @implementation 每一步完成后自动校验 Console/API 零异常，失败时自动附带现场截图，并支持通过 ATELIER_E2E_CAPTURE_STEPS=1 开启全步截屏留痕。
 * @updated 2026-12-30T15:10:00+08:00
 */
import { test, type Page, type TestInfo } from '@playwright/test';
import type { RuntimeGuardController, StepEvidenceOptions } from '#e2e/contracts/evidence.js';
import { captureThemesEvidence } from '#e2e/evidence/theme-capture.js';

export type StepRunner = <T>(
  name: string,
  action: () => Promise<T>,
  options?: StepEvidenceOptions,
) => Promise<T>;

export function createStepRunner(
  page: Page,
  testInfo: TestInfo,
  guards: RuntimeGuardController,
): StepRunner {
  let stepIndex = 0;

  return async <T>(
    name: string,
    action: () => Promise<T>,
    options: StepEvidenceOptions = {},
  ): Promise<T> => {
    stepIndex += 1;
    const slug = `${String(stepIndex).padStart(2, '0')}-${name.replace(/[^a-zA-Z0-9_-]+/g, '-').slice(0, 48) || 'step'}`;

    return test.step(name, async () => {
      try {
        const result = await action();
        guards.assertClean(name);

        if (options.themes && options.themes.length > 0) {
          await captureThemesEvidence(page, testInfo, slug, options.themes);
        } else if (options.capture || process.env.ATELIER_E2E_CAPTURE_STEPS === '1') {
          const shotPath = testInfo.outputPath(`${slug}.png`);
          await page.screenshot({ path: shotPath, fullPage: false });
          await testInfo.attach(`step: ${name}`, {
            path: shotPath,
            contentType: 'image/png',
          });
        }
        return result;
      } catch (error) {
        if (!page.isClosed()) {
          const failShotPath = testInfo.outputPath(`${slug}-failure.png`);
          try {
            await page.screenshot({ path: failShotPath, fullPage: false });
            await testInfo.attach(`failure: ${name}`, {
              path: failShotPath,
              contentType: 'image/png',
            });
          } catch (captureError) {
            const detail =
              captureError instanceof Error ? captureError.message : String(captureError);
            process.stderr.write(`[e2e-step] failure screenshot skipped (${name}): ${detail}\n`);
          }
        }
        throw error;
      }
    });
  };
}
