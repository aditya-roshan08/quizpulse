// check-all.mjs - Runs all check scripts sequentially
// Usage: npm run check:all

import { spawn } from 'child_process';
import { fileURLToPath } from 'url';
import { dirname, join } from 'path';
import { API_BASE } from './config.mjs';
// Use native fetch (Node.js 18+)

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

async function verifyNoLeftoverCheckTests(adminToken) {
  console.log('\n=== FINAL VERIFICATION: No leftover ZZ-CHECK- tests ===\n');

  try {
    // Get all tests
    const res = await fetch(`${API_BASE}/tests`, {
      headers: {
        'Content-Type': 'application/json',
        'Authorization': `Bearer ${adminToken}`
      }
    });

    if (!res.ok) {
      console.log('  Could not fetch tests for verification');
      return false;
    }

    const data = await res.json();
    const tests = data.tests || [];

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

  for (const script of scripts) {
    const result = await runScript(script);
    results.push(result);
  }

  // Final cleanup verification
  console.log('\n' + '='.repeat(60));
  console.log('  Running final cleanup verification');
  console.log('='.repeat(60));

  // Need admin token for verification
  const { CREDENTIALS } = await import('./config.mjs');
  const adminRes = await fetch(`${API_BASE}/auth/login`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      email: CREDENTIALS.admin.email,
      password: CREDENTIALS.admin.password
    })
  });

  let cleanupPassed = false;
  if (adminRes.ok) {
    const adminData = await adminRes.json();
    if (adminData.token) {
      cleanupPassed = await verifyNoLeftoverCheckTests(adminData.token);
    }
  } else {
    console.log('  Could not login as admin for cleanup verification');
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

  // Add cleanup verification to summary
  const cleanupStatus = cleanupPassed ? '✅ PASS' : '❌ FAIL';
  console.log(`  ${cleanupStatus}  cleanup:no-leftover-zzcheck (verification)`);
  if (!cleanupPassed) allPassed = false;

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