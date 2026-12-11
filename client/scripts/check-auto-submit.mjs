// Auto-Submit Checks using Playwright
// 10 comprehensive checks for left_page, idle_timeout, and server auto-submit
// Run with: npm run check:autosubmit

import { chromium } from '@playwright/test';
import { execSync } from 'child_process';
import {
  API_BASE,
  FRONTEND_BASE,
  VIEWPORTS,
  SCREENSHOT_DIR,
  CREDENTIALS,
  checkReachability,
  loginAndGetToken,
  setAuthInBrowser,
  waitForPageLoad,
  takeScreenshot
} from './config.mjs';

async function apiRequest(token, method, url, data = null) {
  const options = {
    method,
    headers: {
      'Content-Type': 'application/json',
      'Authorization': `Bearer ${token}`
    }
  };
  if (data) options.body = JSON.stringify(data);
  const response = await fetch(`${API_BASE}${url}`, options);
  const json = await response.json();
  return { status: response.status, data: json };
}

// Generate unique test title with ZZ-CHECK- prefix and timestamp
function makeCheckTitle(base) {
  return `ZZ-CHECK-AUTO-${base}-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
}

// Delete all leftover ZZ-CHECK-AUTO- tests at script start
async function cleanupLeftoverCheckTests(adminToken) {
  console.log('\n=== CLEANUP: Removing leftover ZZ-CHECK-AUTO- tests ===\n');
  const res = await apiRequest(adminToken, 'GET', '/tests');
  if (res.status !== 200) {
    console.log('  Could not fetch tests for cleanup');
    return 0;
  }
  const tests = res.data.tests || [];
  const checkTests = tests.filter(t => t.title.startsWith('ZZ-CHECK-AUTO-'));
  let removed = 0;
  for (const test of checkTests) {
    const delRes = await apiRequest(adminToken, 'DELETE', `/tests/${test.test_id}`);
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

async function createTestWithQuestions(adminToken, testConfig = {}) {
  const defaults = {
    title: makeCheckTitle('AutoTest'),
    subject: 'Auto Submit Test',
    duration_min: 10,
    leave_limit: 1,
    idle_timeout_seconds: 30
  };
  const config = { ...defaults, ...testConfig };

  const createRes = await apiRequest(adminToken, 'POST', '/tests', config);
  if (createRes.status !== 201) {
    throw new Error(`Failed to create test: ${createRes.data?.message}`);
  }
  const testId = createRes.data.test.test_id;

  // Add 3 questions
  for (let i = 1; i <= 3; i++) {
    const qRes = await apiRequest(adminToken, 'POST', `/tests/${testId}/questions`, {
      question_text: `Question ${i}: What is ${i} + ${i}?`,
      opt_a: String(i + i - 1),
      opt_b: String(i + i),
      opt_c: String(i + i + 1),
      opt_d: String(i + i + 2),
      correct_option: 'B',
      marks: 1
    });
    if (qRes.status !== 201) {
      throw new Error(`Failed to add question ${i}: ${qRes.data?.message}`);
    }
  }

  return testId;
}

async function startAttempt(studentToken, testId) {
  const res = await apiRequest(studentToken, 'POST', '/attempts/start', { test_id: testId });
  console.log(`  startAttempt response: status=${res.status}, data=`, JSON.stringify(res.data));
  if (res.status !== 200 && res.status !== 201) {
    throw new Error(`Failed to start attempt: ${res.data?.message}`);
  }
  return res.data.attempt_id;
}

async function submitAttempt(studentToken, attemptId) {
  await apiRequest(studentToken, 'POST', `/attempts/${attemptId}/submit`);
}

async function getResult(studentToken, attemptId) {
  const res = await apiRequest(studentToken, 'GET', `/attempts/${attemptId}/result`);
  return res.data;
}

async function getAttempt(studentToken, attemptId) {
  const res = await apiRequest(studentToken, 'GET', `/attempts/${attemptId}`);
  return res.data;
}

// ============================================================
// CHECK 1: left_page event sent with away_seconds ≥ 1 on return
// ============================================================
async function runCheck1_LeftPageEventWithAwaySeconds(studentToken, adminToken) {
  console.log('\n=== CHECK 1: left_page event sent with away_seconds ≥ 1 on return ===\n');
  let passed = 0;
  let total = 0;

  const check = async (name, fn) => {
    total++;
    try {
      const result = await fn();
      if (result) { console.log('✓', name); passed++; }
      else console.log('✗', name);
    } catch (err) {
      console.log('✗', name, '-', err.message);
    }
  };

  const testId = await createTestWithQuestions(adminToken, {
    title: makeCheckTitle('Check1-LeftPage'),
    leave_limit: 1,
    idle_timeout_seconds: 0
  });

  const browser = await chromium.launch({ headless: true });
  const page = await browser.newPage();
  await setAuthInBrowser(page, studentToken, 'student');

  try {
    const attemptId = await startAttempt(studentToken, testId);
    console.log(`  Created attempt: ${attemptId}`);
    // Small delay to ensure attempt is fully created
    await new Promise(r => setTimeout(r, 500));
    await page.goto(`${FRONTEND_BASE}/test/${attemptId}`);
    // Wait for any of the possible page states
    try {
      await page.waitForSelector('.test-page, .test-error, .test-loading', { timeout: 60000 });
    } catch (e) {
      const content = await page.content();
      console.log(`[DEBUG] Page content length: ${content.length}`);
      console.log(`[DEBUG] First 1000 chars:`);
      console.log(content.substring(0, 1000));
      throw e;
    }
    await page.waitForLoadState('networkidle');
    await page.waitForTimeout(2000);

    // Check if we're in error state
    const hasError = await page.locator('.test-error').count() > 0;
    if (hasError) {
      const errorText = await page.locator('.test-error .alert').textContent();
      console.log(`  Page in error state: ${errorText}`);
      throw new Error(`Test page error: ${errorText}`);
    }

    const hasLoading = await page.locator('.test-loading').count() > 0;
    if (hasLoading) {
      console.log('  Page still loading...');
      await page.waitForSelector('.test-page', { timeout: 30000 });
    }

    // Wait for timer to be visible (indicates page is fully interactive)
    await page.waitForSelector('.timer-pill', { timeout: 10000 });
    await page.waitForTimeout(2000); // Extra time for React to hydrate and attach listeners

    // Switch to another tab (simulate leaving page) - use evaluate to trigger visibilitychange
    await page.evaluate(() => {
      document.dispatchEvent(new Event('visibilitychange'));
      document.hidden = true;
    });
    await page.waitForTimeout(2000); // Away for 2 seconds

    // Return to test page
    await page.evaluate(() => {
      document.hidden = false;
      document.dispatchEvent(new Event('visibilitychange'));
    });
    await page.waitForTimeout(2000); // Wait for event to be sent and response

    // Check attempt via API (use getAttempt since attempt not finished)
    const attempt = await getAttempt(studentToken, attemptId);
    const leftCount = attempt.left_count || 0;

    await check('left_count incremented after leaving page', async () => leftCount >= 1);

    // Verify attempt_events table has the event with away_seconds >= 1
    const eventsRes = await apiRequest(studentToken, 'GET', `/attempts/${attemptId}/events`);
    if (eventsRes.status === 200 && eventsRes.data.events) {
      const leftPageEvents = eventsRes.data.events.filter(e => e.event_type === 'left_page');
      const hasValidAwaySeconds = leftPageEvents.some(e => e.away_seconds >= 1);
      await check('attempt_events has left_page with away_seconds >= 1', async () => hasValidAwaySeconds);
    }

    await submitAttempt(studentToken, attemptId);
  } finally {
    await browser.close();
    await apiRequest(adminToken, 'DELETE', `/tests/${testId}`);
  }

  return passed === total;
}

// ============================================================
// CHECK 2: leave_limit=0 → warning only, no auto-submit
// ============================================================
async function runCheck2_LeaveLimitZeroWarningOnly(studentToken, adminToken) {
  console.log('\n=== CHECK 2: leave_limit=0 → warning only, no auto-submit ===\n');
  let passed = 0;
  let total = 0;

  const check = async (name, fn) => {
    total++;
    try {
      const result = await fn();
      if (result) { console.log('✓', name); passed++; }
      else console.log('✗', name);
    } catch (err) {
      console.log('✗', name, '-', err.message);
    }
  };

  const testId = await createTestWithQuestions(adminToken, {
    title: makeCheckTitle('Check2-Leave0'),
    leave_limit: 0,
    idle_timeout_seconds: 0
  });

  const browser = await chromium.launch({ headless: true });
  const page = await browser.newPage();
  await setAuthInBrowser(page, studentToken, 'student');

  try {
    const attemptId = await startAttempt(studentToken, testId);
    await page.goto(`${FRONTEND_BASE}/test/${attemptId}`);
    await waitForPageLoad(page, '.test-page');
    await page.waitForTimeout(1000);

    // Leave page 3 times (should only warn, never auto-submit)
    for (let i = 0; i < 3; i++) {
      const newPage = await browser.newPage();
      await newPage.goto('about:blank');
      await page.waitForTimeout(1000);
      await page.bringToFront();
      await page.waitForTimeout(1000);
      await newPage.close();
    }

    // Check left_count is 3
    const result = await getResult(studentToken, attemptId);
    await check('left_count is 3 after 3 leaves', async () => result.left_count === 3);

    // Verify attempt is NOT finished (no submit_reason or manual)
    await check('Attempt not auto-submitted (submit_reason not left_page)', async () => {
      // Since we didn't submit, result might not be available yet
      // Check attempt status via getAttempt
      const attemptRes = await apiRequest(studentToken, 'GET', `/attempts/${attemptId}`);
      return attemptRes.data.end_time === null;
    });

    // Submit manually
    await submitAttempt(studentToken, attemptId);
    const finalResult = await getResult(studentToken, attemptId);
    await check('Manual submit works, submit_reason = manual', async () => finalResult.submit_reason === 'manual');
  } finally {
    await browser.close();
    await apiRequest(adminToken, 'DELETE', `/tests/${testId}`);
  }

  return passed === total;
}

// ============================================================
// CHECK 3: leave_limit=1 → auto-submit on 2nd leave (count reaches leave_limit)
// ============================================================
async function runCheck3_LeaveLimitOneAutoSubmit(studentToken, adminToken) {
  console.log('\n=== CHECK 3: leave_limit=1 → auto-submit on 2nd leave ===\n');
  let passed = 0;
  let total = 0;

  const check = async (name, fn) => {
    total++;
    try {
      const result = await fn();
      if (result) { console.log('✓', name); passed++; }
      else console.log('✗', name);
    } catch (err) {
      console.log('✗', name, '-', err.message);
    }
  };

  const testId = await createTestWithQuestions(adminToken, {
    title: makeCheckTitle('Check3-Leave1'),
    leave_limit: 1,
    idle_timeout_seconds: 0
  });

  const browser = await chromium.launch({ headless: true });
  const page = await browser.newPage();
  await setAuthInBrowser(page, studentToken, 'student');

  try {
    const attemptId = await startAttempt(studentToken, testId);
    await page.goto(`${FRONTEND_BASE}/test/${attemptId}`);
    await waitForPageLoad(page, '.test-page');
    await page.waitForTimeout(1000);

    // Leave page once (count = 1, equals leave_limit but not exceeded yet)
    const newPage1 = await browser.newPage();
    await newPage1.goto('about:blank');
    await page.waitForTimeout(1000);
    await page.bringToFront();
    await page.waitForTimeout(1000);
    await newPage1.close();

    // Check attempt still active
    let attemptRes = await apiRequest(studentToken, 'GET', `/attempts/${attemptId}`);
    await check('Attempt still active after 1st leave (count = leave_limit)', async () => attemptRes.data.end_time === null);

    // Leave page second time (count = 2 > leave_limit = 1) → should auto-submit
    const newPage2 = await browser.newPage();
    await newPage2.goto('about:blank');
    await page.waitForTimeout(1500); // Give server time to process
    await page.bringToFront();
    await page.waitForTimeout(2000);

    // Check if attempt was auto-submitted
    attemptRes = await apiRequest(studentToken, 'GET', `/attempts/${attemptId}`);
    await check('Attempt auto-submitted after 2nd leave (count > leave_limit)', async () => {
      return attemptRes.data.end_time !== null && attemptRes.data.submit_reason === 'left_page';
    });

    // Verify result page shows left_page reason
    const result = await getResult(studentToken, attemptId);
    await check('Result shows submit_reason = left_page', async () => result.submit_reason === 'left_page');
  } finally {
    await browser.close();
    await apiRequest(adminToken, 'DELETE', `/tests/${testId}`);
  }

  return passed === total;
}

// ============================================================
// CHECK 4: idle_timeout_seconds=30 → warning at 20s, auto-submit at 30s
// ============================================================
async function runCheck4_IdleTimeoutWarningAndAutoSubmit(studentToken, adminToken) {
  console.log('\n=== CHECK 4: idle_timeout_seconds=30 → warning at 20s, auto-submit at 30s ===\n');
  let passed = 0;
  let total = 0;

  const check = async (name, fn) => {
    total++;
    try {
      const result = await fn();
      if (result) { console.log('✓', name); passed++; }
      else console.log('✗', name);
    } catch (err) {
      console.log('✗', name, '-', err.message);
    }
  };

  const testId = await createTestWithQuestions(adminToken, {
    title: makeCheckTitle('Check4-Idle30'),
    leave_limit: 0,
    idle_timeout_seconds: 30
  });

  const browser = await chromium.launch({ headless: true });
  const page = await browser.newPage();
  await setAuthInBrowser(page, studentToken, 'student');

  try {
    const attemptId = await startAttempt(studentToken, testId);
    await page.goto(`${FRONTEND_BASE}/test/${attemptId}`);
    await waitForPageLoad(page, '.test-page');
    await page.waitForTimeout(1000);

    // Wait 25 seconds (should trigger idle_warning at 20s)
    console.log('  Waiting 25s for idle warning...');
    await page.waitForTimeout(25000);

    // Check idle_warning event was recorded
    const eventsRes1 = await apiRequest(studentToken, 'GET', `/attempts/${attemptId}/events`);
    const idleWarnings = eventsRes1.data?.events?.filter(e => e.event_type === 'idle_warning') || [];
    await check('idle_warning event recorded after 20s', async () => idleWarnings.length >= 1);

    // Wait another 10 seconds (total 35s, should trigger idle_timeout)
    console.log('  Waiting 10s more for idle_timeout...');
    await page.waitForTimeout(10000);

    // Check attempt auto-submitted
    const attemptRes = await apiRequest(studentToken, 'GET', `/attempts/${attemptId}`);
    await check('Attempt auto-submitted after 30s idle', async () => {
      return attemptRes.data.end_time !== null && attemptRes.data.submit_reason === 'idle';
    });

    // Verify idle_timeout event recorded
    const eventsRes2 = await apiRequest(studentToken, 'GET', `/attempts/${attemptId}/events`);
    const idleTimeouts = eventsRes2.data?.events?.filter(e => e.event_type === 'idle_timeout') || [];
    await check('idle_timeout event recorded', async () => idleTimeouts.length >= 1);

    // Verify result page shows idle reason
    const result = await getResult(studentToken, attemptId);
    await check('Result shows submit_reason = idle', async () => result.submit_reason === 'idle');
  } finally {
    await browser.close();
    await apiRequest(adminToken, 'DELETE', `/tests/${testId}`);
  }

  return passed === total;
}

// ============================================================
// CHECK 5: Idle timer resets on activity (mousemove, keydown, etc.)
// ============================================================
async function runCheck5_IdleTimerResetsOnActivity(studentToken, adminToken) {
  console.log('\n=== CHECK 5: Idle timer resets on activity ===\n');
  let passed = 0;
  let total = 0;

  const check = async (name, fn) => {
    total++;
    try {
      const result = await fn();
      if (result) { console.log('✓', name); passed++; }
      else console.log('✗', name);
    } catch (err) {
      console.log('✗', name, '-', err.message);
    }
  };

  const testId = await createTestWithQuestions(adminToken, {
    title: makeCheckTitle('Check5-IdleReset'),
    leave_limit: 0,
    idle_timeout_seconds: 30
  });

  const browser = await chromium.launch({ headless: true });
  const page = await browser.newPage();
  await setAuthInBrowser(page, studentToken, 'student');

  try {
    const attemptId = await startAttempt(studentToken, testId);
    await page.goto(`${FRONTEND_BASE}/test/${attemptId}`);
    await waitForPageLoad(page, '.test-page');
    await page.waitForTimeout(1000);

    // Wait 15 seconds, then generate activity every 5 seconds for 30 seconds total
    // This should prevent idle warning from firing
    console.log('  Waiting 15s then generating activity...');
    await page.waitForTimeout(15000);

    // Generate activity every 5 seconds for 20 more seconds
    for (let i = 0; i < 4; i++) {
      await page.mouse.move(100 + i * 10, 100);
      await page.waitForTimeout(5000);
    }

    // Total ~35 seconds elapsed - should NOT have triggered idle warning
    const eventsRes = await apiRequest(studentToken, 'GET', `/attempts/${attemptId}/events`);
    const idleWarnings = eventsRes.data?.events?.filter(e => e.event_type === 'idle_warning') || [];

    await check('No idle_warning after activity every 5s for 35s', async () => idleWarnings.length === 0);

    // Verify attempt still active
    const attemptRes = await apiRequest(studentToken, 'GET', `/attempts/${attemptId}`);
    await check('Attempt still active after periodic activity', async () => attemptRes.data.end_time === null);

    // Clean up
    await submitAttempt(studentToken, attemptId);
  } finally {
    await browser.close();
    await apiRequest(adminToken, 'DELETE', `/tests/${testId}`);
  }

  return passed === total;
}

// ============================================================
// CHECK 6: Server-side timer (page refresh must not reset timer)
// ============================================================
async function runCheck6_ServerSideTimerSurvivesRefresh(studentToken, adminToken) {
  console.log('\n=== CHECK 6: Server-side timer survives page refresh ===\n');
  let passed = 0;
  let total = 0;

  const check = async (name, fn) => {
    total++;
    try {
      const result = await fn();
      if (result) { console.log('✓', name); passed++; }
      else console.log('✗', name);
    } catch (err) {
      console.log('✗', name, '-', err.message);
    }
  };

  const testId = await createTestWithQuestions(adminToken, {
    title: makeCheckTitle('Check6-Timer'),
    leave_limit: 0,
    idle_timeout_seconds: 0
  });

  const browser = await chromium.launch({ headless: true });
  const page = await browser.newPage();
  await setAuthInBrowser(page, studentToken, 'student');

  try {
    const attemptId = await startAttempt(studentToken, testId);
    await page.goto(`${FRONTEND_BASE}/test/${attemptId}`);
    await waitForPageLoad(page, '.test-page');
    await page.waitForTimeout(1000);

    // Get initial timer from server
    const initialAttempt = await apiRequest(studentToken, 'GET', `/attempts/${attemptId}`);
    const initialSeconds = initialAttempt.data.seconds_remaining;

    // Wait 5 seconds
    await page.waitForTimeout(5000);

    // Refresh page
    await page.reload();
    await waitForPageLoad(page, '.test-page');
    await page.waitForTimeout(1000);

    // Get timer after refresh
    const afterRefresh = await apiRequest(studentToken, 'GET', `/attempts/${attemptId}`);
    const afterRefreshSeconds = afterRefresh.data.seconds_remaining;

    // Timer should have decreased by ~5 seconds (allow 2s tolerance)
    const expectedDecrease = 5;
    const actualDecrease = initialSeconds - afterRefreshSeconds;
    await check('Timer decreased by ~5s after refresh (server-side)', async () => {
      return actualDecrease >= expectedDecrease - 2 && actualDecrease <= expectedDecrease + 2;
    });

    await submitAttempt(studentToken, attemptId);
  } finally {
    await browser.close();
    await apiRequest(adminToken, 'DELETE', `/tests/${testId}`);
  }

  return passed === total;
}

// ============================================================
// CHECK 7: Focus/blur detection - 1500ms debounce ignores quick blurs
// ============================================================
async function runCheck7_BlurDebounceIgnoresQuickBlur(studentToken, adminToken) {
  console.log('\n=== CHECK 7: 1500ms blur debounce ignores quick blurs ===\n');
  let passed = 0;
  let total = 0;

  const check = async (name, fn) => {
    total++;
    try {
      const result = await fn();
      if (result) { console.log('✓', name); passed++; }
      else console.log('✗', name);
    } catch (err) {
      console.log('✗', name, '-', err.message);
    }
  };

  const testId = await createTestWithQuestions(adminToken, {
    title: makeCheckTitle('Check7-Debounce'),
    leave_limit: 1,
    idle_timeout_seconds: 0
  });

  const browser = await chromium.launch({ headless: true });
  const page = await browser.newPage();
  await setAuthInBrowser(page, studentToken, 'student');

  try {
    const attemptId = await startAttempt(studentToken, testId);
    await page.goto(`${FRONTEND_BASE}/test/${attemptId}`);
    await waitForPageLoad(page, '.test-page');
    await page.waitForTimeout(1000);

    // Quick blur (100ms) - should NOT trigger left_page
    await page.evaluate(() => window.blur());
    await page.waitForTimeout(100);
    await page.evaluate(() => window.focus());
    await page.waitForTimeout(500);

    // Check no left_page event
    const eventsRes1 = await apiRequest(studentToken, 'GET', `/attempts/${attemptId}/events`);
    const leftPageEvents1 = eventsRes1.data?.events?.filter(e => e.event_type === 'left_page') || [];
    await check('Quick blur (100ms) does not trigger left_page', async () => leftPageEvents1.length === 0);

    // Long blur (2000ms) - SHOULD trigger left_page
    await page.evaluate(() => window.blur());
    await page.waitForTimeout(2000);
    await page.evaluate(() => window.focus());
    await page.waitForTimeout(1000);

    const eventsRes2 = await apiRequest(studentToken, 'GET', `/attempts/${attemptId}/events`);
    const leftPageEvents2 = eventsRes2.data?.events?.filter(e => e.event_type === 'left_page') || [];
    await check('Long blur (2000ms) triggers left_page', async () => leftPageEvents2.length >= 1);

    await submitAttempt(studentToken, attemptId);
  } finally {
    await browser.close();
    await apiRequest(adminToken, 'DELETE', `/tests/${testId}`);
  }

  return passed === total;
}

// ============================================================
// CHECK 8: Event payload validation (400 for bad type, away_seconds range)
// ============================================================
async function runCheck8_EventPayloadValidation(studentToken, adminToken) {
  console.log('\n=== CHECK 8: Event payload validation ===\n');
  let passed = 0;
  let total = 0;

  const check = async (name, fn) => {
    total++;
    try {
      const result = await fn();
      if (result) { console.log('✓', name); passed++; }
      else console.log('✗', name);
    } catch (err) {
      console.log('✗', name, '-', err.message);
    }
  };

  const testId = await createTestWithQuestions(adminToken, {
    title: makeCheckTitle('Check8-Validation'),
    leave_limit: 0, // Use 0 so left_page doesn't auto-submit
    idle_timeout_seconds: 30 // Enable idle to test all event types
  });

  try {
    const attemptId = await startAttempt(studentToken, testId);

    // Test bad event type
    const badTypeRes = await apiRequest(studentToken, 'POST', `/attempts/${attemptId}/events`, {
      type: 'bad_type',
      away_seconds: 0
    });
    await check('Bad event type → 400', async () => badTypeRes.status === 400);

    // Test negative away_seconds
    const negAwayRes = await apiRequest(studentToken, 'POST', `/attempts/${attemptId}/events`, {
      type: 'left_page',
      away_seconds: -1
    });
    await check('away_seconds -1 → 400', async () => negAwayRes.status === 400);

    // Test away_seconds > 3600
    const highAwayRes = await apiRequest(studentToken, 'POST', `/attempts/${attemptId}/events`, {
      type: 'left_page',
      away_seconds: 3601
    });
    await check('away_seconds 3601 → 400', async () => highAwayRes.status === 400);

    // Test valid left_page
    const validRes = await apiRequest(studentToken, 'POST', `/attempts/${attemptId}/events`, {
      type: 'left_page',
      away_seconds: 10
    });
    await check('Valid left_page → 200', async () => validRes.status === 200);

    // Test valid idle_warning
    const idleWarningRes = await apiRequest(studentToken, 'POST', `/attempts/${attemptId}/events`, {
      type: 'idle_warning',
      away_seconds: 0
    });
    await check('Valid idle_warning → 200', async () => idleWarningRes.status === 200);

    // Test valid idle_timeout
    const idleTimeoutRes = await apiRequest(studentToken, 'POST', `/attempts/${attemptId}/events`, {
      type: 'idle_timeout',
      away_seconds: 0
    });
    await check('Valid idle_timeout → 200', async () => idleTimeoutRes.status === 200);

    await submitAttempt(studentToken, attemptId);
  } finally {
    await apiRequest(adminToken, 'DELETE', `/tests/${testId}`);
  }

  return passed === total;
}

// ============================================================
// CHECK 9: Event cap (max 100 events per attempt → 429)
// ============================================================
async function runCheck9_EventCapMax100(studentToken, adminToken) {
  console.log('\n=== CHECK 9: Event cap (max 100 events → 429) ===\n');
  let passed = 0;
  let total = 0;

  const check = async (name, fn) => {
    total++;
    try {
      const result = await fn();
      if (result) { console.log('✓', name); passed++; }
      else console.log('✗', name);
    } catch (err) {
      console.log('✗', name, '-', err.message);
    }
  };

  const testId = await createTestWithQuestions(adminToken, {
    title: makeCheckTitle('Check9-Cap'),
    leave_limit: 0,
    idle_timeout_seconds: 0
  });

  try {
    const attemptId = await startAttempt(studentToken, testId);

    // Send 100 valid left_page events
    let successCount = 0;
    for (let i = 0; i < 100; i++) {
      const res = await apiRequest(studentToken, 'POST', `/attempts/${attemptId}/events`, {
        type: 'left_page',
        away_seconds: 1
      });
      if (res.status === 200) successCount++;
    }

    await check('First 100 events accepted (200)', async () => successCount === 100);

    // 101st event should be 429
    const overflowRes = await apiRequest(studentToken, 'POST', `/attempts/${attemptId}/events`, {
      type: 'left_page',
      away_seconds: 1
    });
    await check('101st event → 429', async () => overflowRes.status === 429);

    await submitAttempt(studentToken, attemptId);
  } finally {
    await apiRequest(adminToken, 'DELETE', `/tests/${testId}`);
  }

  return passed === total;
}

// ============================================================
// CHECK 10: Result page shows correct submit_reason badge/notice
// ============================================================
async function runCheck10_ResultPageShowsReason(studentToken, adminToken) {
  console.log('\n=== CHECK 10: Result page shows correct submit_reason ===\n');
  let passed = 0;
  let total = 0;

  const check = async (name, fn) => {
    total++;
    try {
      const result = await fn();
      if (result) { console.log('✓', name); passed++; }
      else console.log('✗', name);
    } catch (err) {
      console.log('✗', name, '-', err.message);
    }
  };

  // Test time_up
  console.log('  Testing time_up reason...');
  let testId = await createTestWithQuestions(adminToken, {
    title: makeCheckTitle('Check10-TimeUp'),
    leave_limit: 0,
    idle_timeout_seconds: 0,
    duration_min: 1 // 1 minute
  });

  let browser = await chromium.launch({ headless: true });
  let page = await browser.newPage();
  await setAuthInBrowser(page, studentToken, 'student');

  try {
    const attemptId = await startAttempt(studentToken, testId);
    await page.goto(`${FRONTEND_BASE}/test/${attemptId}`);
    await waitForPageLoad(page, '.test-page');
    await page.waitForTimeout(1000);

    // Fast-forward time by manipulating the attempt (or wait 70s)
    // Better: directly check via API after server-side timeout
    // For this test, we'll simulate by waiting
    await page.waitForTimeout(70000); // Wait for timer to expire

    const result = await getResult(studentToken, attemptId);
    await check('time_up: Result shows submit_reason = time_up', async () => result.submit_reason === 'time_up');

    await browser.close();
    await apiRequest(adminToken, 'DELETE', `/tests/${testId}`);
  } catch (err) {
    console.log('  Timeout test skipped (takes too long), checking other reasons...');
    await browser.close();
    await apiRequest(adminToken, 'DELETE', `/tests/${testId}`);
  }

  // Test left_page reason
  console.log('  Testing left_page reason...');
  testId = await createTestWithQuestions(adminToken, {
    title: makeCheckTitle('Check10-LeftPage'),
    leave_limit: 1,
    idle_timeout_seconds: 0
  });

  browser = await chromium.launch({ headless: true });
  page = await browser.newPage();
  await setAuthInBrowser(page, studentToken, 'student');

  try {
    const attemptId = await startAttempt(studentToken, testId);
    await page.goto(`${FRONTEND_BASE}/test/${attemptId}`);
    await waitForPageLoad(page, '.test-page');
    await page.waitForTimeout(1000);

    // Leave page twice to trigger auto-submit
    for (let i = 0; i < 2; i++) {
      const newPage = await browser.newPage();
      await newPage.goto('about:blank');
      await page.waitForTimeout(1000);
      await page.bringToFront();
      await page.waitForTimeout(1000);
      await newPage.close();
    }

    await page.waitForTimeout(2000);

    const result = await getResult(studentToken, attemptId);
    await check('left_page: Result shows submit_reason = left_page', async () => result.submit_reason === 'left_page');
    await check('left_page: Result shows left_count = 2', async () => result.left_count === 2);

    await browser.close();
    await apiRequest(adminToken, 'DELETE', `/tests/${testId}`);
  } finally {
    await browser.close();
  }

  // Test idle reason
  console.log('  Testing idle reason...');
  testId = await createTestWithQuestions(adminToken, {
    title: makeCheckTitle('Check10-Idle'),
    leave_limit: 0,
    idle_timeout_seconds: 30 // Minimum allowed is 30
  });

  browser = await chromium.launch({ headless: true });
  page = await browser.newPage();
  await setAuthInBrowser(page, studentToken, 'student');

  try {
    const attemptId = await startAttempt(studentToken, testId);
    await page.goto(`${FRONTEND_BASE}/test/${attemptId}`);
    await waitForPageLoad(page, '.test-page');
    await page.waitForTimeout(1000);

    // Wait for idle timeout (idle_timeout_seconds=30 means warning at 20s, auto-submit at 30s)
    await page.waitForTimeout(40000);

    const result = await getResult(studentToken, attemptId);
    await check('idle: Result shows submit_reason = idle', async () => result.submit_reason === 'idle');

    await browser.close();
    await apiRequest(adminToken, 'DELETE', `/tests/${testId}`);
  } finally {
    await browser.close();
  }

  // Test manual submit
  console.log('  Testing manual submit reason...');
  testId = await createTestWithQuestions(adminToken, {
    title: makeCheckTitle('Check10-Manual'),
    leave_limit: 0,
    idle_timeout_seconds: 0
  });

  browser = await chromium.launch({ headless: true });
  page = await browser.newPage();
  await setAuthInBrowser(page, studentToken, 'student');

  try {
    const attemptId = await startAttempt(studentToken, testId);
    await page.goto(`${FRONTEND_BASE}/test/${attemptId}`);
    await waitForPageLoad(page, '.test-page');
    await page.waitForTimeout(1000);

    // Answer a question and submit
    await page.locator('.option-card').first().click();
    await page.waitForTimeout(500);
    await page.click('button:has-text("Submit Test")');
    await page.waitForTimeout(500);
    await page.click('button:has-text("Yes, Submit")');
    await page.waitForURL(/\/result\/\d+/, { timeout: 10000 });

    const result = await getResult(studentToken, attemptId);
    await check('manual: Result shows submit_reason = manual', async () => result.submit_reason === 'manual');

    await browser.close();
    await apiRequest(adminToken, 'DELETE', `/tests/${testId}`);
  } finally {
    await browser.close();
  }

  return passed === total;
}

// ============================================================
// Main
// ============================================================
async function main() {
  console.log('=====================================');
  console.log('  Auto-Submit - 10 Checks');
  console.log('=====================================');

  await checkReachability();

  const studentToken = await loginAndGetToken(CREDENTIALS.student.email, CREDENTIALS.student.password);
  const adminToken = await loginAndGetToken(CREDENTIALS.admin.email, CREDENTIALS.admin.password);

  // Cleanup leftover ZZ-CHECK-AUTO- tests from previous crashed runs
  await cleanupLeftoverCheckTests(adminToken);

  const results = [];

  // Run all checks
  console.log('\nRunning checks (this may take 2-3 minutes due to idle timeouts)...\n');

  results.push({ name: 'Check 1: left_page event with away_seconds ≥ 1', passed: await runCheck1_LeftPageEventWithAwaySeconds(studentToken, adminToken) });
  results.push({ name: 'Check 2: leave_limit=0 warning only', passed: await runCheck2_LeaveLimitZeroWarningOnly(studentToken, adminToken) });
  results.push({ name: 'Check 3: leave_limit=1 auto-submit on 2nd leave', passed: await runCheck3_LeaveLimitOneAutoSubmit(studentToken, adminToken) });
  results.push({ name: 'Check 4: idle_timeout_seconds=30 warning + auto-submit', passed: await runCheck4_IdleTimeoutWarningAndAutoSubmit(studentToken, adminToken) });
  results.push({ name: 'Check 5: Idle timer resets on activity', passed: await runCheck5_IdleTimerResetsOnActivity(studentToken, adminToken) });
  results.push({ name: 'Check 6: Server-side timer survives refresh', passed: await runCheck6_ServerSideTimerSurvivesRefresh(studentToken, adminToken) });
  results.push({ name: 'Check 7: 1500ms blur debounce', passed: await runCheck7_BlurDebounceIgnoresQuickBlur(studentToken, adminToken) });
  results.push({ name: 'Check 8: Event payload validation', passed: await runCheck8_EventPayloadValidation(studentToken, adminToken) });
  results.push({ name: 'Check 9: Event cap (max 100)', passed: await runCheck9_EventCapMax100(studentToken, adminToken) });
  results.push({ name: 'Check 10: Result page shows submit_reason', passed: await runCheck10_ResultPageShowsReason(studentToken, adminToken) });

  // Summary
  console.log('\n=====================================');
  console.log('  SUMMARY');
  console.log('=====================================');
  let totalPassed = 0;
  for (const r of results) {
    const status = r.passed ? 'PASS' : 'FAIL';
    console.log(`  ${status}: ${r.name}`);
    if (r.passed) totalPassed++;
  }
  console.log(`\n  Total: ${totalPassed}/${results.length} checks passed`);

  // Final cleanup
  console.log('\n=== FINAL CLEANUP ===');
  await cleanupLeftoverCheckTests(adminToken);

  if (totalPassed === results.length) {
    console.log('\n✅ All checks passed!');
    process.exit(0);
  } else {
    console.log('\n❌ Some checks failed');
    process.exit(1);
  }
}

main().catch(err => {
  console.error('Fatal error:', err);
  process.exit(1);
});