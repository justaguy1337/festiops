import { expect, test } from '@playwright/test';
import { useServers } from './fixtures';

const servers = useServers();

test('local goal selects guest brief and gift management repairs the plan', async ({ page }) => {
  await page.goto(`${servers.baseURL}/demo`);
  await page.getByRole('button', { name: 'New event' }).click();
  await page.getByLabel('Event name').fill('Local goal demo');
  await page.getByText('Natural-language planning', { exact: true }).click();
  await page.getByLabel('Goal (local deterministic planner)').fill('Plan a Christmas celebration for 120 attendees and draft a guest brief');
  await page.getByRole('button', { name: 'Create event', exact: true }).click();
  await page.getByRole('button', { name: 'Run initial plan' }).click();
  await expect(page.getByText('Repair pending', { exact: true })).toBeVisible();
  servers.processJob();
  await expect(page.getByText('Plan current', { exact: true })).toBeVisible();
  await page.getByRole('navigation', { name: 'Workspace' }).getByRole('link', { name: 'GiftChain' }).click();
  await page.getByLabel('New gift unit price (INR)').fill('260');
  await page.getByRole('button', { name: 'Save gift price' }).click();
  await expect(page.getByText('Repair pending', { exact: true })).toBeVisible();
  servers.processJob();
  await expect(page.getByText('Plan current', { exact: true })).toBeVisible();
  await page.getByLabel('Edit recipient').selectOption('volunteer-001');
  await page.getByLabel('Excluded SKUs (comma separated)').fill('mug');
  await page.getByRole('button', { name: 'Save recipient preferences' }).click();
  await expect(page.getByText('Repair pending', { exact: true })).toBeVisible();
  servers.processJob();
  await expect(page.getByText('Plan current', { exact: true })).toBeVisible();
  await expect(page.getByRole('table', { name: 'Recipients' }).getByRole('row', { name: /volunteer-001/ })).toContainText('Mug');
});

test('organiser reviews document evidence, marks notifications read and edits inventory', async ({ page }) => {
  await page.goto(`${servers.baseURL}/demo`);
  await page.getByRole('button', { name: 'New event' }).click();
  await page.getByLabel('Event template').selectOption('conference');
  await page.getByRole('button', { name: 'Create event', exact: true }).click();
  await page.getByRole('button', { name: 'Run initial plan' }).click();
  await expect(page.getByText('Repair pending', { exact: true })).toBeVisible();
  servers.processJob();
  await expect(page.getByText('Plan current', { exact: true })).toBeVisible();
  const notifications = page.getByRole('region', { name: 'Notifications' });
  await expect(notifications).toContainText('Plan published; approval pending');
  await notifications.getByRole('button', { name: 'Mark read' }).first().click();
  const doc = page.getByRole('region', { name: 'Review a document' });
  await doc.getByLabel('Planning document').setInputFiles({
    name: 'brief.txt', mimeType: 'text/plain', buffer: Buffer.from('attendees: 110'),
  });
  await expect(doc).toContainText('Conflicting observation');
  await doc.getByRole('button', { name: 'Accept observation' }).click();
  await expect(page.getByText('Repair pending', { exact: true })).toBeVisible();
  servers.processJob();
  await expect(page.getByText('Plan current', { exact: true })).toBeVisible();
  const inventory = page.getByRole('region', { name: 'Resource inventory' });
  await inventory.getByLabel('Resource ID').fill('custom-room');
  await inventory.getByLabel('Resource name').fill('Custom room');
  await inventory.getByLabel('Resource capacity').fill('150');
  await inventory.getByRole('button', { name: 'Save resource' }).click();
  await expect(page.getByText('Repair pending', { exact: true })).toBeVisible();
  servers.processJob();
  await expect(inventory.getByLabel('Resource to edit').getByRole('option', { name: 'Custom room' })).toHaveCount(1);
  await expect(page.getByText('Plan current', { exact: true })).toBeVisible();
  const actions = page.getByRole('region', { name: 'Booking and notification requests' });
  await actions.getByLabel('Action type').selectOption('notification');
  await actions.getByLabel('Action details').fill('Inform volunteers');
  await actions.getByRole('button', { name: 'Queue action' }).click();
  await actions.getByRole('button', { name: 'Approve action' }).click();
  await actions.getByRole('button', { name: 'Deliver locally' }).click();
  await expect(actions).toContainText('Simulated delivery recorded: local-');
});
