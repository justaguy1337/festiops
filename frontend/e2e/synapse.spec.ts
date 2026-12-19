import { expect, test } from '@playwright/test';
import type { APIRequestContext, Page } from '@playwright/test';
import { useServers } from './fixtures';

const servers = useServers();

/** Creates an event, publishes its plan and repairs a mug stock drop from 20 to 15, all through the API. */
async function repairedEvent(request: APIRequestContext, name: string): Promise<string> {
  const api = `${servers.baseURL}/api`;
  const created = await request.post(`${api}/events`, { data: { name, attendees: 120, volunteer_count: 20, budget_inr: 50_000 } });
  expect(created.ok()).toBeTruthy();
  const id: string = (await created.json()).id;
  expect((await request.post(`${api}/events/${id}/plan`)).ok()).toBeTruthy();
  servers.processJob();
  await reportMugStock(request, id, 15);
  servers.processJob();
  return id;
}

/** Queues a stock repair for the mug without running the worker. */
async function reportMugStock(request: APIRequestContext, id: string, stock: number) {
  const api = `${servers.baseURL}/api`;
  const gifts = await (await request.get(`${api}/events/${id}/gifts`)).json();
  const mug = gifts.catalog.find((fact: { entity: string }) => fact.entity === 'mug');
  expect((await request.post(`${api}/events/${id}/updates`, { data: {
    update_id: crypto.randomUUID(), entity_id: mug.entity, fact_id: mug.id, expected_version: mug.version,
    new_value: stock, source: 'Supplier call',
  } })).ok()).toBeTruthy();
}

async function openSynapse(page: Page, id: string) {
  await page.goto(`${servers.baseURL}/demo?event=${id}#synapse`);
  await expect(page.getByRole('region', { name: 'Batch timeline' })).toBeVisible();
}

test('batch timeline groups the latest run', async ({ page, request }) => {
  await openSynapse(page, await repairedEvent(request, 'Batch timeline'));
  const batches = page.getByRole('region', { name: 'Batch timeline' }).getByRole('list', { name: 'Batches' }).locator(':scope > li');
  await expect(batches.first()).toContainText('Venue — reused');
  await expect(batches.first()).toContainText('Gift allocation — executed');
  await expect(batches.filter({ hasText: 'Budget — executed' })).toHaveCount(1);
  await expect(batches.first()).not.toContainText('Budget');
  await expect(page.getByText('Batch grouping is shown for the latest run only.')).toBeVisible();
});

test('registry table lists six agents', async ({ page, request }) => {
  await openSynapse(page, await repairedEvent(request, 'Registry table'));
  const table = page.getByRole('table', { name: 'Agent registry' });
  await expect(table.getByRole('columnheader')).toHaveText(['Agent', 'Capabilities', 'Priority', 'Tasks']);
  await expect(table.locator('tbody tr')).toHaveCount(6);
  await expect(table.getByRole('rowheader', { name: 'budget_validator', exact: true })).toBeVisible();
});

test('context package shows fact versions', async ({ page, request }) => {
  await openSynapse(page, await repairedEvent(request, 'Context packages'));
  const packages = page.getByRole('region', { name: 'Context packages' });
  await packages.getByText('Gift allocation', { exact: true }).click();
  const mug = packages.getByRole('listitem').filter({ hasText: 'catalog/mug' });
  await expect(mug).toBeVisible();
  await expect(mug).toContainText('v2');
});

test('model usage is not invented', async ({ page, request }) => {
  await openSynapse(page, await repairedEvent(request, 'Model usage'));
  await expect(page.getByText('Not measured: local deterministic provider', { exact: true })).toBeVisible();
  await expect(page.getByText(/tokens\s*:?\s*\d/i)).toHaveCount(0);
});

test('jobs list a pending run with its cancel control', async ({ page, request }) => {
  const id = await repairedEvent(request, 'Jobs list');
  await openSynapse(page, id);
  const jobs = page.getByRole('region', { name: 'Jobs' });
  await expect(jobs).toContainText('No job running');
  await reportMugStock(request, id, 12);
  await expect(jobs.getByRole('button', { name: 'Cancel run', exact: true })).toBeVisible();
  await jobs.getByRole('button', { name: 'Cancel run', exact: true }).click();
  await expect(jobs).toContainText('No job running');
  await expect(page.getByRole('region', { name: 'Latest run' })).toContainText('Run cancelled by organiser');
});

test('comparison is fetched once while the shell polls', async ({ page, request }) => {
  const id = await repairedEvent(request, 'History once');
  let comparisons = 0;
  // Count completed requests only: React StrictMode mounts twice in development and aborts the first fetch.
  page.on('requestfinished', (sent) => { if (sent.url().includes('/run-comparison?')) comparisons += 1; });
  await openSynapse(page, id);
  await expect(page.getByRole('region', { name: 'Run comparison' }).getByRole('row', { name: /^Allocation / })).toBeVisible();
  // Let three shell polls finish; a refetch triggered by any of the first two would have finished by the third.
  for (let poll = 0; poll < 3; poll += 1) await page.waitForResponse((response) => response.url().endsWith(`/events/${id}/runs`));
  expect(comparisons).toBe(1);
});

test('the workspace does not scroll sideways at 390px', async ({ page, request }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await openSynapse(page, await repairedEvent(request, 'Narrow synapse'));
  await expect(page.getByRole('table', { name: 'Agent registry' })).toBeVisible();
  await expect(page.getByRole('region', { name: 'Run comparison' }).getByRole('table')).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBe(0);
});

test("context packages show the run's own versions when it did not succeed", async ({ page, request }) => {
  const id = await repairedEvent(request, 'Unpublished package');
  // Real failed and cancelled runs store no trace, so serve the published run as still running with a newer mug fact.
  await page.route('**/api/runs/*', async (route) => {
    if (route.request().method() !== 'GET') return route.continue();
    const run = await (await route.fetch()).json();
    for (const contract of run.trace?.contracts ?? []) {
      contract.fact_versions = contract.fact_versions.map(([key, version]: [string, number]) =>
        [key, key === 'catalog/mug' ? 3 : version]);
    }
    await route.fulfill({ json: { ...run, status: 'running' } });
  });
  await openSynapse(page, id);
  const packages = page.getByRole('region', { name: 'Context packages' });
  await packages.getByText('Gift allocation', { exact: true }).click();
  const mug = packages.getByRole('listitem').filter({ hasText: 'catalog/mug' });
  await expect(mug).toContainText('v3');
  await expect(mug).not.toContainText('v2');
  await expect(packages.locator('details[open]')).toContainText('Decision version unavailable');
});
