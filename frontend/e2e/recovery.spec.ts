import { expect, test } from '@playwright/test';
import type { Page } from '@playwright/test';
import { useServers } from './fixtures';

const servers = useServers();
const processJob = () => servers.processJob();

test('organiser creates a plan, reports a shortfall and inspects selective recovery', async ({ page }) => {
  await page.goto(`${servers.baseURL}/demo`);
  await page.getByRole('button', { name: 'Create event', exact: true }).click();
  await page.getByRole('button', { name: 'Run initial plan' }).click();
  await expect(page.getByText('Repair pending', { exact: true })).toBeVisible();
  processJob();
  await expect(page.getByText('Plan current', { exact: true })).toBeVisible();
  await expect(page.getByText('₹45,000', { exact: true })).toBeVisible();

  await page.getByRole('navigation', { name: 'Workspace' }).getByRole('link', { name: 'GiftChain', exact: true }).click();
  const recipients = page.getByRole('table', { name: 'Recipients' });
  await expect(recipients.getByRole('columnheader')).toHaveText(['Recipient', 'Prefers', 'Excludes', 'Price limit']);
  await expect(recipients.locator('tbody tr')).toHaveCount(20);
  await expect(page.getByText('Pickup: 17:00 at the welcome desk')).toHaveCount(1);
  await expect(page.getByText('Comparison needs two published runs')).toBeVisible();
  await page.getByLabel('New available quantity').fill('15');
  await page.getByRole('button', { name: 'Submit update' }).click();
  await expect(page.getByText('Last published', { exact: true })).toBeVisible();
  processJob();
  await expect(page.getByRole('row', { name: /Notebook 5/ })).toBeVisible();
  const diff = page.getByRole('table', { name: 'Allocation before and after' });
  await expect(diff.getByRole('row', { name: /^Mug 20 → 15$/ })).toBeVisible();
  await expect(diff.getByRole('row', { name: /^Notebook 0 → 5$/ })).toBeVisible();

  await page.getByRole('navigation', { name: 'Workspace' }).getByRole('link', { name: 'Graph', exact: true }).click();
  await page.locator('.react-flow__node[data-id="allocation"]').click();
  await expect(page.getByRole('heading', { name: 'Fact versions' })).toBeVisible();
  await expect(page.getByText('catalog/mug', { exact: false })).toBeVisible();

  await page.getByRole('navigation', { name: 'Workspace' }).getByRole('link', { name: 'SYNAPSE', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'Executed 3' })).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Reused 2' })).toBeVisible();
  await page.getByRole('button', { name: 'Approve revision' }).click();
  await expect(page.getByText('Approved for this revision')).toBeVisible();
  await page.getByRole('navigation', { name: 'Workspace' }).getByRole('link', { name: 'SYNAPSE', exact: true }).click();
  const comparison = page.getByRole('region', { name: 'Run comparison' });
  const allocation = comparison.getByRole('row', { name: /^Allocation / });
  await expect(allocation.getByRole('cell').nth(2)).toContainText('Mug × 20');
  await expect(allocation.getByRole('cell').nth(3)).toContainText('Mug × 15');
  await expect(allocation.getByRole('cell').nth(3)).toContainText('Notebook × 5');
  await expect(comparison.getByRole('row', { name: /^Budget / })).toContainText('₹45,000');
  await expect(comparison.getByRole('row', { name: /^Budget / })).toContainText('₹45,250');
  for (const task of ['Venue', 'Schedule']) {
    await expect(comparison.getByRole('row', { name: new RegExp(`^${task} Unchanged Reused`) })).toBeVisible();
  }
});

