import { expect, test } from '@playwright/test';
import { useServers } from './fixtures';

const servers = useServers();

test('anonymous browser workspaces sign in once and restore their own session', async ({ browser }) => {
  const first = await browser.newContext();
  const second = await browser.newContext();
  let signups = 0;
  const tokens: string[] = [];
  try {
    for (const context of [first, second]) {
      await context.route('**/api/auth/config', route => route.fulfill({ json: {
        mode: 'supabase', url: 'https://workspace.example', key: 'sb_publishable_test',
      } }));
      await context.route('https://workspace.example/auth/v1/signup', route => {
        const id = ++signups;
        return route.fulfill({ json: {
          access_token: `access-${id}`, refresh_token: `refresh-${id}`, expires_in: 3600,
        }, headers: { 'Access-Control-Allow-Origin': '*' } });
      });
      await context.route('**/api/events', route => {
        tokens.push(route.request().headers()['authorization']);
        return route.fulfill({ json: [] });
      });
    }
    const firstPage = await first.newPage();
    await firstPage.goto(`${servers.baseURL}/demo`);
    await expect(firstPage.getByRole('button', { name: 'Create event', exact: true })).toBeVisible();
    await firstPage.reload();
    await expect(firstPage.getByRole('button', { name: 'Create event', exact: true })).toBeVisible();
    const secondPage = await second.newPage();
    await secondPage.goto(`${servers.baseURL}/demo`);
    await expect(secondPage.getByRole('button', { name: 'Create event', exact: true })).toBeVisible();
    expect(signups).toBe(2);
    expect(tokens).toEqual(['Bearer access-1', 'Bearer access-1', 'Bearer access-2']);
  } finally {
    await first.close();
    await second.close();
  }
});
