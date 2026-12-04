import type { Page } from '@playwright/test';

export async function openOrderDetails(page: Page, number: number) {
  await page.getByRole('button', { name: `View order #${number}`, exact: true }).click();
}
