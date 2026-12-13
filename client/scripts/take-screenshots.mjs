// Screenshot script for QuizPulse documentation
// Runs against running app (client 5173, API 5000)
// Saves PNG files to docs/screenshots/
import { test, expect } from '@playwright/test';
import {
  API_BASE,
  FRONTEND_BASE,
  CREDENTIALS,
  checkReachability,
  loginAndGetToken,
  waitForPageLoad,
  apiFetch,
} from './config.mjs';

import fs from 'fs';
import path from 'path';

const SCREENSHOT_DIR = 'docs/screenshots';

async function ensureScreenshotDir() {
  if (!fs.existsSync(SCREENSHOT_DIR)) {
    fs.mkdirSync(SCREENSHOT_DIR, { recursive: true });
  }
}

async function takeScreenshot(page, name) {
  await page.screenshot({ path: path.join(process.cwd(), SCREENSHOT_DIR, name), fullPage: true });
  const stats = fs.statSync(path.join(process.cwd(), SCREENSHOT_DIR, name));
  console.log(`  Saved ${name} (${(stats.size / 1024).toFixed(1)} KB)`);
}

async function findTestByTitle(token, title) {
  const res = await apiFetch(token, 'GET', '/tests');
  const tests = res.data.tests || [];
  return tests.find(t => t.title === title);
}

async function findAttemptId(token, testId) {
  const res = await apiFetch(token, 'GET', '/attempts/my');
  const attempts = res.data || [];
  return attempts
    .filter(a => a.test_id === testId && a.end_time && a.score !== undefined)
    .sort((a, b) => new Date(b.end_time) - new Date(a.end_time))[0]?.attempt_id;
}

async function findTestIdByTitle(token, title) {
  const res = await apiFetch(token, 'GET', '/tests');
  const tests = res.data.tests || [];
  const test = tests.find(t => t.title === title);
  return test?.test_id;
}

async function loginViaUI(page, email, password, expectedRedirect = '/dashboard') {
  await page.goto(`${FRONTEND_BASE}/login`);
  await waitForPageLoad(page, '.auth-page');
  await page.fill('input[name="email"]', email);
  await page.fill('input[name="password"]', password);
  await page.click('button[type="submit"]');
  await page.waitForURL(`${FRONTEND_BASE}${expectedRedirect}`);
  if (expectedRedirect === '/dashboard') {
    await waitForPageLoad(page, '.dashboard-page');
  } else if (expectedRedirect === '/admin') {
    await waitForPageLoad(page, '.admin-dashboard-page');
  }
}

