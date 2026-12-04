// Runs the Firebase emulators on the demo project (cannot touch production).
// Uses the portable Java in .tools/ when there is no system Java.
import { spawn } from 'node:child_process';
import { existsSync, readdirSync } from 'node:fs';
import { delimiter, join, resolve } from 'node:path';

const env = { ...process.env };
if (existsSync('.tools')) {
  const jdk = readdirSync('.tools').find((d) => d.startsWith('jdk'));
  if (jdk) env.PATH = resolve(join('.tools', jdk, 'bin')) + delimiter + (env.PATH ?? env.Path);
}
if (env.Path) { env.PATH ??= env.Path; delete env.Path; }
const [mode, command] = process.argv.slice(2);
const base = 'npx firebase --project demo-shop-erp';
const line = mode === 'exec' ? `${base} emulators:exec "${command}"` : `${base} emulators:start --import emulator-data --export-on-exit`;
spawn(line, { stdio: 'inherit', shell: true, env }).on('exit', (code) => process.exit(code ?? 1));
