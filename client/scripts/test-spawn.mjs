import { spawnSync } from 'child_process';
import { join, dirname } from 'path';
import { fileURLToPath } from 'url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = dirname(__filename);
const migrationScript = join(__dirname, '..', '..', 'server', 'scripts', 'migrate-exam-rules.js');
console.log('Script path:', migrationScript);
console.log('CWD:', join(__dirname, '..', '..', 'server'));

const result = spawnSync('node', [migrationScript], {
  cwd: join(__dirname, '..', '..', 'server'),
  encoding: 'utf8',
  stdio: 'pipe',
  shell: false
});

console.log('Status:', result.status);
console.log('Stdout:', result.stdout?.toString() || 'EMPTY');
console.log('Stderr:', result.stderr?.toString() || 'EMPTY');