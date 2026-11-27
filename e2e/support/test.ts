import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { mkdtemp, realpath, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { basename, dirname, join } from 'node:path';
import { createInterface } from 'node:readline';
import { test as base } from '@playwright/test';

export { expect } from '@playwright/test';
export const test = base.extend<{ appErrors: void; configured: boolean }>({
  configured: [true, { option: true }],
  baseURL: async ({ configured }, use) => {
    const temp = await realpath(tmpdir());
    const directory = await mkdtemp(join(temp, 'tide-monitor-qa-'));
    const processHandle = spawn(process.execPath, ['e2e/support/serve.ts'], {
      env: { ...process.env, DATA_DIR: directory, QA_CONFIGURED: configured ? '1' : '0' },
      stdio: ['ignore', 'pipe', 'pipe'],
    });
    const reader = createInterface({ input: processHandle.stdout });
    let output = '';
    processHandle.stderr.on('data', chunk => {
      output += String(chunk);
    });
    const closed = once(processHandle, 'exit');
    try {
      const url = await new Promise<string>((resolve, reject) => {
        const timer = setTimeout(
          () => reject(new Error('QA server startup timed out. ' + output)),
          10_000,
        );
        const finish = () => clearTimeout(timer);
        reader.on('line', line => {
          if (line.startsWith('QA_READY ')) {
            finish();
            resolve(line.slice(9));
          } else output += line + '\n';
        });
        processHandle.once('exit', () => {
          finish();
          reject(new Error('QA server exited. ' + output));
        });
        processHandle.once('error', error => {
          finish();
          reject(error);
        });
      });
      await use(url);
    } finally {
      reader.close();
      processHandle.kill();
      await closed;
      if (dirname(directory) === temp && basename(directory).startsWith('tide-monitor-qa-')) {
        await rm(directory, { recursive: true, force: true, maxRetries: 3 });
      }
    }
  },
  appErrors: [
    async ({ page }, use) => {
      const errors: string[] = [];
      page.on('pageerror', error => errors.push(error.message));
      await use();
      if (errors.length) throw new Error(errors.join('\n'));
    },
    { auto: true },
  ],
});
