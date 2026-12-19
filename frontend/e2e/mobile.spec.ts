import { expect, test } from '@playwright/test';
import { useServers } from './fixtures';

const servers = useServers();

test.use({ viewport: { width: 390, height: 844 } });

const tabs = (page: import('@playwright/test').Page) => page.getByRole('navigation', { name: 'Workspace' });

test('mobile stock recovery', async ({ page }) => {
  await page.goto(`${servers.baseURL}/demo`);
  await page.getByRole('button', { name: 'Create event', exact: true }).click();
  await page.getByRole('button', { name: 'Run initial plan' }).click();
  servers.processJob();
  await expect(page.getByText('Plan current', { exact: true })).toBeVisible();

  await tabs(page).getByRole('link', { name: 'GiftChain', exact: true }).click();
  await page.getByLabel('New available quantity').fill('15');
  await page.getByRole('button', { name: 'Submit update' }).click();
  await expect(page.getByText('Last published', { exact: true })).toBeVisible();
  servers.processJob();
  const diff = page.getByRole('table', { name: 'Allocation before and after' });
  await expect(diff.getByRole('row', { name: /^Mug 20 → 15$/ })).toBeVisible();

  await tabs(page).getByRole('link', { name: 'SYNAPSE', exact: true }).click();
  const comparison = page.getByRole('region', { name: 'Run comparison' });
  await expect(comparison.getByRole('row', { name: /^Allocation / }).getByRole('cell').nth(3)).toContainText('Mug × 15');
  // money() renders INR as ₹.
  await expect(comparison.getByRole('row', { name: /^Budget / })).toContainText('₹45,250');
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390);
});

test('no sideways scroll', async ({ page, request }) => {
  const created = await request.post(`${servers.baseURL}/api/events`, { data: { name: 'Narrow event', attendees: 120, volunteer_count: 20, budget_inr: 50_000 } });
  const id: string = (await created.json()).id;
  expect((await request.post(`${servers.baseURL}/api/events/${id}/plan`)).ok()).toBeTruthy();
  servers.processJob();
  await page.goto(`${servers.baseURL}/`);
  await expect(page.locator('main')).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390);
  await page.goto(`${servers.baseURL}/demo?event=${id}#event`);
  for (const [hash, name] of [['event', 'Event'], ['giftchain', 'GiftChain'], ['graph', 'Graph'], ['synapse', 'SYNAPSE'], ['lab', 'Evaluation Lab']]) {
    await tabs(page).getByRole('link', { name, exact: true }).click();
    await expect(page).toHaveURL(new RegExp(`#${hash}$`));
    await expect(tabs(page).getByRole('link', { name, exact: true })).toHaveAttribute('aria-current', 'page');
    expect(await page.evaluate(() => document.documentElement.scrollWidth), hash).toBeLessThanOrEqual(390);
  }
});

test('tab row hides its scrollbar and keeps the active tab in view', async ({ page }) => {
  await page.goto(`${servers.baseURL}/demo#lab`);
  const nav = tabs(page);
  await expect(nav.getByRole('link', { name: 'Evaluation Lab', exact: true })).toHaveAttribute('aria-current', 'page');
  expect(await nav.evaluate((element) => getComputedStyle(element).scrollbarWidth)).toBe('none');
  expect(await nav.evaluate((element) => element.scrollWidth > element.clientWidth)).toBe(true);
  await expect(nav.getByRole('link', { name: 'Evaluation Lab', exact: true })).toBeInViewport({ ratio: 1 });
});
