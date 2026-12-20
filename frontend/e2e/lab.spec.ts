import { expect, test } from '@playwright/test';
import type { Page } from '@playwright/test';
import { useServers } from './fixtures';

const servers = useServers();

type Outcome = { published: boolean; executed?: number; failure_reason?: string };
type Row = { title: string; equivalent: boolean; selective: Outcome; full_recompute: Outcome };

async function runLab(page: Page) {
  await page.goto(`${servers.baseURL}/demo#lab`);
  await page.getByRole('button', { name: 'Run local evaluation' }).click();
  await expect(page.getByRole('table', { name: 'Scenario results' })).toBeVisible();
}

const sum = (values: (number | undefined)[]) => values.reduce<number>((total, value) => total + (value ?? 0), 0);

test('lab chart matches report counts', async ({ page, request }) => {
  const report: { results: Row[] } = await (await request.get(`${servers.baseURL}/api/evaluation`)).json();
  await runLab(page);
  await expect(page.getByRole('img', { name: 'Tasks executed per scenario, selective versus full rerun' })).toBeVisible();
  const data = page.getByRole('table', { name: 'Chart data: tasks executed per scenario' });
  await expect(data.locator('xpath=..')).toHaveClass(/sr-only/);
  await expect(data.locator('tbody tr')).toHaveCount(report.results.length);
  const column = async (index: number) => sum((await data.locator(`tbody tr td:nth-of-type(${index})`).allInnerTexts())
    .map((text) => (/^\d+$/.test(text.trim()) ? Number(text) : undefined)));
  expect(await column(1)).toBe(sum(report.results.filter((row) => row.selective.published).map((row) => row.selective.executed)));
  expect(await column(2)).toBe(sum(report.results.filter((row) => row.full_recompute.published).map((row) => row.full_recompute.executed)));
  await expect(page.getByRole('img', { name: 'Tasks executed per scenario, selective versus full rerun' })
    .getByText('refused', { exact: true }).first()).toBeAttached();
  // The Lab needs no event, so switching event keeps the report that was run.
  const ids: string[] = [];
  for (const name of ['Lab event A', 'Lab event B']) {
    ids.push((await (await request.post(`${servers.baseURL}/api/events`, { data: { name, attendees: 120, volunteer_count: 20, budget_inr: 50_000 } })).json()).id);
  }
  await page.reload();
  await page.getByRole('button', { name: 'Run local evaluation' }).click();
  await expect(page.getByRole('table', { name: 'Scenario results' })).toBeVisible();
  const select = page.getByLabel('Event', { exact: true });
  await expect(select).not.toHaveValue('');
  const shown = await select.inputValue();
  await select.selectOption(shown === ids[0] ? ids[1] : ids[0]);
  await expect(select).not.toHaveValue(shown);
  await expect(page).toHaveURL(/#lab$/);
  await expect(page.getByRole('table', { name: 'Scenario results' })).toBeVisible();
});

test('chart labels show the reduction and the status region stays mounted', async ({ page }) => {
  await page.goto(`${servers.baseURL}/demo#lab`);
  const status = page.getByRole('region', { name: 'Evaluation results' }).getByRole('status');
  await expect(status).toHaveCount(1);
  await page.getByRole('button', { name: 'Run local evaluation' }).click();
  await expect(page.getByRole('table', { name: 'Scenario results' })).toBeVisible();
  await expect(status).toHaveCount(1);
  await expect(status).toHaveText('');
  const chart = page.getByRole('img', { name: 'Tasks executed per scenario, selective versus full rerun' });
  await expect(chart.getByText('40% fewer').first()).toBeVisible();
});

test('recall shows n/a without impact', async ({ page }) => {
  await runLab(page);
  const table = page.getByRole('table', { name: 'Scenario results' });
  await expect(table.getByRole('columnheader')).toHaveText(['Scenario', 'Selective', 'Full rerun', 'Preserved', 'Revalidated', 'Recall', 'Outcome']);
  const row = table.getByRole('row').filter({ has: page.getByRole('rowheader', { name: 'Unrelated evidence', exact: true }) });
  await expect(row.getByRole('cell').nth(4)).toHaveText('n/a');
  const mug = table.getByRole('row').filter({ has: page.getByRole('rowheader', { name: 'Mug stock drops from 20 to 15', exact: true }) });
  await expect(mug.getByRole('cell')).toHaveText(['3', '5', '2', '0', '100%', 'Same plan as the full rerun']);
});

test('publication checks listed and pending work named', async ({ page }) => {
  await runLab(page);
  const checks = page.getByRole('region', { name: 'Publication checks' });
  await expect(checks.getByRole('row').filter({ hasText: 'passed' })).toHaveCount(2);
  const pending = page.getByRole('region', { name: 'Pending' });
  await expect(pending.getByRole('listitem')).toHaveText(['End-to-end live vector-only baseline: not run', 'Token accounting: not measured']);
  await expect(page.getByRole('region', { name: 'Local evidence checks' })).toContainText('Stale memory and event isolation · passed');
  await expect(page.getByRole('region', { name: 'Local evidence checks' })).toContainText('Shared equipment inventory edit · passed');
  await expect(page.getByRole('region', { name: 'Master-plan scenario coverage' })).toContainText('20 of 20 master-plan scenarios passed.');
});

test('outcome text covers differing, mixed and unexplained results', async ({ page, request }) => {
  const report = await (await request.get(`${servers.baseURL}/api/evaluation`)).json();
  const published = report.results.find((row: Row) => row.selective.published);
  const refused = report.results.find((row: Row) => !row.selective.published);
  report.results = [
    { ...published, scenario: 'differ', title: 'Both differ', equivalent: false },
    { ...published, scenario: 'mixed', title: 'Mixed publish', full_recompute: refused.full_recompute },
    { ...refused, scenario: 'silent', title: 'Silent refusal',
      selective: { published: false, elapsed_ms: 1, prior_plan_preserved: true },
      full_recompute: { published: false, elapsed_ms: 1, prior_plan_preserved: true } },
  ];
  await page.route('**/api/evaluation', (route) => route.fulfill({ json: report }));
  await runLab(page);
  const table = page.getByRole('table', { name: 'Scenario results' });
  const outcome = (title: string) => table.getByRole('row')
    .filter({ has: page.getByRole('rowheader', { name: title, exact: true }) }).getByRole('cell').last();
  await expect(outcome('Both differ')).toHaveText('Outcomes differ between the two strategies');
  await expect(outcome('Mixed publish')).toHaveText('Outcomes differ between the two strategies');
  await expect(outcome('Silent refusal')).toHaveText('Both refused. No reason was recorded.');
  await expect(table).not.toContainText('undefined');
  const data = page.getByRole('table', { name: 'Chart data: tasks executed per scenario' });
  const mixed = data.getByRole('row').filter({ has: page.getByRole('rowheader', { name: 'Mixed publish', exact: true }) });
  await expect(mixed.getByRole('cell')).toHaveText([String(published.selective.executed), 'refused', '—']);
});

test('evaluation failure shows an alert', async ({ page }) => {
  await page.route('**/api/evaluation', (route) => route.fulfill({ status: 500, json: { detail: 'Evaluation broke' } }));
  await page.goto(`${servers.baseURL}/demo#lab`);
  await page.getByRole('button', { name: 'Run local evaluation' }).click();
  await expect(page.getByRole('alert')).toContainText('Evaluation broke');
});

test('lab fits a 390px screen', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await runLab(page);
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390);
});
