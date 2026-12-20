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
      await context.route('**/api/auth/session', route => route.fulfill({ json: {
        mode: 'supabase', id: route.request().headers()['authorization'], guest: true, email: null, demo_used: false,
      } }));
      await context.route('**/api/events', route => {
        tokens.push(route.request().headers()['authorization']);
        return route.fulfill({ json: [] });
      });
    }
    const firstPage = await first.newPage();
    await firstPage.goto(`${servers.baseURL}/demo`);
    await firstPage.getByRole('button', { name: 'Try demo without an account' }).click();
    await expect(firstPage.getByRole('button', { name: 'Create event', exact: true })).toBeVisible();
    await firstPage.reload();
    await expect(firstPage.getByRole('button', { name: 'Create event', exact: true })).toBeVisible();
    await firstPage.getByRole('button', { name: 'Sign in / register' }).click();
    await firstPage.getByRole('button', { name: 'Try demo without an account' }).click();
    await expect(firstPage.getByRole('button', { name: 'Create event', exact: true })).toBeVisible();
    const secondPage = await second.newPage();
    await secondPage.goto(`${servers.baseURL}/demo`);
    await secondPage.getByRole('button', { name: 'Try demo without an account' }).click();
    await expect(secondPage.getByRole('button', { name: 'Create event', exact: true })).toBeVisible();
    expect(signups).toBe(2);
    expect(tokens).toEqual(['Bearer access-1', 'Bearer access-1', 'Bearer access-1', 'Bearer access-2']);
  } finally {
    await first.close();
    await second.close();
  }
});

test('email account registration, sign-in and sign-out use Supabase credentials', async ({ page }) => {
  let signups = 0;
  let signins = 0;
  let logouts = 0;
  await page.route('**/api/auth/config', route => route.fulfill({ json: { mode: 'supabase', url: 'https://workspace.example', key: 'sb_publishable_test' } }));
  await page.route('https://workspace.example/auth/v1/signup?*', route => {
    signups++;
    expect(route.request().postDataJSON()).toMatchObject({ email: 'organiser@example.test', password: 'TestPassword123!' });
    return route.fulfill({ json: { user: { id: 'account' } }, headers: { 'Access-Control-Allow-Origin': '*' } });
  });
  await page.route('https://workspace.example/auth/v1/token?grant_type=password', route => {
    signins++;
    expect(route.request().postDataJSON()).toMatchObject({ email: 'organiser@example.test', password: 'TestPassword123!' });
    return route.fulfill({ json: { access_token: 'account-token', refresh_token: 'account-refresh', expires_in: 3600, user: { id: 'account', is_anonymous: false } }, headers: { 'Access-Control-Allow-Origin': '*' } });
  });
  await page.route('https://workspace.example/auth/v1/logout?scope=local', route => {
    logouts++;
    return route.fulfill({ status: 204, headers: { 'Access-Control-Allow-Origin': '*' } });
  });
  await page.route('**/api/auth/session', route => route.fulfill({ json: { mode: 'supabase', id: 'account', guest: false, email: 'organiser@example.test', demo_used: false } }));
  await page.route('**/api/events', route => {
    expect(route.request().headers()['authorization']).toBe('Bearer account-token');
    return route.fulfill({ json: [] });
  });
  await page.goto(`${servers.baseURL}/demo`);
  await page.getByRole('button', { name: 'Create an account', exact: true }).click();
  await page.getByLabel('Email address').fill('organiser@example.test');
  await page.getByLabel('Password').fill('TestPassword123!');
  await page.getByRole('button', { name: 'Create account', exact: true }).click();
  await expect(page.getByText('Check your email to confirm your account, then sign in here.')).toBeVisible();
  await page.getByLabel('Email address').fill('organiser@example.test');
  await page.getByLabel('Password').fill('TestPassword123!');
  await page.getByRole('button', { name: 'Sign in', exact: true }).click();
  await expect(page.getByText('organiser@example.test', { exact: true })).toBeVisible();
  await page.getByRole('button', { name: 'Sign out' }).click();
  await expect(page.getByRole('heading', { name: 'Sign in to FestiOps' })).toBeVisible();
  expect([signups, signins, logouts]).toEqual([1, 1, 1]);
});
