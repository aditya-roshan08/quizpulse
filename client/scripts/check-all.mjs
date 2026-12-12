// check-all.mjs - Runs all check scripts sequentially
// Usage: npm run check:all

import { spawn } from 'child_process';
import { fileURLToPath } from 'url';
import { dirname, join } from 'path';

const __filename = fileURLToPath(import.meta.url);
const __dirname = dirname(__filename);

const scripts = [
  { name: 'check:auth', file: 'check-auth-ui.mjs' },
  { name: 'check:rules', file: 'check-exam-rules.mjs' },
  { name: 'check:autosubmit:api', file: 'check-auto-submit-api.mjs' },
  { name: 'check:autosubmit:browser', file: 'check-auto-submit-browser.mjs' },
  { name: 'check:leaveui', file: 'check-leave-ui.mjs' },
  { name: 'check:admin', file: 'check-admin-layout.mjs' },
  { name: 'check:leaderboard', file: 'check-leaderboard.mjs' },
  { name: 'check:result', file: 'check-result-layout.mjs' }
];

async function runScript(script) {
  return new Promise((resolve) => {
    console.log(`\n{'='.repeat(60)}`);
    console.log(`  Running ${script.name} (${script.file})`);
    console.log(`{'='.repeat(60)}\n`);

    const child = spawn('node', [script.file], {
      cwd: __dirname,
      stdio: 'inherit',
      shell: true
    });

    child.on('close', (code) => {
      resolve({ name: script.name, file: script.file, passed: code === 0, code });
    });
  });
}

async function main() {
  console.log('╔══════════════════════════════════════════════════════════════╗');
  console.log('║                    FULL TEST SUITE RUNNER                    ║');
  console.log('╚══════════════════════════════════════════════════════════════╝');

  const results = [];

  for (const script of scripts) {
    const result = await runScript(script);
    results.push(result);
  }

  console.log('\n\n');
  console.log('╔══════════════════════════════════════════════════════════════╗');
  console.log('║                         SUMMARY                              ║');
  console.log('╚══════════════════════════════════════════════════════════════╝\n');

  let allPassed = true;
  for (const result of results) {
    const status = result.passed ? '✅ PASS' : '❌ FAIL';
    console.log(`  ${status}  ${result.name} (${result.file})`);
    if (!result.passed) allPassed = false;
  }

  console.log('\n' + '='.repeat(60));
  if (allPassed) {
    console.log('🎉 ALL CHECKS PASSED!');
    process.exit(0);
  } else {
    console.log('❌ SOME CHECKS FAILED');
    process.exit(1);
  }
}

main().catch(err => {
  console.error('Fatal error:', err);
  process.exit(1);
});