test('venue cancellation selects a fitting backup and shows why the next repair cannot publish', async ({ page }) => {
  await page.goto(`${servers.baseURL}/demo`);
  await page.getByRole('button', { name: 'New event' }).click();
  await page.getByLabel('Event name').fill('Venue cancellation demo');
  await page.getByRole('button', { name: 'Create event', exact: true }).click();
  await page.getByRole('button', { name: 'Run initial plan' }).click();
  await expect(page.getByText('Repair pending', { exact: true })).toBeVisible();
  processJob();
  await expect(page.getByRole('region', { name: 'Current venue' }).getByText('College auditorium', { exact: true })).toBeVisible();

  await page.getByRole('button', { name: 'Cancel current venue' }).click();
  await expect(page.getByText('Repair pending', { exact: true })).toBeVisible();
  processJob();
  await expect(page.getByRole('region', { name: 'Current venue' }).getByText('Community hall', { exact: true })).toBeVisible();
  await expect(page.getByText(/Capacity: 130/)).toBeVisible();
  await expect(page.getByText('₹46,500', { exact: true })).toBeVisible();

  await page.getByRole('navigation', { name: 'Workspace' }).getByRole('link', { name: 'SYNAPSE', exact: true }).click();
  const trace = page.getByRole('region', { name: 'Latest run' });
  await expect(trace.getByRole('heading', { name: 'Executed 3' })).toBeVisible();
  await expect(trace.getByRole('heading', { name: 'Reused 2' })).toBeVisible();
  await expect(trace.getByRole('listitem').filter({ hasText: /^Allocation$/ })).toBeVisible();
  await expect(trace.getByRole('listitem').filter({ hasText: /^Fulfilment$/ })).toBeVisible();

  await page.getByRole('navigation', { name: 'Workspace' }).getByRole('link', { name: 'Event', exact: true }).click();
  await page.getByRole('button', { name: 'Cancel current venue' }).click();
  await expect(page.getByText('Repair pending', { exact: true })).toBeVisible();
  processJob();
  await expect(page.getByRole('alert')).toContainText('No available venue can fit 120 attendees. Seminar room seats 90.');
  await expect(page.getByRole('heading', { name: 'Last published venue' })).toBeVisible();
  await expect(page.getByRole('region', { name: 'Last published venue' }).getByText('Community hall', { exact: true })).toBeVisible();
  await expect(page.getByText('Published revision 2', { exact: true })).toBeVisible();
  await page.getByRole('navigation', { name: 'Workspace' }).getByRole('link', { name: 'SYNAPSE', exact: true }).click();
  await expect(page.getByText('Revision 3 · Failed')).toBeVisible();
  await expect(page.getByRole('region', { name: 'Event runs' }).getByText(/Seminar room seats 90/)).toBeVisible();
  await expect(page.getByText('Currently published')).toBeVisible();
  await expect(page.getByLabel('After revision').locator('option')).toHaveText(['Revision 2', 'Revision 1']);
  await expect(page.getByRole('row', { name: /^Venue Changed / })).toContainText('Community hall');
});

test('volunteer cancellation reassigns duties and gifts while preserving the venue', async ({ page }) => {
  await page.goto(`${servers.baseURL}/demo`);
  await page.getByRole('button', { name: 'New event' }).click();
  await page.getByLabel('Event name').fill('Volunteer cancellation demo');
  await page.getByRole('button', { name: 'Create event', exact: true }).click();
  await page.getByRole('button', { name: 'Run initial plan' }).click();
  await expect(page.getByText('Repair pending', { exact: true })).toBeVisible();
  processJob();

  const roster = page.getByRole('region', { name: 'Volunteer roster' });
  const duties = roster.getByRole('list', { name: 'Duty assignments' });
  const setup = duties.getByRole('listitem').filter({ hasText: 'Setup' });
  await expect(roster.getByText('20 active', { exact: true })).toBeVisible();
  const departing = await setup.locator('strong').innerText();
  // The cancellation form moved from the roster to the Disruptions column.
  const disruptions = page.getByRole('region', { name: 'Disruptions' });
  await disruptions.getByLabel('Volunteer who cancelled').selectOption(departing);
  await disruptions.getByRole('button', { name: 'Report volunteer cancellation' }).click();
  await expect(page.getByText('Repair pending', { exact: true })).toBeVisible();
  processJob();

  await expect(roster.getByText('19 active', { exact: true })).toBeVisible();
  await expect(duties.getByText(departing, { exact: true })).toHaveCount(0);
  await expect(setup.locator('strong')).toHaveText(/volunteer-/);
  await expect(page.getByRole('region', { name: 'Current venue' }).getByText('College auditorium', { exact: true })).toBeVisible();
  await expect(page.getByText('₹44,750', { exact: true })).toBeVisible();

  await page.getByRole('navigation', { name: 'Workspace' }).getByRole('link', { name: 'GiftChain', exact: true }).click();
  await expect(page.getByRole('row', { name: /Mug 19/ })).toBeVisible();
  await page.getByText('Recipient assignments · 19', { exact: true }).click();
  await expect(page.getByText(departing, { exact: true })).toHaveCount(0);

  await page.getByRole('navigation', { name: 'Workspace' }).getByRole('link', { name: 'SYNAPSE', exact: true }).click();
  const trace = page.getByRole('region', { name: 'Latest run' });
  await expect(trace.getByRole('heading', { name: 'Executed 4' })).toBeVisible();
  const executed = trace.getByRole('heading', { name: 'Executed 4' }).locator('..');
  for (const task of ['Schedule', 'Allocation', 'Budget', 'Fulfilment']) {
    await expect(executed.getByRole('listitem').filter({ hasText: new RegExp(`^${task}$`) })).toBeVisible();
  }
  const reused = trace.getByRole('heading', { name: 'Reused 1' }).locator('..');
  await expect(reused.getByRole('listitem')).toHaveText('Venue');
});

