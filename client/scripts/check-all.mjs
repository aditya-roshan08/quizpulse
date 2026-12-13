// check-all.mjs - Runs all check scripts sequentially
// Usage: npm run check:all

import { spawn } from 'child_process';
import { fileURLToPath } from 'url';
import { dirname, join } from 'path';
import { API_BASE, CREDENTIALS, apiFetch } from './config.mjs';

const __filename = fileURLToPath(import.meta.url);
const __dirname = dirname(__filename);

const scripts = [
  { name: 'check:auth', file: 'check-auth-ui.mjs' },
  { name: 'check:rules', file: 'check-exam-rules.mjs' },
  { name: 'check:autosubmit:api', file: 'check-auto-submit-api.mjs' },
  { name: 'check:autosubmit:browser', file: 'check-auto-submit-browser.mjs' },
  { name: 'check:leaveui', file: 'check-leave-ui.mjs' },
  { name: 'check:idleui', file: 'check-idle-ui.mjs' },
  { name: 'check:admin', file: 'check-admin-layout.mjs' },
  { name: 'check:leaderboard', file: 'check-leaderboard.mjs' },
  { name: 'check:result', file: 'check-result-layout.mjs' }
];

// Run a single script with proper child process handling
// Uses 'close' event, stdio: 'inherit', no shell, and await agent.close()
async function runScript(script) {
  const startTime = Date.now();
  return new Promise((resolve) => {
    console.log(`\n${'='.repeat(60)}`);
    console.log(`  Running ${script.name} (${script.file})`);
    console.log(`${'='.repeat(60)}\n`);

    // Spawn without shell, inherit stdio, track exit via 'close' event
    const child = spawn('node', [script.file], {
      cwd: __dirname,
      stdio: 'inherit',
      shell: false,
      windowsHide: true
    });

    child.on('close', (code) => {
      const durationSec = ((Date.now() - startTime) / 1000).toFixed(1);
      // code can be null (signal) or negative (crash)
      const exitCode = code ?? -1;
      const passed = exitCode === 0;
      resolve({ name: script.name, file: script.file, passed, code: exitCode, durationSec });
    });

    child.on('error', (err) => {
      const durationSec = ((Date.now() - startTime) / 1000).toFixed(1);
      console.error(`  Child process error: ${err.message}`);
      resolve({ name: script.name, file: script.file, passed: false, code: -1, durationSec });
    });
  });
}

// Pause between scripts to let handles settle
async function pause(ms) {
  return new Promise(r => setTimeout(r, ms));
}

async function verifyNoLeftoverCheckTests(adminToken) {
  console.log('\n=== FINAL VERIFICATION: No leftover ZZ-CHECK- tests ===\n');

  try {
    // Get all tests using fresh agent via apiFetch
    const res = await apiFetch(adminToken, 'GET', '/tests');

    if (res.status !== 200) {
      console.log('  Could not fetch tests for verification');
      return false;
    }

    const tests = res.data.tests || [];

    // Check for ZZ-CHECK- tests
    const checkTests = tests.filter(t => t.title.startsWith('ZZ-CHECK-'));

    if (checkTests.length > 0) {
      console.log(`  ❌ FOUND ${checkTests.length} leftover ZZ-CHECK- test(s):`);
      for (const test of checkTests) {
        console.log(`    - ${test.title} (id: ${test.test_id})`);
      }
      return false;
    } else {
      console.log('  ✅ No leftover ZZ-CHECK- tests found');
      return true;
    }
  } catch (err) {
    console.log('  Error during verification:', err.message);
    return false;
  }
}

async function main() {
  console.log('╔══════════════════════════════════════════════════════════════╗');
  console.log('║                    FULL TEST SUITE RUNNER                    ║');
  console.log('╚══════════════════════════════════════════════════════════════╝');

  const results = [];

  for (let i = 0; i < scripts.length; i++) {
    const script = scripts[i];
    const result = await runScript(script);
    results.push(result);

    // Pause between scripts (except after last) to let handles settle
    if (i < scripts.length - 1) {
      await pause(500);
    }
  }

  // Final cleanup verification
  console.log('\n' + '='.repeat(60));
  console.log('  Running final cleanup verification');
  console.log('='.repeat(60));

  const adminRes = await apiFetch(null, 'POST', '/auth/login', {
    email: CREDENTIALS.admin.email,
    password: CREDENTIALS.admin.password
  }, {}); // No auth header for login

  let cleanupPassed = false;
  if (adminRes.status === 200 && adminRes.data.token) {
    cleanupPassed = await verifyNoLeftoverCheckTests(adminRes.data.token);
  } else {
    console.log('  Could not login as admin for cleanup verification');
  }

  // Print summary table
  console.log('\n\n');
  console.log('╔══════════════════════════════════════════════════════════════╗');
  console.log('║                         SUMMARY                              ║');
  console.log('╚══════════════════════════════════════════════════════════════╝\n');

  // Table header
  const colScript = 'Script';
  const colStatus = 'Status';
  const colTime = 'Time (s)';
  const colCode = 'Exit Code';
  console.log(`  ${colScript.padEnd(28)} ${colStatus.padEnd(10)} ${colTime.padEnd(10)} ${colCode}`);
  console.log(`  ${'-'.repeat(28)} ${'-'.repeat(10)} ${'-'.repeat(10)} ${'-'.repeat(10)}`);

  let allPassed = true;
  for (const result of results) {
    const status = result.passed ? 'PASS' : 'FAIL';
    const statusStr = result.passed ? '✅ PASS' : '❌ FAIL';
    // Show exit code (negative = crash)
    const codeStr = result.code < 0 ? `CRASH (${result.code})` : String(result.code);
    console.log(`  ${result.name.padEnd(28)} ${statusStr.padEnd(10)} ${result.durationSec.padStart(10)} ${codeStr.padStart(10)}`);
    if (!result.passed) allPassed = false;
  }

  // Cleanup verification row
  const cleanupStatus = cleanupPassed ? 'PASS' : 'FAIL';
  const cleanupStatusStr = cleanupPassed ? '✅ PASS' : '❌ FAIL';
  console.log(`  ${'cleanup:no-leftover-zzcheck'.padEnd(28)} ${cleanupStatusStr.padEnd(10)} ${'N/A'.padStart(10)} ${'N/A'.padStart(10)}`);
  if (!cleanupPassed) allPassed = false;

  console.log('\n' + '='.repeat(60));
  if (allPassed) {
    console.log('🎉 ALL CHECKS PASSED!');
    process.exitCode = 0;
  } else {
    console.log('❌ SOME CHECKS FAILED');
    process.exitCode = 1;
  }
}

main().catch(err => {
  console.error('Fatal error:', err);
  process.exitCode = 1;
});