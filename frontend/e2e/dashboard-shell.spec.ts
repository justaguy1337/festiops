import { expect, test } from '@playwright/test';
import type { APIRequestContext, Page } from '@playwright/test';
import { useServers } from './fixtures';

const servers = useServers();

async function createEvent(request: APIRequestContext, name: string): Promise<string> {
  const response = await request.post(`${servers.baseURL}/api/events`, { data: {
    name, attendees: 120, volunteer_count: 20, budget_inr: 50_000,
  } });
  expect(response.ok()).toBeTruthy();
  return (await response.json()).id;
}

function workspaceTab(page: Page, name: string) {
  return page.getByRole('navigation', { name: 'Workspace' }).getByRole('link', { name, exact: true });
}

function statusLine(page: Page) {
  return page.getByRole('status', { name: 'Job status' });
}

// Runs first: the spec's database starts empty.
test('empty workspace offers event creation', async ({ page }) => {
  await page.goto(`${servers.baseURL}/demo`);
  await expect(page.getByRole('button', { name: 'Create event', exact: true })).toBeVisible();
  await expect(page.getByLabel('Event name')).toBeVisible();
  await expect(page.getByRole('alert')).toHaveCount(0);
  await expect(page.getByRole('link', { name: 'FestiOps home' })).toHaveAttribute('href', '/');
});

// Also runs before any event exists: the Lab needs no event and wins over the create form.
test('Evaluation Lab opens on an empty database', async ({ page }) => {
  await page.goto(`${servers.baseURL}/demo#lab`);
  await expect(workspaceTab(page, 'Evaluation Lab')).toHaveAttribute('aria-current', 'page');
  await expect(page.getByRole('button', { name: 'Run local evaluation' })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Create event', exact: true })).toHaveCount(0);
  await workspaceTab(page, 'Event').click();
  await expect(page.getByRole('button', { name: 'Create event', exact: true })).toBeVisible();
});

test('direct load and reload keep event and workspace', async ({ page, request }) => {
  const id = await createEvent(request, 'Direct load');
  const url = `${servers.baseURL}/demo?event=${id}#graph`;
  await page.goto(url);
  await expect(workspaceTab(page, 'Graph')).toHaveAttribute('aria-current', 'page');
  await expect(page.getByLabel('Event', { exact: true })).toHaveValue(id);
  await page.reload();
  await expect(workspaceTab(page, 'Graph')).toHaveAttribute('aria-current', 'page');
  await expect(page.getByLabel('Event', { exact: true })).toHaveValue(id);
  expect(page.url()).toBe(url);
  await workspaceTab(page, 'GiftChain').click();
  await expect(page).toHaveURL(`${servers.baseURL}/demo?event=${id}#giftchain`);
});

test('unknown event or view falls back with a notice', async ({ page, request }) => {
  await createEvent(request, 'Fallback target');
  await page.goto(`${servers.baseURL}/demo?event=missing#nope`);
  await expect(page.getByText(/^That event or view no longer exists; showing .+\.$/)).toBeVisible();
  await expect(workspaceTab(page, 'Event')).toHaveAttribute('aria-current', 'page');
  const selected = await page.getByLabel('Event', { exact: true }).inputValue();
  expect(selected).not.toBe('missing');
  await expect(page).toHaveURL(`${servers.baseURL}/demo?event=${selected}#event`);
  await workspaceTab(page, 'Graph').click();
  await expect(page.getByText(/^That event or view no longer exists/)).toHaveCount(0);
  await page.evaluate(() => { location.hash = '#bogus'; });
  await expect(page.getByText(/^That event or view no longer exists; showing .+\.$/)).toBeVisible();
  await expect(workspaceTab(page, 'Event')).toHaveAttribute('aria-current', 'page');
  await expect(page).toHaveURL(`${servers.baseURL}/demo?event=${selected}#event`);
});

test('reload keeps event and workspace during a running job', async ({ page, request }) => {
  const id = await createEvent(request, 'Running job');
  expect((await request.post(`${servers.baseURL}/api/events/${id}/plan`)).ok()).toBeTruthy();
  await page.goto(`${servers.baseURL}/demo?event=${id}#synapse`);
  await page.reload();
  await expect(workspaceTab(page, 'SYNAPSE')).toHaveAttribute('aria-current', 'page');
  await expect(statusLine(page)).toContainText('pending');
  await expect(page.getByRole('button', { name: 'Create event', exact: true })).toHaveCount(0);
  await expect(page.getByText(/Loading/)).toHaveCount(0);
  servers.processJob();
  await expect(statusLine(page)).toContainText('succeeded', { timeout: 10_000 });
});

test('connection loss shows an error and recovers', async ({ page, request }) => {
  const id = await createEvent(request, 'Connection loss');
  await page.goto(`${servers.baseURL}/demo?event=${id}#event`);
  await expect(statusLine(page)).toContainText('No job running');
  await page.setViewportSize({ width: 390, height: 800 });
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390);
  await page.setViewportSize({ width: 1280, height: 720 });
  await page.route('**/api/**', (route) => route.abort());
  await expect(page.getByRole('alert')).toBeVisible();
  // Retrying while still down fails the event list too; the next good poll must still clear the alert.
  await page.getByRole('button', { name: 'Retry connection' }).click();
  await expect(page.getByRole('alert')).toBeVisible();
  await page.unroute('**/api/**');
  await expect(page.getByRole('alert')).toHaveCount(0);
  await expect(page.getByLabel('Event', { exact: true })).toBeEnabled();
  await expect(page.getByRole('button', { name: 'Run initial plan' })).toBeEnabled();
});