test('vendor and equipment repairs preserve gifts and explain overlapping resource conflicts', async ({ page }) => {
  await page.goto(`${servers.baseURL}/demo`);
  await page.getByRole('button', { name: 'New event' }).click();
  await page.getByLabel('Event name').fill('Vendor and equipment demo');
  await page.getByRole('button', { name: 'Create event', exact: true }).click();
  await page.getByRole('button', { name: 'Run initial plan' }).click();
  await expect(page.getByText('Repair pending', { exact: true })).toBeVisible();
  processJob();

  const logistics = page.getByRole('region', { name: 'Vendors and equipment' });
  const checkIn = logistics.getByRole('row', { name: /Check-in display/ });
  const stage = logistics.getByRole('row', { name: /Stage presentation/ });
  await expect(checkIn).toContainText('Projector A');
  await expect(stage).toContainText('Projector B');
  await logistics.getByRole('button', { name: 'Mark Campus Catering unavailable' }).click();
  await expect(page.getByText('Repair pending', { exact: true })).toBeVisible();
  processJob();
  await expect(logistics.getByRole('row', { name: /Dinner service.*Community Kitchen/ })).toContainText('Serves 130');
  await expect(page.getByText('₹46,500', { exact: true })).toBeVisible();

  await checkIn.getByRole('button', { name: 'Mark Projector A unavailable' }).click();
  await expect(page.getByText('Repair pending', { exact: true })).toBeVisible();
  processJob();
  await expect(checkIn).toContainText('Projector C');
  await expect(stage).toContainText('Projector B');
  await expect(page.getByText('₹46,900', { exact: true })).toBeVisible();
  await page.getByRole('navigation', { name: 'Workspace' }).getByRole('link', { name: 'SYNAPSE', exact: true }).click();
  const executed = page.getByRole('heading', { name: 'Executed 2' }).locator('..');
  await expect(executed.getByRole('listitem')).toHaveText(['Schedule', 'Budget']);
  const reused = page.getByRole('heading', { name: 'Reused 3' }).locator('..');
  await expect(reused.getByRole('listitem')).toHaveText(['Venue', 'Allocation', 'Fulfilment']);

  await page.getByRole('navigation', { name: 'Workspace' }).getByRole('link', { name: 'Event', exact: true }).click();
  await checkIn.getByRole('button', { name: 'Mark Projector C unavailable' }).click();
  await expect(page.getByText('Repair pending', { exact: true })).toBeVisible();
  processJob();
  await expect(page.getByRole('alert')).toContainText('Equipment conflict');
  await expect(page.getByRole('alert')).toContainText('Check-in display (17:45–18:15)');
  await expect(page.getByRole('alert')).toContainText('Stage presentation (18:00–18:45)');
  await expect(page.getByText('Published revision 3', { exact: true })).toBeVisible();
  await expect(checkIn).toContainText('Projector C');
});

