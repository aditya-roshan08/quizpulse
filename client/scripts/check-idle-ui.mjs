// Idle UI Checks using Playwright with fake clock
// Run with: npm run check:idleui
// Tests the "inactivity rule" frontend feature

import { chromium } from '@playwright/test';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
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

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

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

// Generate unique test title with ZZ-CHECK- prefix and timestamp
function makeCheckTitle(base) {
  return `ZZ-CHECK-${base}-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
}

// Delete all leftover ZZ-CHECK- tests at script start
async function cleanupLeftoverCheckTests(adminToken) {
  console.log('\n=== CLEANUP: Removing leftover ZZ-CHECK- tests ===\n');
  const res = await apiRequest(adminToken, 'GET', '/tests');
  if (res.status !== 200) {
    console.log('  Could not fetch tests for cleanup');
    return 0;
  }
  const tests = res.data.tests || [];
  const checkTests = tests.filter(t => t.title.startsWith('ZZ-CHECK-'));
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

// Create a test with questions
async function createTestWithQuestions(adminToken, options = {}) {
  const createRes = await apiRequest(adminToken, 'POST', '/tests', {
    title: makeCheckTitle(options.titleBase || 'IdleUI'),
    subject: 'Test',
    duration_min: options.duration_min || 10,
    leave_limit: options.leave_limit ?? 0,
    idle_timeout_seconds: options.idle_timeout_seconds ?? 30
  });
  if (createRes.status !== 201 || !createRes.data.test) {
    throw new Error('Failed to create test');
  }
  const testId = createRes.data.test.test_id;

  // Add 2 questions
  for (let i = 1; i <= 2; i++) {
    const qRes = await apiRequest(adminToken, 'POST', `/tests/${testId}/questions`, {
      question_text: `Question ${i}`,
      opt_a: 'A', opt_b: 'B', opt_c: 'C', opt_d: 'D',
      correct_option: 'A',
      marks: 1
    });
    if (qRes.status !== 201) {
      throw new Error(`Failed to add question ${i}`);
    }
  }
  return testId;
}

// Start an attempt and return attemptId
async function startAttempt(studentToken, testId) {
  const res = await apiRequest(studentToken, 'POST', '/attempts/start', { test_id: testId });
  if (res.status !== 200 || !res.data.attempt_id) {
    throw new Error('Failed to start attempt');
  }
  return res.data.attempt_id;
}

// Go to test page and wait for it to load
async function goToTestPage(page, attemptId) {
  await page.goto(`${FRONTEND_BASE}/test/${attemptId}`);
  await waitForPageLoad(page, '.test-page');
  // Wait for timer to start
  await page.waitForFunction(() => {
    const timer = document.querySelector('.timer-pill');
    return timer && timer.textContent && timer.textContent !== '00:00';
  }, { timeout: 10000 });
  // Wait for idle badge to appear (confirms idleTimeoutSeconds is loaded)
  await page.waitForFunction(() => {
    const badge = document.querySelector('.test-idle-badge');
    return badge && badge.textContent && badge.textContent.includes('Inactivity limit');
  }, { timeout: 10000 }).catch(() => {});
  await page.waitForTimeout(1000);
}

// Check if idle warning banner is visible
async function isIdleBannerVisible(page) {
  const banner = page.locator('.idle-warning-banner').first();
  return await banner.isVisible({ timeout: 1000 }).catch(() => false);
}

// Get idle banner countdown text
async function getIdleBannerCountdown(page) {
  const banner = page.locator('.idle-warning-banner').first();
  const text = await banner.textContent({ timeout: 1000 }).catch(() => '');
  const match = text.match(/submitted in (\d+)/);
  return match ? parseInt(match[1], 10) : null;
}

// Get idle badge text from top bar
async function getIdleBadgeText(page) {
  const badge = page.locator('.test-idle-badge').first();
  if (await badge.isVisible({ timeout: 2000 }).catch(() => false)) {
    return await badge.textContent();
  }
  return null;
}

// Simulate activity (mouse move, click, etc.)
async function simulateActivity(page, type = 'mousemove') {
  await page.evaluate((eventType) => {
    const event = new Event(eventType, { bubbles: true });
    window.dispatchEvent(event);
    document.dispatchEvent(event);
  }, type);
  await page.waitForTimeout(100);
}

// Simulate page hidden/visible
async function simulateHidden(page, hidden = true) {
  await page.evaluate((isHidden) => {
    Object.defineProperty(document, 'hidden', { value: isHidden, configurable: true });
    Object.defineProperty(document, 'visibilityState', { value: isHidden ? 'hidden' : 'visible', configurable: true });
    document.dispatchEvent(new Event('visibilitychange'));
  }, hidden);
  await page.waitForTimeout(100);
}

// Get recorded idle events from wrapped fetch
async function getRecordedIdleEvents(page) {
  return await page.evaluate(() => window.__idleRequests || []);
}

// Main check runner
async function main() {
  console.log('╔══════════════════════════════════════════════════════════════╗');
  console.log('║                    IDLE UI CHECKS                             ║');
  console.log('╚══════════════════════════════════════════════════════════════╝\n');

  await checkReachability();

  const adminToken = await loginAndGetToken(CREDENTIALS.admin.email, CREDENTIALS.admin.password);
  const studentToken = await loginAndGetToken(CREDENTIALS.student.email, CREDENTIALS.student.password);

  await cleanupLeftoverCheckTests(adminToken);

  let allPassed = 0;
  let allTotal = 0;

  // CHECK 1: idle 30 - no banner after 15s, banner appears at ~20s with countdown <= 10
  console.log('\n=== CHECK 1: idle 30 - banner timing ===\n');
  let passed = 0, total = 0;
  const check = async (name, fn) => {
    total++; allTotal++;
    try {
      const result = await fn();
      if (result) { console.log('✓', name); passed++; allPassed++; }
      else { console.log('✗', name); }
    } catch (err) { console.log('✗', name, '-', err.message); }
  };

  let testId = await createTestWithQuestions(adminToken, { titleBase: 'Check1', idle_timeout_seconds: 30, leave_limit: 0 });
  let attemptId = await startAttempt(studentToken, testId);
  console.log(`  Created attempt: ${attemptId}`);

  const browser1 = await chromium.launch({ headless: true });
  const page1 = await browser1.newPage();
  await page1.clock.install({ time: new Date('2024-01-01T00:00:00Z') });

  // Wrap fetch to record idle events
  await page1.addInitScript(() => {
    const originalFetch = window.fetch;
    window.fetch = async (url, options = {}) => {
      if (typeof url === 'string' && url.includes('/events') && options.method === 'POST') {
        try {
          const body = options.body ? JSON.parse(options.body) : {};
          if (body.type === 'idle_warning' || body.type === 'idle_timeout') {
            window.__idleRequests = window.__idleRequests || [];
            window.__idleRequests.push({
              url,
              type: body.type,
              keepalive: options.keepalive === true,
              timestamp: Date.now()
            });
          }
        } catch (e) {}
      }
      return originalFetch(url, options);
    };
  });

  await setAuthInBrowser(page1, studentToken, 'student');

  // Capture all console messages for debugging
  page1.on('console', msg => {
    const text = msg.text();
    if (text.includes('[Idle]') || text.includes('idle')) {
      console.log(`  [Browser Console] ${text}`);
    }
  });

  try {
    await goToTestPage(page1, attemptId);
    // Wait extra for idle timer to initialize (data fetch + effect)
    await page1.waitForTimeout(5000);

    // The fake clock advances during page load (~500ms), causing the idle timer to fire early.
    // Simulate activity to reset the idle timer to a known state, then wait for it to re-arm.
    await simulateActivity(page1, 'mousemove');
    await page1.waitForTimeout(1000); // Wait for debounce and timer to re-arm

    // Fast forward 15 seconds - banner should NOT appear yet (threshold is 20s)
    await page1.clock.fastForward(15000);
    await page1.waitForTimeout(2000);
    await check('No banner after 15 simulated seconds', async () => !(await isIdleBannerVisible(page1)));

    // Fast forward 6 more seconds (total 21s) - banner SHOULD appear now
    await page1.clock.fastForward(6000);
    await page1.waitForTimeout(3000); // Extra time for React state to flush
    await check('Banner appears at ~20 seconds', async () => await isIdleBannerVisible(page1));
    await check('Banner countdown is 10 or less', async () => {
      const cd = await getIdleBannerCountdown(page1);
      return cd !== null && cd <= 10 && cd > 0;
    });

    // Record initial events count
    const eventsAfterBanner = await getRecordedIdleEvents(page1);
    console.log(`  Events after banner appeared: ${eventsAfterBanner.length}`);

  } finally {
    await browser1.close();
    await apiRequest(adminToken, 'DELETE', `/tests/${testId}`);
  }
  console.log(`\nRound 1: ${passed} of ${total} checks pass`);

  // CHECK 2: Activity resets idle time - mouse move, keydown, touchstart, wheel, scroll, click
  console.log('\n=== CHECK 2: Activity resets idle timer ===\n');
  passed = 0; total = 0;

  testId = await createTestWithQuestions(adminToken, { titleBase: 'Check2', idle_timeout_seconds: 30, leave_limit: 0 });
  attemptId = await startAttempt(studentToken, testId);
  console.log(`  Created attempt: ${attemptId}`);

  const browser2 = await chromium.launch({ headless: true });
  const page2 = await browser2.newPage();
  await page2.clock.install({ time: new Date('2024-01-01T00:00:00Z') });

  await page2.addInitScript(() => {
    const originalFetch = window.fetch;
    window.fetch = async (url, options = {}) => {
      if (typeof url === 'string' && url.includes('/events') && options.method === 'POST') {
        try {
          const body = options.body ? JSON.parse(options.body) : {};
          if (body.type === 'idle_warning' || body.type === 'idle_timeout') {
            window.__idleRequests = window.__idleRequests || [];
            window.__idleRequests.push({
              url, type: body.type, keepalive: options.keepalive === true, timestamp: Date.now()
            });
          }
        } catch (e) {}
      }
      return originalFetch(url, options);
    };
  });

  await setAuthInBrowser(page2, studentToken, 'student');

  try {
    await goToTestPage(page2, attemptId);
    await page2.waitForTimeout(1000); // Let idle timer initialize

    // Wait for banner to appear (21s)
    await page2.clock.fastForward(21000);
    await page2.waitForTimeout(500);
    await check('Banner appears', async () => await isIdleBannerVisible(page2));

    // Simulate mouse move - should hide banner
    await simulateActivity(page2, 'mousemove');
    await page2.waitForTimeout(500);
    await check('Mouse move hides banner', async () => !(await isIdleBannerVisible(page2)));

    // Wait another 21 seconds - banner should appear again
    await page2.clock.fastForward(21000);
    await page2.waitForTimeout(500);
    await check('Banner appears again after 20s of inactivity', async () => await isIdleBannerVisible(page2));

    // Test other activity types
    const activityTypes = ['keydown', 'touchstart', 'wheel', 'scroll', 'click'];
    for (const actType of activityTypes) {
      // Wait for banner
      await page2.clock.fastForward(21000);
      await page2.waitForTimeout(500);
      const visible = await isIdleBannerVisible(page2);

      // Simulate activity
      await simulateActivity(page2, actType);
      await page2.waitForTimeout(500);
      const hidden = !(await isIdleBannerVisible(page2));

      await check(`${actType} resets idle timer`, async () => visible && hidden);
    }

  } finally {
    await browser2.close();
    await apiRequest(adminToken, 'DELETE', `/tests/${testId}`);
  }
  console.log(`\nRound 2: ${passed} of ${total} checks pass`);

  // CHECK 3: Countdown to 0 sends exactly one idle_warning and one idle_timeout, reaches result page
  console.log('\n=== CHECK 3: Countdown to 0 auto-submits ===\n');
  passed = 0; total = 0;

  testId = await createTestWithQuestions(adminToken, { titleBase: 'Check3', idle_timeout_seconds: 30, leave_limit: 0 });
  attemptId = await startAttempt(studentToken, testId);
  console.log(`  Created attempt: ${attemptId}`);

  const browser3 = await chromium.launch({ headless: true });
  const page3 = await browser3.newPage();
  await page3.clock.install({ time: new Date('2024-01-01T00:00:00Z') });

  await page3.addInitScript(() => {
    const originalFetch = window.fetch;
    window.fetch = async (url, options = {}) => {
      if (typeof url === 'string' && url.includes('/events') && options.method === 'POST') {
        try {
          const body = options.body ? JSON.parse(options.body) : {};
          if (body.type === 'idle_warning' || body.type === 'idle_timeout') {
            window.__idleRequests = window.__idleRequests || [];
            window.__idleRequests.push({
              url, type: body.type, keepalive: options.keepalive === true, timestamp: Date.now()
            });
          }
        } catch (e) {}
      }
      return originalFetch(url, options);
    };
  });

  await setAuthInBrowser(page3, studentToken, 'student');

  // Capture all console messages for debugging
  page3.on('console', msg => {
    const text = msg.text();
    if (text.includes('[Idle]') || text.includes('idle')) {
      console.log(`  [Browser Console] ${text}`);
    }
  });

  try {
    await goToTestPage(page3, attemptId);
    await page3.waitForTimeout(5000);

    // Simulate activity to reset idle timer (fake clock advances during page load)
    await simulateActivity(page3, 'mousemove');
    await page3.waitForTimeout(1000);

    // Fast forward to trigger banner (21s)
    await page3.clock.fastForward(21000);
    await page3.waitForTimeout(2000);
    await check('Banner appears', async () => await isIdleBannerVisible(page3));

    // Fast forward in steps to ensure all countdown ticks fire (recursive setTimeout with fake clock)
    for (let i = 0; i < 12; i++) {
        await page3.clock.fastForward(1000);
        await page3.waitForTimeout(100);
    }
    // Extra time for idle_timeout response
    await page3.waitForTimeout(3000);

    // Check recorded events
    const recorded = await getRecordedIdleEvents(page3);
    const warnings = recorded.filter(r => r.type === 'idle_warning');
    const timeouts = recorded.filter(r => r.type === 'idle_timeout');

    console.log(`  Recorded idle_warning: ${warnings.length}, idle_timeout: ${timeouts.length}`);
    recorded.forEach((r, i) => console.log(`    ${i + 1}. type=${r.type} url=${r.url} keepalive=${r.keepalive}`));

    await check('Exactly one idle_warning sent', () => warnings.length === 1);
    await check('Exactly one idle_timeout sent', () => timeouts.length === 1);
    await check('idle_warning URL on port 5000', () => warnings[0]?.url.startsWith('http://localhost:5000/api/') || warnings[0]?.url.startsWith('http://127.0.0.1:5000/api/'));
    await check('idle_timeout URL on port 5000', () => timeouts[0]?.url.startsWith('http://localhost:5000/api/') || timeouts[0]?.url.startsWith('http://127.0.0.1:5000/api/'));
    await check('idle_timeout has keepalive=true', () => timeouts[0]?.keepalive === true);

    // Check navigation to result page
    await check('Reaches result page within 5s', async () => {
      try {
        await page3.waitForURL(/\/result\/\d+/, { timeout: 5000 });
        return true;
      } catch {
        console.log('  Current URL:', page3.url());
        return false;
      }
    });

    // Check idle notice on result page
    await check('Result page shows idle notice', async () => {
      const notice = page3.locator('.result-submit-notice, .alert-warning').first();
      const text = await notice.textContent({ timeout: 3000 }).catch(() => '');
      return text.includes('idle') || text.includes('no activity');
    });

    // Check result API submit_reason
    const resultApi = await apiRequest(studentToken, 'GET', `/attempts/${attemptId}/result`);
    await check('Result API submit_reason = idle', () => resultApi.data.submit_reason === 'idle');

  } finally {
    await browser3.close();
    await apiRequest(adminToken, 'DELETE', `/tests/${testId}`);
  }
  console.log(`\nRound 3: ${passed} of ${total} checks pass`);

  // CHECK 4: idle 0 - no banner and no events after 35 simulated seconds
  console.log('\n=== CHECK 4: idle 0 - no inactivity logic ===\n');
  passed = 0; total = 0;

  testId = await createTestWithQuestions(adminToken, { titleBase: 'Check4', idle_timeout_seconds: 0, leave_limit: 0 });
  attemptId = await startAttempt(studentToken, testId);
  console.log(`  Created attempt: ${attemptId}`);

  const browser4 = await chromium.launch({ headless: true });
  const page4 = await browser4.newPage();
  await page4.clock.install({ time: new Date('2024-01-01T00:00:00Z') });

  await page4.addInitScript(() => {
    const originalFetch = window.fetch;
    window.fetch = async (url, options = {}) => {
      if (typeof url === 'string' && url.includes('/events') && options.method === 'POST') {
        try {
          const body = options.body ? JSON.parse(options.body) : {};
          if (body.type === 'idle_warning' || body.type === 'idle_timeout') {
            window.__idleRequests = window.__idleRequests || [];
            window.__idleRequests.push({ type: body.type });
          }
        } catch (e) {}
      }
      return originalFetch(url, options);
    };
  });

  await setAuthInBrowser(page4, studentToken, 'student');

  try {
    await goToTestPage(page4, attemptId);
    await page4.waitForTimeout(1000);

    // Fast forward 35 seconds
    await page4.clock.fastForward(35000);
    await page4.waitForTimeout(500);

    await check('No banner after 35s with idle 0', async () => !(await isIdleBannerVisible(page4)));

    const recorded = await getRecordedIdleEvents(page4);
    await check('No idle_warning events', () => recorded.filter(r => r.type === 'idle_warning').length === 0);
    await check('No idle_timeout events', () => recorded.filter(r => r.type === 'idle_timeout').length === 0);
    await check('No idle badge in top bar', async () => {
      const badge = page4.locator('.test-idle-badge').first();
      return !(await badge.isVisible({ timeout: 1000 }).catch(() => false));
    });

  } finally {
    await browser4.close();
    await apiRequest(adminToken, 'DELETE', `/tests/${testId}`);
  }
  console.log(`\nRound 4: ${passed} of ${total} checks pass`);

  // CHECK 5: No idle events while page hidden, and none while submit modal open
  console.log('\n=== CHECK 5: No idle events when hidden or submit modal open ===\n');
  passed = 0; total = 0;

  testId = await createTestWithQuestions(adminToken, { titleBase: 'Check5', idle_timeout_seconds: 30, leave_limit: 0 });
  attemptId = await startAttempt(studentToken, testId);
  console.log(`  Created attempt: ${attemptId}`);

  const browser5 = await chromium.launch({ headless: true });
  const page5 = await browser5.newPage();
  await page5.clock.install({ time: new Date('2024-01-01T00:00:00Z') });

  await page5.addInitScript(() => {
    const originalFetch = window.fetch;
    window.fetch = async (url, options = {}) => {
      if (typeof url === 'string' && url.includes('/events') && options.method === 'POST') {
        try {
          const body = options.body ? JSON.parse(options.body) : {};
          if (body.type === 'idle_warning' || body.type === 'idle_timeout') {
            window.__idleRequests = window.__idleRequests || [];
            window.__idleRequests.push({ type: body.type });
          }
        } catch (e) {}
      }
      return originalFetch(url, options);
    };
  });

  await setAuthInBrowser(page5, studentToken, 'student');

  try {
    await goToTestPage(page5, attemptId);
    await page5.waitForTimeout(1000); // Let idle timer initialize

    // Test 5a: Page hidden for 35s - no idle events
    await simulateHidden(page5, true);
    await page5.clock.fastForward(35000);
    await page5.waitForTimeout(500);
    await simulateHidden(page5, false);
    await page5.waitForTimeout(500);

    // Close any focus modal that might have appeared from leave-page simulation
    const focusModal = page5.locator('.modal-overlay').first();
    if (await focusModal.isVisible({ timeout: 1000 }).catch(() => false)) {
      await page5.click('button:has-text("OK, continue")');
      await page5.waitForTimeout(500);
    }

    let recorded = await getRecordedIdleEvents(page5);
    await check('No idle events while page hidden', () => recorded.length === 0);

    // Test 5b: Submit modal open for 35s - no idle events
    // Use evaluate to click directly to avoid interception
    await page5.evaluate(() => {
      const btn = document.querySelector('button[aria-label="Submit test"]');
      if (btn) btn.click();
    });
    await page5.waitForTimeout(500);

    await check('Submit modal is open', async () => {
      const modal = page5.locator('.modal-overlay').first();
      return await modal.isVisible({ timeout: 2000 }).catch(() => false);
    });

    await page5.clock.fastForward(35000);
    await page5.waitForTimeout(1000);

    recorded = await getRecordedIdleEvents(page5);
    await check('No idle events while submit modal open', () => recorded.length === 0);

    // Close modal
    await page5.evaluate(() => {
      const buttons = document.querySelectorAll('button');
      for (const btn of buttons) {
        if (btn.textContent?.includes('Cancel')) {
          btn.click();
          break;
        }
      }
    });
    await page5.waitForTimeout(500);

  } finally {
    await browser5.close();
    await apiRequest(adminToken, 'DELETE', `/tests/${testId}`);
  }
  console.log(`\nRound 5: ${passed} of ${total} checks pass`);

  // CHECK 6: Top-bar status shows the real limit
  console.log('\n=== CHECK 6: Top-bar idle status ===\n');
  passed = 0; total = 0;

  testId = await createTestWithQuestions(adminToken, { titleBase: 'Check6', idle_timeout_seconds: 120, leave_limit: 0 });
  attemptId = await startAttempt(studentToken, testId);
  console.log(`  Created attempt: ${attemptId}`);

  const browser6 = await chromium.launch({ headless: true });
  const page6 = await browser6.newPage();
  await setAuthInBrowser(page6, studentToken, 'student');

  try {
    await goToTestPage(page6, attemptId);
    await page6.waitForTimeout(1000);

    await check('Idle badge shows "Inactivity limit: 120 s"', async () => {
      const text = await getIdleBadgeText(page6);
      return text && text.includes('120');
    });

  } finally {
    await browser6.close();
    await apiRequest(adminToken, 'DELETE', `/tests/${testId}`);
  }

  // Test with idle 0
  testId = await createTestWithQuestions(adminToken, { titleBase: 'Check6b', idle_timeout_seconds: 0, leave_limit: 0 });
  attemptId = await startAttempt(studentToken, testId);
  console.log(`  Created attempt: ${attemptId}`);

  const browser6b = await chromium.launch({ headless: true });
  const page6b = await browser6b.newPage();
  await setAuthInBrowser(page6b, studentToken, 'student');

  try {
    await goToTestPage(page6b, attemptId);
    await page6b.waitForTimeout(1000);

    await check('No idle badge when idle 0', async () => {
      const badge = page6b.locator('.test-idle-badge').first();
      return !(await badge.isVisible({ timeout: 1000 }).catch(() => false));
    });

  } finally {
    await browser6b.close();
    await apiRequest(adminToken, 'DELETE', `/tests/${testId}`);
  }
  console.log(`\nRound 6: ${passed} of ${total} checks pass`);

  // CHECK 7: Viewports and console errors
  console.log('\n=== CHECK 7: Viewports & console errors ===\n');
  passed = 0; total = 0;

  testId = await createTestWithQuestions(adminToken, { titleBase: 'Check7', idle_timeout_seconds: 30, leave_limit: 0 });
  attemptId = await startAttempt(studentToken, testId);
  console.log(`  Created attempt: ${attemptId}`);

  for (const viewport of VIEWPORTS) {
    const browser7 = await chromium.launch({ headless: true });
    const page7 = await browser7.newPage();
    await page7.setViewportSize({ width: viewport.width, height: viewport.height });
    await page7.clock.install({ time: new Date('2024-01-01T00:00:00Z') });
    await setAuthInBrowser(page7, studentToken, 'student');

    try {
      await goToTestPage(page7, attemptId);
      await page7.waitForTimeout(1000);

      // Trigger banner
      await page7.clock.fastForward(21000);
      await page7.waitForTimeout(500);

      // Check no horizontal scroll
      const scrollWidth = await page7.evaluate(() => document.documentElement.scrollWidth);
      const clientWidth = await page7.evaluate(() => document.documentElement.clientWidth);
      const noScroll = scrollWidth <= clientWidth + 1;

      await check(`Viewport ${viewport.label}: no horizontal scroll`, () => noScroll);

      // Check no console errors
      const errors = [];
      page7.on('console', msg => {
        if (msg.type() === 'error') errors.push(msg.text());
      });
      await page7.waitForTimeout(500);
      await check(`Viewport ${viewport.label}: no console errors`, () => errors.length === 0);

    } finally {
      await browser7.close();
    }
  }
  console.log(`\nRound 7: ${passed} of ${total} checks pass`);

  // Final cleanup
  await cleanupLeftoverCheckTests(adminToken);

  // Summary
  console.log('\n=====================================');
  console.log('  SUMMARY');
  console.log('=====================================');
  console.log(`  Total: ${allPassed}/${allTotal} checks passed`);

  if (allPassed === allTotal) {
    console.log('✅ All checks passed!');
    process.exit(0);
  } else {
    console.log('❌ Some checks failed');
    process.exit(1);
  }
}

main().catch(err => {
  console.error('Fatal error:', err);
  process.exit(1);
});