import { expect, type Page } from '@playwright/test';

export async function expectWorkerControl(page: Page): Promise<void> {
  await expect.poll(() => page.evaluate(() => Boolean(navigator.serviceWorker.controller)), {
    message: 'the service worker installs and claims the page',
    timeout: 15_000,
  }).toBe(true);
}