test('Evaluation Lab measures both local strategies and explains rejected repairs', async ({ page, request }) => {
  const eventsBefore = await (await request.get(`${servers.baseURL}/api/events`)).json();
  await page.goto(`${servers.baseURL}/demo`);
  await page.getByRole('navigation', { name: 'Workspace' }).getByRole('link', { name: 'Evaluation Lab', exact: true }).click();
  await page.getByRole('button', { name: 'Run local evaluation' }).click();
  const results = page.getByRole('region', { name: 'Evaluation results' });
  await expect(results).toContainText('17 of 17 scenarios agreed.');
  const table = results.getByRole('table', { name: 'Scenario results' });
  const chart = results.getByRole('table', { name: 'Chart data: tasks executed per scenario' });
  const checks = page.getByRole('region', { name: 'Publication checks' });
  await expect(checks.getByRole('row', { name: /^Overlapping shared booking passed / })).toBeVisible();
  await expect(checks.getByRole('row', { name: /^Cancelled worker publication passed / })).toBeVisible();
  const download = page.waitForEvent('download');
  await results.getByRole('button', { name: 'Download evaluation report' }).click();
  expect((await download).suggestedFilename()).toBe('festiops-local-evaluation.json');
  for (const [name, tasks, reduction] of [
    ['Mug stock drops from 20 to 15', '3', '40%'],
    ['Venue cancellation', '3', '40%'],
    ['Volunteer cancellation', '4', '20%'],
    ['Caterer unavailable', '2', '60%'],
    ['Check-in projector unavailable', '2', '60%'],
    ['Mug stock increases to 25', '0', '100%'],
  ]) {
    const row = table.getByRole('row').filter({ has: page.getByRole('rowheader', { name, exact: true }) });
    await expect(row.getByRole('cell').nth(0)).toHaveText(tasks);
    await expect(row.getByRole('cell').nth(1)).toHaveText('5');
    await expect(row.getByRole('cell').last()).toHaveText(/^Same plan/);
    const bars = chart.getByRole('row').filter({ has: page.getByRole('rowheader', { name, exact: true }) });
    await expect(bars.getByRole('cell')).toHaveText([tasks, '5', reduction]);
  }
  const details = page.getByRole('region', { name: 'Scenario details' });
  const selective = details.getByRole('region', { name: 'Selective repair' });
  const full = details.getByRole('region', { name: 'Full rerun' });
  await expect(selective).toContainText('Venue, Schedule');
  await expect(full).toContainText(/Published · \d+\.\d{3} ms/);
  await details.getByLabel('Scenario', { exact: true }).selectOption('harmless_stock_increase');
  await expect(selective).toContainText('Revalidated within preserved · 1');
  for (const [scenario, title, reason] of [
    ['no_venue_fits', 'No venue fits', 'Seminar room seats 90'],
    ['overlapping_equipment_conflict', 'Overlapping equipment conflict', 'Equipment conflict'],
  ]) {
    const row = table.getByRole('row').filter({ has: page.getByRole('rowheader', { name: title, exact: true }) });
    await expect(row.getByRole('cell')).toHaveText(['refused', 'refused', '—', '—', 'n/a', new RegExp(`^Both refused\\. .*${reason}`)]);
    const bars = chart.getByRole('row').filter({ has: page.getByRole('rowheader', { name: title, exact: true }) });
    await expect(bars.getByRole('cell')).toHaveText(['refused', 'refused', '—']);
    await details.getByLabel('Scenario', { exact: true }).selectOption(scenario);
    await expect(selective).toContainText(reason);
    await expect(selective).toContainText('Prior published plan preserved.');
    await expect(full).toContainText(reason);
  }
  expect(await (await request.get(`${servers.baseURL}/api/events`)).json()).toEqual(eventsBefore);
});

