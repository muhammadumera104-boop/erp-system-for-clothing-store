// Run this yourself: `node scripts/set-secrets.mjs`
// Sends your secrets from this computer straight to Vercel (Production), then redeploys.
// Nothing is written into the project, and no secret value is printed.
import { spawnSync } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { readdirSync, readFileSync, rmSync, statSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { createInterface } from 'node:readline';
import { Writable } from 'node:stream';

let hide = false;
const output = new Writable({ write(chunk, _enc, done) { if (!hide) process.stdout.write(chunk); done(); } });
const rl = createInterface({ input: process.stdin, output, terminal: true });
const ask = (question, secret = false) => new Promise((resolve) => {
  rl.question(question, (answer) => { if (secret) process.stdout.write('\n'); hide = false; resolve(answer.trim()); });
  hide = secret;
});
const vercel = (args, input) => spawnSync(`vercel ${args}`, { input, shell: true, stdio: [input === undefined ? 'inherit' : 'pipe', 'inherit', 'inherit'] }).status === 0;
const save = (name, value) => {
  if (!vercel(`env add ${name} production --sensitive --force --yes`, value)) throw new Error(`Could not save ${name}`);
  console.log(`OK  ${name}`);
};

// 1. Firebase service account: newest downloaded key file.
const downloads = join(homedir(), 'Downloads');
const keyFile = readdirSync(downloads)
  .filter((f) => /^shop-erp-system.*firebase-adminsdk.*\.json$/i.test(f))
  .map((f) => join(downloads, f))
  .sort((a, b) => statSync(b).mtimeMs - statSync(a).mtimeMs)[0];
if (!keyFile) {
  console.error('No key file in Downloads. Firebase console > Project settings > Service accounts > Generate new private key, then run this again.');
  process.exit(1);
}
const account = JSON.parse(readFileSync(keyFile, 'utf8'));
if (account.project_id !== 'shop-erp-system' || !account.private_key) throw new Error('That file is not a shop-erp-system service account key.');

console.log(`Using ${keyFile}\n`);
const cloud = await ask('Cloudinary cloud name (Enter to skip images): ');
const apiKey = cloud ? await ask('Cloudinary API key: ') : '';
const apiSecret = cloud ? await ask('Cloudinary API secret (typing is hidden): ', true) : '';

save('FIREBASE_SERVICE_ACCOUNT', JSON.stringify(account));
save('CRON_SECRET', randomBytes(32).toString('hex'));
if (cloud && apiKey && apiSecret) {
  save('CLOUDINARY_CLOUD_NAME', cloud);
  save('CLOUDINARY_API_KEY', apiKey);
  save('CLOUDINARY_API_SECRET', apiSecret);
}

if ((await ask('\nDelete the downloaded key file now? (y/n): ')).toLowerCase() === 'y') {
  rmSync(keyFile);
  console.log('Key file deleted.');
}
rl.close();
console.log('\nRedeploying...');
console.log(vercel('deploy --prod --yes') ? '\nDone.' : '\nDeploy failed. The variables are saved; run: vercel deploy --prod');
