// Auto-Submit Browser Regression Check
// Run with: npm run check:autosubmit:browser
// Tests: Fresh attempt - click option, verify "Saved" appears and no "Time has expired"

import { chromium } from '@playwright/test';
import { execSync } from 'child_process';
import {
  API_BASE,
  FRONTEND_BASE,
  CREDENTIALS,
  checkReachability,
  loginAndGetToken,
  setAuthInBrowser,
  waitForPageLoad,
  takeScreenshot
} from './config.mjs';

async function apiRequest(token, method, url, data = null, extraHeaders = {}) {
  const options = {
    method,
    headers: {
      'Content-Type': 'application/json',
      'Authorization': `Bearer ${token}`,
      ...extraHeaders
    }
  };
  if (data) options.body = JSON.stringify(data);
  const response = await fetch(`${API_BASE}${url}`, options);
  const json = await response.json();
  return { status: response.status, data: json };
}

// apiRequest with Connection: close and retry logic for cleanup operations
async function apiRequestWithRetry(token, method, url, data = null, retries = 3, delayMs = 1000) {
  for (let attempt = 1; attempt <= retries; attempt++) {
    try {
      const result = await apiRequest(token, method, url, data, { 'Connection': 'close' });
      return result;
    } catch (err) {
      if (attempt === retries) throw err;
      console.log(`  Attempt ${attempt} failed, retrying in ${delayMs}ms... (${err.message})`);
      await new Promise(r => setTimeout(r, delayMs));
    }
  }
}

