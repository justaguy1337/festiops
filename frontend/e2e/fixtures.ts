import { execFileSync, spawn } from 'node:child_process';
import type { ChildProcess } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { createServer } from 'node:net';
import { resolve } from 'node:path';
import { expect, test } from '@playwright/test';

const project = resolve('..');

function availablePort(): Promise<number> {
  return new Promise((accept, reject) => {
    const listener = createServer();
    listener.on('error', reject);
    listener.listen(0, '127.0.0.1', () => {
      const address = listener.address();
      listener.close((error) => {
        if (error || !address || typeof address === 'string') reject(error || new Error('No TCP port'));
        else accept(address.port);
      });
    });
  });
}

/** Starts the API and Vite on free ports with a fresh SQLite database for the calling spec file. */
export function useServers() {
  const database = resolve(project, '.festivia', `e2e-${randomUUID()}.sqlite3`);
  const children: ChildProcess[] = [];
  const servers = {
    baseURL: '',
    processJob() {
      execFileSync('python', ['-m', 'festiops.worker', '--once'], {
        cwd: project, env: { ...process.env, FESTIOPS_DB: database },
      });
    },
  };

  test.beforeAll(async () => {
    const [apiPort, webPort] = await Promise.all([availablePort(), availablePort()]);
    const api = `http://127.0.0.1:${apiPort}`;
    servers.baseURL = `http://127.0.0.1:${webPort}`;
    children.push(spawn('python', ['-m', 'uvicorn', 'festiops.api:create_app', '--factory', '--port', String(apiPort)], {
      cwd: project, env: { ...process.env, FESTIOPS_DB: database }, stdio: 'inherit', windowsHide: true,
    }));
    children.push(spawn(process.execPath, ['./node_modules/vite/bin/vite.js', '--host', '127.0.0.1', '--port', String(webPort), '--strictPort'], {
      env: { ...process.env, FESTIOPS_API_URL: api }, stdio: 'inherit', windowsHide: true,
    }));
    await expect.poll(async () => {
      try { return (await fetch(`${servers.baseURL}/api/health`)).ok; } catch { return false; }
    }, { timeout: 15_000 }).toBe(true);
  });

  test.afterAll(async () => {
    await Promise.all(children.map((child) => new Promise<void>((done) => {
      if (!child.pid || child.exitCode !== null || child.signalCode !== null) return done();
      child.once('exit', () => done());
      child.kill();
    })));
  });

  return servers;
}