test('an open dashboard recovers when the selected event disappears from the database', async ({ page, request }) => {
  const id = await createEvent(request, 'Previously selected event');
  await page.goto(`${servers.baseURL}/demo?event=${id}#event`);
  await expect(page.getByRole('heading', { name: 'Previously selected event' })).toBeVisible();
  await page.route('**/api/events', (route) => route.fulfill({ json: [] }));
  await page.route(`**/api/events/${id}/**`, (route) => route.fulfill({ status: 404, json: { detail: 'Event not found' } }));
  await expect(page.getByRole('button', { name: 'Create event', exact: true })).toBeVisible();
  await expect(page.getByText('That event no longer exists. Create an event to continue.')).toBeVisible();
  await expect(page).toHaveURL(`${servers.baseURL}/demo#event`);
  await expect(page.getByRole('alert')).toHaveCount(0);
});

test('New event can be cancelled or left by choosing a workspace', async ({ page, request }) => {
  const id = await createEvent(request, 'Cancel creation');
  await page.goto(`${servers.baseURL}/demo?event=${id}#event`);
  await page.getByRole('button', { name: 'New event' }).click();
  await expect(page.getByRole('button', { name: 'Create event', exact: true })).toBeVisible();
  await page.getByRole('button', { name: 'Cancel', exact: true }).click();
  await expect(page.getByRole('button', { name: 'Create event', exact: true })).toHaveCount(0);
  await expect(workspaceTab(page, 'Event')).toHaveAttribute('aria-current', 'page');
  await expect(page.getByRole('heading', { level: 1, name: 'Cancel creation' })).toBeVisible();
  await page.getByRole('button', { name: 'New event' }).click();
  await workspaceTab(page, 'Graph').click();
  await expect(page.getByRole('button', { name: 'Create event', exact: true })).toHaveCount(0);
  await expect(workspaceTab(page, 'Graph')).toHaveAttribute('aria-current', 'page');
  // From the Lab, which wins over the create form, New event must switch to the event workspace.
  await workspaceTab(page, 'Evaluation Lab').click();
  await page.getByRole('button', { name: 'New event' }).click();
  await expect(workspaceTab(page, 'Event')).toHaveAttribute('aria-current', 'page');
  await expect(page.getByRole('button', { name: 'Create event', exact: true })).toBeVisible();
});

test('a crashing workspace shows an alert and the tabs still work', async ({ page, request }) => {
  const id = await createEvent(request, 'Crash boundary');
  await page.route('**/api/events/*/gifts', (route) => route.fulfill({ json: { catalog: 'malformed' } }));
  await page.goto(`${servers.baseURL}/demo?event=${id}#giftchain`);
  const alert = page.getByRole('alert');
  await expect(alert).toBeVisible();
  await expect(alert.getByRole('button', { name: 'Reload' })).toBeVisible();
  await expect(page.getByRole('button', { name: 'New event' })).toBeEnabled();
  await workspaceTab(page, 'Event').click();
  await expect(page.getByRole('button', { name: 'Run initial plan' })).toBeVisible();
  await expect(page.getByRole('alert')).toHaveCount(0);
  await workspaceTab(page, 'GiftChain').click();
  await expect(page.getByRole('alert')).toBeVisible();
});

test('allocation diff says so when both allocations are empty', async ({ page, request }) => {
  const id = await createEvent(request, 'Empty diff');
  const runs = { runs: [
    { id: 'after', status: 'succeeded', project_revision: 2, created_at: '2026-12-20T10:00:00Z' },
    { id: 'before', status: 'succeeded', project_revision: 1, created_at: '2026-12-20T09:00:00Z' },
  ] };
  await page.route(`**/api/events/${id}/runs`, (route) => route.fulfill({ json: runs }));
  await page.route('**/run-comparison?*', (route) => route.fulfill({ json: {
    before: { run: { id: 'before' }, outputs: { allocation: [] } },
    after: { run: { id: 'after' }, outputs: { allocation: [] } },
  } }));
  await page.goto(`${servers.baseURL}/demo?event=${id}#giftchain`);
  const diff = page.getByRole('region', { name: 'Allocation before and after' });
  await expect(diff).toContainText('Both allocations are empty.');
  await expect(diff.getByRole('table')).toHaveCount(0);
});