async function runScreenshots() {
  await checkReachability();

  const adminToken = await loginAndGetToken(CREDENTIALS.admin.email, CREDENTIALS.admin.password);
  const studentToken = await loginAndGetToken(CREDENTIALS.student.email, CREDENTIALS.student.password);

  const { chromium } = await import('@playwright/test');
  const browser = await chromium.launch({ headless: true });

  try {
    await ensureScreenshotDir();

    console.log('\n=== Taking Screenshots ===\n');

    // ============================================
    // 01-login.png - Login page (NOT logged in)
    // ============================================
    console.log('01-login.png');
    const loginContext = await browser.newContext();
    const loginPage = await loginContext.newPage();
    await loginPage.setViewportSize({ width: 1440, height: 900 });
    await loginPage.goto(`${FRONTEND_BASE}/login`);
    await waitForPageLoad(loginPage, '.auth-page');
    await takeScreenshot(loginPage, '01-login.png');
    await loginContext.close();

    // ============================================
    // STUDENT SESSION - Login via UI form, then navigate
    // ============================================
    console.log('--- Student session ---');
    const studentContext = await browser.newContext();
    const studentPage = await studentContext.newPage();
    await studentPage.setViewportSize({ width: 1440, height: 900 });

    // Login through UI
    await loginViaUI(studentPage, CREDENTIALS.student.email, CREDENTIALS.student.password);

    // 02-student-dashboard.png - Student dashboard
    console.log('02-student-dashboard.png');
    await takeScreenshot(studentPage, '02-student-dashboard.png');

    // 03-instructions.png - Instructions page of "DBMS Fundamentals"
    console.log('03-instructions.png');
    const dbmsTestId = await findTestIdByTitle(studentToken, 'DBMS Fundamentals');
    if (!dbmsTestId) {
      console.log('  SKIP: "DBMS Fundamentals" test not found');
    } else {
      await studentPage.goto(`${FRONTEND_BASE}/tests/${dbmsTestId}/instructions`);
      await waitForPageLoad(studentPage, '.instructions-page');
      await takeScreenshot(studentPage, '03-instructions.png');
    }

    // 04-leaderboard.png - Leaderboard of "DBMS Fundamentals"
    console.log('04-leaderboard.png');
    if (!dbmsTestId) {
      console.log('  SKIP: "DBMS Fundamentals" test not found');
    } else {
      await studentPage.goto(`${FRONTEND_BASE}/leaderboard/${dbmsTestId}`);
      await waitForPageLoad(studentPage, '.leaderboard-page');
      await takeScreenshot(studentPage, '04-leaderboard.png');
    }

    // 08-test-page.png - Test page for "HTML and CSS Basics"
    console.log('08-test-page.png');
    const htmlTestId = await findTestIdByTitle(studentToken, 'HTML and CSS Basics');
    if (!htmlTestId) {
      console.log('  SKIP: "HTML and CSS Basics" test not found');
    } else {
      await studentPage.goto(`${FRONTEND_BASE}/tests/${htmlTestId}/instructions`);
      await waitForPageLoad(studentPage, '.instructions-page');

      // Tick the checkbox and click Begin Test
      const checkbox = studentPage.locator('input[type="checkbox"]#confirm-rules, input[type="checkbox"]').first();
      if (await checkbox.count() > 0) {
        await checkbox.check();
        await studentPage.waitForTimeout(200);
      }

      const beginBtn = studentPage.locator('button:has-text("Begin Test"), button:has-text("Start Test")').first();
      await beginBtn.click();

      // Wait for test page to load (route is /test/:attemptId)
      await waitForPageLoad(studentPage, '.test-page');

      // Extract attemptId from URL (format: /test/:attemptId)
      const currentUrl = studentPage.url();
      const attemptIdMatch = currentUrl.match(/\/test\/(\d+)/);
      const attemptId = attemptIdMatch ? parseInt(attemptIdMatch[1], 10) : null;

      await studentPage.waitForTimeout(1000);
      await takeScreenshot(studentPage, '08-test-page.png');

      // Finish the attempt through submit API so it doesn't stay open
      if (attemptId) {
        await apiFetch(studentToken, 'POST', `/attempts/${attemptId}/submit`, {});
        console.log(`  Submitted attempt ${attemptId} for "HTML and CSS Basics"`);

        // Capture result page for this attempt
        console.log('05-result.png');
        await studentPage.goto(`${FRONTEND_BASE}/result/${attemptId}`);
        await waitForPageLoad(studentPage, '.result-page');
        await studentPage.evaluate(() => window.scrollTo(0, 0));
        await studentPage.waitForTimeout(500);
        await takeScreenshot(studentPage, '05-result.png');
      } else {
        console.log('  SKIP: Could not extract attemptId from URL');
      }
    }

    await studentContext.close();

    // ============================================
    // ADMIN SESSION - Login via UI form, then navigate
    // ============================================
    console.log('\n--- Admin session ---');
    const adminContext = await browser.newContext();
    const adminPage = await adminContext.newPage();
    await adminPage.setViewportSize({ width: 1440, height: 900 });

    // Login through UI (admin redirects to /admin)
    await loginViaUI(adminPage, CREDENTIALS.admin.email, CREDENTIALS.admin.password, '/admin');

    // 06-admin-dashboard.png - Admin dashboard
    console.log('06-admin-dashboard.png');
    await adminPage.goto(`${FRONTEND_BASE}/admin`);
    await waitForPageLoad(adminPage, '.admin-dashboard-page');
    await takeScreenshot(adminPage, '06-admin-dashboard.png');

    // 07-manage-questions.png - Manage Questions for "React Fundamentals"
    console.log('07-manage-questions.png');
    const reactTestId = await findTestIdByTitle(adminToken, 'React Fundamentals');
    if (!reactTestId) {
      console.log('  SKIP: "React Fundamentals" test not found');
    } else {
      await adminPage.goto(`${FRONTEND_BASE}/admin/tests/${reactTestId}`);
      await waitForPageLoad(adminPage, '.manage-questions-page');
      await takeScreenshot(adminPage, '07-manage-questions.png');
    }

    await adminContext.close();

    console.log('\n=== All Screenshots Complete ===');

  } finally {
    await browser.close().catch(() => {});
  }
}

runScreenshots().catch(err => {
  console.error('Error:', err);
  process.exit(1);
});