// Generate unique test title with ZZ-CHECK- prefix and timestamp
function makeCheckTitle(base) {
  return `ZZ-CHECK-${base}-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
}

// Delete all leftover ZZ-CHECK- tests at script start
async function cleanupLeftoverCheckTests(adminToken) {
  console.log('\n=== CLEANUP: Removing leftover ZZ-CHECK- tests ===\n');
  const res = await apiRequestWithRetry(adminToken, 'GET', '/tests');
  if (res.status !== 200) {
    console.log('  Could not fetch tests for cleanup');
    return 0;
  }
  const tests = res.data.tests || [];
  const checkTests = tests.filter(t => t.title.startsWith('ZZ-CHECK-'));
  let removed = 0;
  for (const test of checkTests) {
    const delRes = await apiRequestWithRetry(adminToken, 'DELETE', `/tests/${test.test_id}`);
    if (delRes.status === 200 || delRes.status === 204) {
      removed++;
      console.log(`  Deleted: ${test.title}`);
    } else {
      console.log(`  Failed to delete: ${test.title} (status: ${delRes.status})`);
    }
  }
  console.log(`  Removed ${removed} leftover test(s)`);
  return removed;
}

async function runBrowserRegressionCheck(studentToken, adminToken) {
  console.log('\n=== Browser Regression: Fresh attempt - click option, verify "Saved" ===\n');
  let passed = 0;
  let total = 0;

  const check = async (name, fn) => {
    total++;
    try {
      const result = await fn();
      if (result) {
        console.log('✓', name);
        passed++;
      } else {
        console.log('✗', name);
      }
    } catch (err) {
      console.log('✗', name, '-', err.message);
    }
  };

  // Create a test with questions (leave_limit: 0, no idle timeout, 10 min duration)
  const createRes = await apiRequest(adminToken, 'POST', '/tests', {
    title: makeCheckTitle('BrowserRegression'),
    subject: 'Test',
    duration_min: 10,
    leave_limit: 0,
    idle_timeout_seconds: 0
  });

  if (createRes.status !== 201 || !createRes.data.test) {
    console.log('✗ Failed to create test');
    return false;
  }
  const testId = createRes.data.test.test_id;

  // Add a question
  const qRes = await apiRequest(adminToken, 'POST', `/tests/${testId}/questions`, {
    question_text: 'Test question for browser check',
    opt_a: 'Option A',
    opt_b: 'Option B',
    opt_c: 'Option C',
    opt_d: 'Option D',
    correct_option: 'A',
    marks: 1
  });

  if (qRes.status !== 201) {
    console.log('✗ Failed to add question');
    await apiRequest(adminToken, 'DELETE', `/tests/${testId}`);
    return false;
  }

  const questionId = qRes.data.question.q_id;
  console.log(`  Created test ${testId} with question ${questionId}`);

  const browser = await chromium.launch({ headless: true });
  const page = await browser.newPage();
  await setAuthInBrowser(page, studentToken, 'student');

  try {
    // Step 1: Open instructions page
    console.log('  Opening instructions page...');
    await page.goto(`${FRONTEND_BASE}/tests/${testId}/instructions`);
    await waitForPageLoad(page, '.instructions-page');

    // Step 2: Tick the checkbox
    console.log('  Ticking checkbox...');
    const checkbox = page.locator('input[type="checkbox"]');
    await checkbox.check();
    await page.waitForTimeout(300);

    // Step 3: Click Begin Test
    console.log('  Clicking Begin Test...');
    const beginBtn = page.locator('button:has-text("Begin Test")');
    await beginBtn.click();

    // Step 4: Wait for test page to load
    console.log('  Waiting for test page...');
    await page.waitForURL(/\/test\/\d+/, { timeout: 15000 });
    await waitForPageLoad(page, '.test-page');

    // Step 5: Wait for question to load and click an option
    console.log('  Clicking an option...');
    // Options are buttons with class 'option-card' - click the first one (Option A)
    const optionButton = page.locator('.option-card').first();
    await optionButton.waitFor({ state: 'visible', timeout: 10000 });
    await optionButton.click();

    // Step 6: Wait for "Saved" toast/notification to appear
    console.log('  Waiting for "Saved" confirmation...');
    const savedToast = page.locator('text=Saved').first();
    const savedVisible = await savedToast.waitFor({ state: 'visible', timeout: 5000 }).then(() => true).catch(() => false);

    await check('"Saved" toast appears after clicking option', async () => savedVisible);

    // Step 7: Verify no "Time has expired" text appears
    console.log('  Verifying no "Time has expired" text...');
    const timeExpiredText = page.locator('text="Time has expired"');
    const timeExpiredVisible = await timeExpiredText.isVisible({ timeout: 2000 }).catch(() => false);

    await check('No "Time has expired" text appears', async () => !timeExpiredVisible);

    // Step 8: Verify timer shows ~600 seconds (9:50-10:00)
    console.log('  Checking timer...');
    const timerElement = page.locator('.timer, [class*="timer"]').first();
    let timerText = '';
    try {
      timerText = await timerElement.textContent({ timeout: 3000 }) || '';
    } catch (e) {
      // Timer might be in a different element
      timerText = await page.textContent('body').then(t => t || '');
    }

    // Check if timer shows around 9:50 or 10:00 (590-600 seconds)
    const timerShowsRemaining = timerText.includes('9:5') || timerText.includes('10:0') || timerText.includes('590') || timerText.includes('600');

    await check('Timer shows ~600 seconds remaining', async () => timerShowsRemaining);

    await takeScreenshot(page, 'browser-regression-fresh-attempt.png');

  } catch (err) {
    console.log('  Error during browser test:', err.message);
    await takeScreenshot(page, 'browser-regression-error.png');
  } finally {
    await browser.close();
  }

  // Cleanup
  await apiRequest(adminToken, 'DELETE', `/tests/${testId}`);

  return passed === total;
}

async function main() {
  console.log('=====================================');
  console.log('  Auto-Submit Browser Regression Check');
  console.log('=====================================');

  await checkReachability();

  const studentToken = await loginAndGetToken(CREDENTIALS.student.email, CREDENTIALS.student.password);
  const adminToken = await loginAndGetToken(CREDENTIALS.admin.email, CREDENTIALS.admin.password);

  // Cleanup leftover ZZ-CHECK- tests from previous crashed runs
  await cleanupLeftoverCheckTests(adminToken);

  const passed = await runBrowserRegressionCheck(studentToken, adminToken);

  // Final cleanup
  console.log('\n=== FINAL CLEANUP ===');
  await cleanupLeftoverCheckTests(adminToken);

  console.log('\n=====================================');
  console.log('  RESULT');
  console.log('=====================================');
  if (passed) {
    console.log('✅ Browser regression check passed!');
    process.exit(0);
  } else {
    console.log('❌ Browser regression check failed');
    process.exit(1);
  }
}

main().catch(err => {
  console.error('Fatal error:', err);
  process.exit(1);
});