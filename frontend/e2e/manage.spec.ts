import { expect, test } from '@playwright/test';
import type { APIRequestContext, Page } from '@playwright/test';
import { useServers } from './fixtures';

const servers = useServers();

async function createEvent(request: APIRequestContext, name: string, plan = true): Promise<string> {
  const created = await request.post(`${servers.baseURL}/api/events`, { data: {
    name, attendees: 120, volunteer_count: 20, budget_inr: 50_000,
  } });
  expect(created.ok()).toBeTruthy();
  const id: string = (await created.json()).id;
  expect((await request.post(`${servers.baseURL}/api/events/${id}/plan`)).ok()).toBeTruthy();
  if (plan) servers.processJob();
  return id;
}

async function open(page: Page, id: string) {
  await page.goto(`${servers.baseURL}/demo?event=${id}#event`);
  await expect(page.getByText('Plan current', { exact: true })).toBeVisible();
}

test('rename changes the title and the event switcher without a rerun', async ({ page, request }) => {
  const id = await createEvent(request, 'Rename me');
  await open(page, id);
  await page.getByRole('button', { name: 'Rename' }).click();
  await page.getByLabel('Event name').fill('Renamed fest');
  await page.getByRole('button', { name: 'Save name' }).click();
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Renamed fest');
  await expect(page.getByLabel('Event', { exact: true }).locator('option:checked')).toHaveText('Renamed fest');
  await expect(page.getByText('Plan current', { exact: true })).toBeVisible();
  await page.reload();
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Renamed fest');
});

test('event details change the roster and date through a selective rerun', async ({ page, request }) => {
  const id = await createEvent(request, 'Details demo');
  await open(page, id);
  const details = page.getByRole('region', { name: 'Event details' });
  await details.getByLabel('Volunteers').fill('22');
  await details.getByLabel('Event date').fill('2031-03-08');
  await details.getByRole('button', { name: 'Save event details' }).click();
  await expect(page.getByText('Repair pending', { exact: true })).toBeVisible();
  servers.processJob();
  await expect(page.getByText('Plan current', { exact: true })).toBeVisible();
  await expect(page.getByRole('region', { name: 'Volunteer roster' }).getByText('22 active', { exact: true })).toBeVisible();
  await expect(page.getByText('2031-03-08', { exact: true })).toBeVisible();
  await expect(page.getByRole('list', { name: 'Recent recoveries' })).toContainText('Event details edit');
});

test('delete asks for the name, then shows the next event', async ({ page, request }) => {
  await createEvent(request, 'Keep me');
  const id = await createEvent(request, 'Delete me');
  await open(page, id);
  const danger = page.getByRole('region', { name: 'Delete event' });
  await danger.getByRole('button', { name: 'Delete event' }).click();
  const confirm = danger.getByRole('button', { name: 'Delete permanently' });
  await danger.getByLabel('Type the event name to confirm').fill('Delete m');
  await expect(confirm).toBeDisabled();
  await danger.getByLabel('Type the event name to confirm').fill('Delete me');
  await confirm.click();
  // Other tests in this file share the database, so the next event is whichever sorts first.
  await expect(page.getByRole('heading', { level: 1 })).not.toHaveText('Delete me');
  const options = page.getByLabel('Event', { exact: true }).locator('option');
  await expect(options.filter({ hasText: 'Keep me' })).toHaveCount(1);
  await expect(options.filter({ hasText: 'Delete me' })).toHaveCount(0);
  expect((await request.get(`${servers.baseURL}/api/events/${id}`)).status()).toBe(404);
});

test('delete waits for a running job to be cancelled', async ({ page, request }) => {
  const id = await createEvent(request, 'Busy event', false);
  await page.goto(`${servers.baseURL}/demo?event=${id}#event`);
  const danger = page.getByRole('region', { name: 'Delete event' });
  await expect(danger).toContainText('A job is running.');
  await expect(danger.getByRole('button', { name: 'Delete event' })).toHaveCount(0);
});