test('a roster needing substitutes gets a compatible published gift mix', async ({ page, request }) => {
  const response = await request.post(`${servers.baseURL}/api/events`, { data: {
    name: 'Compatible gifts', attendees: 120, volunteer_count: 2, budget_inr: 50_000,
    recipients: [{ id: 'notebook-recipient', excluded_skus: ['mug', 'bottle'] },
      { id: 'mug-recipient', max_unit_price_inr: 250 }],
  } });
  expect(response.ok()).toBeTruthy();
  await page.goto(`${servers.baseURL}/demo`);
  await page.getByLabel('Event', { exact: true }).selectOption({ label: 'Compatible gifts' });
  await page.getByRole('button', { name: 'Run initial plan' }).click();
  await expect(page.getByText('Repair pending', { exact: true })).toBeVisible();
  processJob();
  await expect(page.getByText('₹40,550', { exact: true })).toBeVisible();
  await page.getByRole('navigation', { name: 'Workspace' }).getByRole('link', { name: 'GiftChain', exact: true }).click();
  await expect(page.getByRole('row', { name: /Notebook 1/ })).toBeVisible();
  await expect(page.getByRole('row', { name: /Mug 1/ })).toBeVisible();
  await page.getByText('Recipient assignments · 2', { exact: true }).click();
  await expect(page.getByRole('listitem').filter({ hasText: 'notebook-recipient' })).toContainText('Notebook');
});

test('the organiser edits a slot, inspects its evidence, cancels a repair and retries', async ({ page }) => {
  await page.goto(`${servers.baseURL}/demo`);
  await page.getByRole('button', { name: 'New event' }).click();
  await page.getByLabel('Event name').fill('Editable schedule');
  await page.getByRole('button', { name: 'Create event', exact: true }).click();
  await page.getByRole('button', { name: 'Run initial plan' }).click();
  await expect(page.getByText('Repair pending', { exact: true })).toBeVisible();
  processJob();
  const dinner = page.getByRole('row', { name: /Dinner service/ });
  await dinner.getByRole('button', { name: 'Edit Dinner service time' }).click();
  await page.getByLabel('Slot start', { exact: true }).fill('19:00');
  await page.getByLabel('Slot end', { exact: true }).fill('20:00');
  await page.getByRole('button', { name: 'Save schedule slot' }).click();
  await expect(page.getByText('Repair pending', { exact: true })).toBeVisible();
  processJob();
  await expect(dinner).toContainText('19:00–20:00');
  await page.getByRole('navigation', { name: 'Workspace' }).getByRole('link', { name: 'SYNAPSE', exact: true }).click();
  const history = page.getByRole('region', { name: 'Historical contracts' });
  await history.getByLabel('Evidence revision', { exact: true }).selectOption({ label: 'Revision 2' });
  await history.getByLabel('Decision to inspect', { exact: true }).selectOption('schedule');
  await expect(history.getByText('schedule_slots · v1 · Organiser schedule edit', { exact: true })).toBeVisible();
  await page.getByRole('navigation', { name: 'Workspace' }).getByRole('link', { name: 'Event', exact: true }).click();
  await page.getByLabel('Budget limit (INR)').fill('51000');
  await page.getByRole('button', { name: 'Save planning inputs' }).click();
  await expect(page.getByText('Repair pending', { exact: true })).toBeVisible();
  await page.getByRole('navigation', { name: 'Workspace' }).getByRole('link', { name: 'SYNAPSE', exact: true }).click();
  await page.getByRole('button', { name: 'Cancel run', exact: true }).click();
  await expect(page.getByRole('region', { name: 'Latest run' }).getByText('Run cancelled by organiser', { exact: true })).toBeVisible();
  await page.getByRole('navigation', { name: 'Workspace' }).getByRole('link', { name: 'Event', exact: true }).click();
  await expect(page.getByText('Published revision 2', { exact: true })).toBeVisible();
  await page.getByRole('navigation', { name: 'Workspace' }).getByRole('link', { name: 'SYNAPSE', exact: true }).click();
  await page.getByRole('button', { name: 'Retry run', exact: true }).click();
  await expect(page.getByText('Repair pending', { exact: true })).toBeVisible();
  processJob();
  await expect(page.getByText('Plan current', { exact: true })).toBeVisible();
  await page.getByRole('navigation', { name: 'Workspace' }).getByRole('link', { name: 'Event', exact: true }).click();
  await expect(page.getByText('Published revision 3', { exact: true })).toBeVisible();
  await expect(page.getByText('₹6,000', { exact: true })).toBeVisible();
});

