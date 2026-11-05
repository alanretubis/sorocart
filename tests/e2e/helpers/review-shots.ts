import { mkdir } from 'node:fs/promises';
import path from 'node:path';
import { test } from '@playwright/test';
import type { Page } from '@playwright/test';

/** Lower-case letters, digits and dashes only, so a name is always a safe file name. */
export function sanitiseShotName(name: string): string {
  const safe = name
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
  return safe || 'shot';
}

/**
 * Saves a full-page PNG to `test-results/review/<project>-<name>.png` for a person (or agent) to
 * look at. It asserts nothing, and the file is never committed (test-results/ is git-ignored).
 */
export async function reviewShot(page: Page, name: string): Promise<string> {
  const info = test.info();
  const dir = path.join(info.project.outputDir, 'review');
  await mkdir(dir, { recursive: true });
  const file = path.join(dir, `${sanitiseShotName(info.project.name)}-${sanitiseShotName(name)}.png`);
  // Web fonts change line wrapping, so wait for them before the capture.
  await page.evaluate(async () => {
    await document.fonts.ready;
  });
  await page.screenshot({ path: file, fullPage: true, animations: 'disabled', caret: 'hide' });
  return file;
}
