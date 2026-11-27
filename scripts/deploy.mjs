import { execFileSync } from 'node:child_process';
import { closeSync, mkdtempSync, openSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, posix } from 'node:path';
import { isIPv4 } from 'node:net';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('../', import.meta.url));
const files = [
  '.dockerignore',
  '.gitignore',
  '.env.example',
  'Dockerfile',
  'compose.yaml',
  'package.json',
  'package-lock.json',
  'index.html',
  'vite.config.ts',
  'tsconfig.json',
  'playwright.config.ts',
  'web',
  'shared',
  'server',
  'e2e',
  'README.md',
  'public',
  'scripts',
];
const quote = value => "'" + value.replaceAll("'", "'\\''") + "'";

function deploy() {
  const [target = process.env.DEPLOY_DEFAULT, ...extra] = process.argv.slice(2);
  if (target === '--help') {
    console.log('npm run deploy [-- target]  (defaults to DEPLOY_DEFAULT in .env)');
    return;
  }
  if (!target || !/^\w+$/.test(target) || extra.length)
    throw new Error('Choose a named target or set DEPLOY_DEFAULT in .env.');
  const prefix = 'DEPLOY_' + target.toUpperCase() + '_';
  const setting = key => process.env[prefix + key] || '';
  const host = setting('SSH');
  const dest = setting('DIR');
  if (!/^(?:[\w.][\w.-]*@)?[\w][\w.-]*$/.test(host))
    throw new Error('Set ' + prefix + 'SSH to an SSH host or user@host.');
  if (
    !/^[\w./ -]+$/.test(dest) ||
    dest.split('/').includes('..') ||
    ['/', '.'].includes(posix.normalize(dest).replace(/\/$/, '') || '/')
  ) {
    throw new Error('Set ' + prefix + 'DIR to a dedicated deployment directory.');
  }
  const args = [dest];
  for (const [key, env, valid] of [
    ['PORT', 'TIDE_MONITOR_PORT', v => /^\d+$/.test(v) && +v >= 1 && +v <= 65535],
    ['BIND', 'TIDE_MONITOR_BIND', isIPv4],
    ['REQUIRE_AUTH', 'REQUIRE_AUTH', v => /^[01]$/.test(v)],
    [
      'ORIGIN',
      'APP_PUBLIC_ORIGIN',
      v => /^https?:\/\/[\w.-]+(:\d{1,5})?$/.test(v) && URL.canParse(v),
    ],
  ]) {
    const value = setting(key);
    if (!value) continue;
    if (!valid(value)) throw new Error('Invalid ' + prefix + key);
    args.push(env + '=' + value);
  }
  const script = readFileSync(join(root, 'scripts/deploy-remote.sh'), 'utf8').replaceAll(
    '\r\n',
    '\n',
  );
  const remote = ['bash', '-c', script, 'deploy', ...args].map(quote).join(' ');
  const distro = process.platform === 'win32' && setting('WSL_DISTRO');
  const sshArgs = ['-o', 'BatchMode=yes', host, remote];
  const work = mkdtempSync(join(tmpdir(), 'tide-release-'));
  try {
    const archive = join(work, 'release.tgz');
    execFileSync('tar', ['-czf', archive, ...files], { cwd: root, stdio: 'inherit' });
    const fd = openSync(archive, 'r');
    try {
      execFileSync(
        distro ? 'wsl.exe' : 'ssh',
        distro ? ['-d', distro, '--exec', 'ssh', ...sshArgs] : sshArgs,
        {
          stdio: [fd, 'inherit', 'inherit'],
        },
      );
    } finally {
      closeSync(fd);
    }
  } finally {
    rmSync(work, { recursive: true, force: true });
  }
}

try {
  deploy();
} catch (err) {
  console.error(err.status ? 'Deployment failed with exit code ' + err.status : err.message);
  process.exitCode = 1;
}