test('dated events share local equipment and keep the first publication', async ({ page }) => {
  await page.goto(`${servers.baseURL}/demo`);
  for (const name of ['First dated event', 'Second dated event']) {
    await page.getByRole('button', { name: 'New event' }).click();
    await page.getByLabel('Event name').fill(name);
    await page.getByLabel('Event date (optional)', { exact: true }).fill('2030-02-01');
    await page.getByRole('button', { name: 'Create event', exact: true }).click();
    await page.getByRole('button', { name: 'Run initial plan' }).click();
    await expect(page.getByText('Repair pending', { exact: true })).toBeVisible();
    processJob();
    if (name === 'First dated event') {
      await expect(page.getByText('Plan current', { exact: true })).toBeVisible();
    }
  }
  await expect(page.getByRole('alert')).toContainText('No available');
  await page.getByLabel('Event', { exact: true }).selectOption({ label: 'First dated event' });
  await expect(page.getByText('Published revision 1', { exact: true })).toBeVisible();
  await expect(page.getByRole('row', { name: /Check-in display.*Projector A/ })).toBeVisible();
});

async function plannedEvent(page: Page, name: string) {
  await page.goto(`${servers.baseURL}/demo`);
  await page.getByRole('button', { name: 'New event' }).click();
  await page.getByLabel('Event name').fill(name);
  await page.getByRole('button', { name: 'Create event', exact: true }).click();
  await page.getByRole('button', { name: 'Run initial plan' }).click();
  await expect(page.getByText('Repair pending', { exact: true })).toBeVisible();
  processJob();
  await expect(page.getByText('Plan current', { exact: true })).toBeVisible();
}

const workspaceTab = (page: Page, name: string) =>
  page.getByRole('navigation', { name: 'Workspace' }).getByRole('link', { name, exact: true });

test('recovery history strip lists latest runs', async ({ page }) => {
  await plannedEvent(page, 'Recovery strip');
  await workspaceTab(page, 'GiftChain').click();
  await page.getByLabel('New available quantity').fill('15');
  await page.getByRole('button', { name: 'Submit update' }).click();
  await expect(page.getByText('Last published', { exact: true })).toBeVisible();
  processJob();
  await expect(page.getByRole('row', { name: /Notebook 5/ })).toBeVisible();
  await workspaceTab(page, 'Event').click();
  const strip = page.getByRole('list', { name: 'Recent recoveries' });
  await expect(strip.getByRole('listitem').first()).toContainText(/succeeded/i);
  await expect(strip.getByRole('listitem').first()).toContainText('Stock update');
  await expect(strip.getByRole('listitem')).toHaveCount(2);
});

test('pending approval is announced', async ({ page }) => {
  await plannedEvent(page, 'Approval line');
  await expect(page.getByText('Revision 1 awaits approval')).toBeVisible();
  await expect(page.getByRole('link', { name: /awaits approval|Review in SYNAPSE/ })).toHaveAttribute('href', '#synapse');
});

test('stale tasks are named', async ({ page }) => {
  await plannedEvent(page, 'Stale names');
  await page.getByRole('button', { name: 'Cancel current venue' }).click();
  await expect(page.getByText('Repair pending', { exact: true })).toBeVisible();
  await expect(page.getByText(/^Waiting to rerun: .*Venue/)).toBeVisible();
  processJob();
  await expect(page.getByText(/^Waiting to rerun:/)).toHaveCount(0);
});

