import { expect, test } from '@playwright/test';
import type { APIRequestContext, Page } from '@playwright/test';
import { useServers } from './fixtures';

const servers = useServers();

/** Creates an event through the API and publishes its initial plan. */
async function plannedEvent(request: APIRequestContext, name: string): Promise<string> {
  const created = await request.post(`${servers.baseURL}/api/events`, { data: {
    name, attendees: 120, volunteer_count: 20, budget_inr: 50_000,
  } });
  expect(created.ok()).toBeTruthy();
  const id: string = (await created.json()).id;
  expect((await request.post(`${servers.baseURL}/api/events/${id}/plan`)).ok()).toBeTruthy();
  servers.processJob();
  return id;
}

async function openGraph(page: Page, id: string) {
  await page.goto(`${servers.baseURL}/demo?event=${id}#graph`);
  await expect(page.getByRole('list', { name: 'Nodes' })).toBeVisible();
}

test('graph search with no match explains and clears', async ({ page, request }) => {
  await openGraph(page, await plannedEvent(request, 'Graph search'));
  const nodes = page.getByRole('list', { name: 'Nodes' });
  await expect(nodes.getByRole('button')).toHaveCount(5);
  await page.getByLabel('Find node').fill('zzz');
  await expect(page.getByText('No node matches "zzz"')).toBeVisible();
  await expect(page.locator('.react-flow__node')).toHaveCount(0);
  await page.getByLabel('Find node').fill('bud');
  await expect(nodes.getByRole('button')).toHaveText(['Budget']);
  await page.getByLabel('Find node').fill('');
  await expect(nodes.getByRole('button')).toHaveCount(5);
  await expect(page.locator('.react-flow__node')).toHaveCount(5);
});

test('keyboard selects a node through the list', async ({ page, request }) => {
  await openGraph(page, await plannedEvent(request, 'Graph keyboard'));
  const budget = page.getByRole('list', { name: 'Nodes' }).getByRole('button', { name: 'Budget', exact: true });
  for (let presses = 0; presses < 60 && !(await budget.evaluate((node) => node === document.activeElement)); presses += 1) {
    await page.keyboard.press('Tab');
  }
  await expect(budget).toBeFocused();
  await page.keyboard.press('Enter');
  const inspector = page.getByRole('region', { name: 'Inspector' });
  await expect(inspector.getByRole('heading', { name: 'Budget', exact: true })).toBeVisible();
  await expect(inspector.getByRole('heading', { name: 'Fact versions' })).toBeVisible();
  await expect(inspector.getByRole('heading', { name: 'Upstream decisions' })).toBeVisible();
  await expect(inspector.getByRole('listitem').filter({ hasText: /^Allocation v\d+$/ })).toBeVisible();
  await expect(budget).toHaveAttribute('aria-pressed', 'true');
  // The selected node keeps its ivory ring alongside the leaf affected outline.
  const node = page.locator('.react-flow__node[data-id="budget"]');
  await expect(node).toHaveCSS('box-shadow', /rgb\(239, 233, 219\)/);
  await expect(node).toHaveCSS('outline-color', 'rgb(143, 204, 163)');
});

test('agents view lists registry agents', async ({ page, request }) => {
  await openGraph(page, await plannedEvent(request, 'Graph agents'));
  await page.getByRole('button', { name: 'Agents', exact: true }).click();
  await expect(page.getByRole('button', { name: 'Agents', exact: true })).toHaveAttribute('aria-pressed', 'true');
  await expect(page.locator('.react-flow__node[data-id="agent:venue_planner"]')).toBeVisible();
  await expect(page.locator('.react-flow__node[data-id="agent:gift_allocator"]')).toBeVisible();
  await expect(page.locator('.react-flow__edge[data-id="agent:gift_allocator->capability:allocate"]')).toHaveCount(1);
  await expect(page.locator('.react-flow__edge[data-id="capability:allocate->allocation"]')).toHaveCount(1);
  const nodes = page.getByRole('list', { name: 'Nodes' });
  await expect(nodes.getByRole('button', { name: 'Venue planner', exact: true })).toBeVisible();
  await expect(nodes.getByRole('button', { name: 'Gift allocator', exact: true })).toBeVisible();
});

test('latest run affected tasks are marked', async ({ page, request }) => {
  const id = await plannedEvent(request, 'Graph affected');
  const gifts = await (await request.get(`${servers.baseURL}/api/events/${id}/gifts`)).json();
  const mug = gifts.catalog.find((fact: { entity: string }) => fact.entity === 'mug');
  const update = await request.post(`${servers.baseURL}/api/events/${id}/updates`, { data: {
    update_id: crypto.randomUUID(), entity_id: 'mug', fact_id: mug.id, expected_version: mug.version,
    new_value: 15, source: 'Vendor confirmation',
  } });
  expect(update.ok()).toBeTruthy();
  servers.processJob();
  await openGraph(page, id);
  for (const task of ['allocation', 'fulfilment', 'budget']) {
    await expect(page.locator(`.react-flow__node[data-id="${task}"]`)).toHaveAttribute('data-affected', 'true');
  }
  await expect(page.locator('.react-flow__node[data-id="venue"]')).not.toHaveAttribute('data-affected', 'true');
  await expect(page.locator('.react-flow__node[data-id="venue"]')).toHaveClass(/state-valid/);

  await page.getByRole('button', { name: 'Agents', exact: true }).click();
  await expect(page.locator('.react-flow__node[data-id="agent:gift_allocator"]')).toHaveAttribute('data-affected', 'true');
  await expect(page.locator('.react-flow__node[data-id="agent:venue_planner"]')).not.toHaveAttribute('data-affected', 'true');

  await page.getByRole('button', { name: 'Catalog', exact: true }).click();
  await expect(page.locator('.react-flow__node[data-id="mug"]')).toHaveAttribute('data-affected', 'true');
  await expect(page.locator('.react-flow__node[data-id="notebook"]')).not.toHaveAttribute('data-affected', 'true');
});

test('relation filter narrows catalog edges', async ({ page, request }) => {
  await openGraph(page, await plannedEvent(request, 'Graph relations'));
  await expect(page.getByLabel('Relation')).toHaveCount(0);
  await page.getByRole('button', { name: 'Catalog', exact: true }).click();
  const labels = page.locator('.react-flow__edge-text');
  await expect(labels.filter({ hasText: 'Display sample' })).toHaveCount(1);
  await expect(page.getByLabel('Relation').locator('option')).toHaveText(['All', 'Carries', 'Display sample']);
  await page.getByLabel('Relation').selectOption('CARRIES');
  await expect(labels.filter({ hasText: 'Carries' })).toHaveCount(3);
  await expect(labels.filter({ hasText: 'Display sample' })).toHaveCount(0);
});