test('a pending repair lights at most one orange element per workspace', async ({ page }) => {
  await plannedEvent(page, 'One ember');
  await page.getByRole('button', { name: 'Cancel current venue' }).click();
  await expect(page.getByText('Repair pending', { exact: true })).toBeVisible();
  // Ember #c96a37 and flame #e69062 from theme.css.
  const countLit = () => page.evaluate(() => {
    const orange = ['rgb(201, 106, 55)', 'rgb(230, 144, 98)'];
    const props = ['color', 'border-top-color', 'border-right-color', 'border-bottom-color', 'border-left-color',
      'outline-color', 'stroke', 'fill'];
    const logo = document.querySelector('a[aria-label="FestiOps home"]');
    return [...document.querySelectorAll('body *')].filter((element) => {
      if (logo?.contains(element) || element.matches(':focus-visible')) return false;
      const rect = element.getBoundingClientRect();
      const style = getComputedStyle(element);
      if (!rect.width || !rect.height || style.visibility === 'hidden') return false;
      return props.some((prop) => {
        if (!orange.includes(style.getPropertyValue(prop))) return false;
        // A border or outline only shows if it has width and style; text colour only if the element has text.
        if (prop.startsWith('border-')) {
          const side = prop.split('-')[1];
          return style.getPropertyValue(`border-${side}-style`) !== 'none' && parseFloat(style.getPropertyValue(`border-${side}-width`)) > 0;
        }
        if (prop === 'outline-color') return style.outlineStyle !== 'none' && parseFloat(style.outlineWidth) > 0;
        if (prop === 'color') return [...element.childNodes].some((node) => node.nodeType === 3 && node.textContent?.trim());
        return element instanceof SVGElement;
      });
    }).length;
  });
  await expect(page.getByText(/^Waiting to rerun: .*Venue/)).toBeVisible();
  expect(await countLit()).toBeLessThanOrEqual(1);
  await workspaceTab(page, 'Graph').click();
  await expect(page.locator('.react-flow__node.state-review').first()).toBeVisible();
  expect(await countLit()).toBeLessThanOrEqual(1);
  processJob();
});

test('disruption controls disable while a request is in flight', async ({ page }) => {
  await plannedEvent(page, 'Double click');
  let requests = 0;
  await page.route('**/venue-cancellations', async (route) => {
    requests += 1;
    await new Promise((done) => setTimeout(done, 500));
    await route.continue();
  });
  const cancel = page.getByRole('button', { name: 'Cancel current venue' });
  await cancel.dblclick();
  await expect(cancel).toBeDisabled();
  await expect(page.getByText('Repair pending', { exact: true })).toBeVisible();
  expect(requests).toBe(1);
  processJob();
});

test('landing page demonstrates recovery and opens the dashboard', async ({ page }) => {
  await page.goto(servers.baseURL);
  await expect(page.getByRole('heading', { level: 1 })).toContainText('A supplier runs short.');
  const readout = page.locator('[aria-live="polite"]');
  await expect(readout).toContainText('Rerun · 3');
  await expect(readout).toContainText('INR 45,250');

  await page.getByRole('button', { name: 'Venue cancellation' }).click();
  await expect(page.getByRole('button', { name: 'Venue cancellation' })).toHaveAttribute('aria-pressed', 'true');
  await expect(readout).toContainText('Community hall');
  await page.getByRole('button', { name: 'Apply the next disruption' }).click();
  await expect(readout).toContainText('Seminar room seats 90');
  await expect(readout).toContainText('previous revision stays published');

  await page.getByRole('button', { name: 'Resource conflict' }).click();
  await expect(readout).toContainText('Projector C');

  await page.getByRole('navigation', { name: 'Sections' }).first().getByRole('link', { name: 'Results' }).click();
  await expect(page).toHaveURL(/#results$/);
  await expect(page.getByRole('table')).toContainText('Mug stock drops from 20 to 15');
  const outcomes = page.locator('#results tbody tr td:last-child');
  expect(await outcomes.count()).toBeGreaterThan(0);
  for (const text of await outcomes.allInnerTexts()) expect(text).toMatch(/^(Same plan|Both refused|Outcomes differ)/);
  await expect(page.locator('meta[name="theme-color"]')).toHaveAttribute('content', '#24231f');

  const question = page.locator('details').filter({ hasText: 'What is SYNAPSE?' });
  await question.locator('summary').click();
  await expect(question).toHaveAttribute('open', '');
  await expect(question).toContainText('knows nothing about events');

  await page.getByRole('banner').getByRole('link', { name: /live demo/i }).click();
  await expect(page).toHaveURL(/\/demo(\?event=[^#]+#event)?$/);
  await expect(page.getByRole('link', { name: 'FestiOps home' })).toBeVisible();
  await page.getByRole('link', { name: 'FestiOps home' }).click();
  await expect(page.getByRole('heading', { level: 1 })).toContainText('A supplier runs short.');
});
