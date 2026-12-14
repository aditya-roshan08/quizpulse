// Admin Rules UI Checks
// Tests Manage Questions page (Test Rules card) and Admin Dashboard (Create Test form)
// Verifies: loaded values from server, typeable numeric inputs, validation, save
import { test, expect } from '@playwright/test';
import {
  API_BASE,
  FRONTEND_BASE,
  VIEWPORTS,
  SCREENSHOT_DIR,
  CREDENTIALS,
  checkReachability,
  setAuthInBrowser,
  waitForPageLoad,
  takeScreenshot,
  apiFetch,
  loginAndGetToken,
  getTestWithQuestions
} from './config.mjs';

async function findReactFundamentalsTestId(adminToken) {
  const res = await apiFetch(adminToken, 'GET', '/tests');
  const tests = res.data.tests || [];
  const test = tests.find(t => t.title === 'React Fundamentals');
  return test?.test_id;
}

async function measureManageQuestions(page, viewportWidth, viewportHeight, label, testId, adminToken) {
  const results = { label, viewportWidth, checks: {} };

  // Set auth in browser before navigating
  await setAuthInBrowser(page, adminToken, 'admin');

  // Navigate to Manage Questions page
  await page.goto(`${FRONTEND_BASE}/admin/tests/${testId}`);
  await waitForPageLoad(page, '.manage-questions-page');

  // Wait for test data to load (Test Rules card should be visible)
  await page.waitForSelector('#test-rules-heading', { timeout: 10000 });
  await page.waitForTimeout(1000);

  // Check 1: Test Rules card loads with saved values from server (not defaults)
  // Get the test data via API to know expected values (use passed adminToken)
  const apiRes = await apiFetch(adminToken, 'GET', `/tests/${testId}`);
  const expectedLeaveLimit = String(apiRes.data.test.leave_limit ?? 1);
  const expectedIdleTimeout = String(apiRes.data.test.idle_timeout_seconds ?? 120);

  const leaveLimitInput = page.locator('#leave_limit');
  const idleTimeoutInput = page.locator('#idle_timeout_seconds');

  const loadedLeaveLimit = await leaveLimitInput.inputValue();
  const loadedIdleTimeout = await idleTimeoutInput.inputValue();

  const valuesLoadedCorrectly = loadedLeaveLimit === expectedLeaveLimit && loadedIdleTimeout === expectedIdleTimeout;

  results.checks.valuesLoadedFromServer = {
    pass: valuesLoadedCorrectly,
    measured: `leave_limit="${loadedLeaveLimit}" (expected "${expectedLeaveLimit}"), idle_timeout_seconds="${loadedIdleTimeout}" (expected "${expectedIdleTimeout}")`,
    expected: 'form fields show saved values from server, not hardcoded defaults'
  };

  // Check 2: idle_timeout_seconds input is typeable (not type="number" spinner only)
  // Type a value directly using keyboard
  await idleTimeoutInput.click();
  await idleTimeoutInput.fill(''); // Clear first
  await page.keyboard.type('300');
  await page.waitForTimeout(100);
  const typedIdleValue = await idleTimeoutInput.inputValue();
  const idleTypeable = typedIdleValue === '300';

  results.checks.idleTimeoutTypeable = {
    pass: idleTypeable,
    measured: `typed "300", got "${typedIdleValue}"`,
    expected: 'can type digits directly into idle_timeout_seconds field (inputMode="numeric")'
  };

  // Check 3: leave_limit select works
  await leaveLimitInput.selectOption('3');
  await page.waitForTimeout(100);
  const selectedLeaveLimit = await leaveLimitInput.inputValue();
  const leaveLimitWorks = selectedLeaveLimit === '3';

  results.checks.leaveLimitSelectWorks = {
    pass: leaveLimitWorks,
    measured: `selected "3", got "${selectedLeaveLimit}"`,
    expected: 'leave_limit dropdown selects correctly'
  };

  // Check 4: Save Rules button works and persists values
  // Reset to test values first
  await leaveLimitInput.selectOption(expectedLeaveLimit);
  await idleTimeoutInput.fill(expectedIdleTimeout);
  await page.waitForTimeout(100);

  const saveBtn = page.locator('button:has-text("Save Rules")');
  await saveBtn.click();
  await page.waitForTimeout(2000); // Wait for API call

  // Verify success message
  const successAlert = page.locator('.alert-success');
  const saveSuccess = await successAlert.count() > 0;

  results.checks.saveRulesWorks = {
    pass: saveSuccess,
    measured: saveSuccess ? 'success toast appeared' : 'no success toast',
    expected: 'Save Rules button submits and shows success message'
  };

  // Verify values persisted by reloading page
  await page.reload();
  await waitForPageLoad(page, '.manage-questions-page');
  await page.waitForSelector('#test-rules-heading', { timeout: 10000 });
  await page.waitForTimeout(1000);

  const persistedLeaveLimit = await leaveLimitInput.inputValue();
  const persistedIdleTimeout = await idleTimeoutInput.inputValue();
  const valuesPersisted = persistedLeaveLimit === expectedLeaveLimit && persistedIdleTimeout === expectedIdleTimeout;

  results.checks.valuesPersistedAfterReload = {
    pass: valuesPersisted,
    measured: `leave_limit="${persistedLeaveLimit}", idle_timeout_seconds="${persistedIdleTimeout}"`,
    expected: 'values persist after page reload'
  };

  // Check 5: Validation - idle_timeout_seconds must be 0 or 30-900
  await idleTimeoutInput.fill('25'); // Invalid: less than 30
  await page.waitForTimeout(100);
  await saveBtn.click();
  await page.waitForTimeout(1000);
  const errorAlert = page.locator('.alert-error');
  const validationWorks = await errorAlert.count() > 0;

  results.checks.idleTimeoutValidation = {
    pass: validationWorks,
    measured: validationWorks ? 'validation error shown for 25' : 'no validation error for 25',
    expected: 'validation rejects idle_timeout_seconds < 30 (except 0)'
  };

  // Check 6: Validation - idle_timeout_seconds = 0 is allowed (off)
  await idleTimeoutInput.fill('0');
  await page.waitForTimeout(100);
  await saveBtn.click();
  await page.waitForTimeout(2000);
  const successAlert2 = page.locator('.alert-success');
  const zeroAllowed = await successAlert2.count() > 0;

  results.checks.idleTimeoutZeroAllowed = {
    pass: zeroAllowed,
    measured: zeroAllowed ? 'save succeeded with 0' : 'save failed with 0',
    expected: 'idle_timeout_seconds = 0 is valid (disabled)'
  };

  // Check 7: Input type is text with inputMode="numeric" (not type="number")
  const idleInputType = await idleTimeoutInput.getAttribute('type');
  const idleInputMode = await idleTimeoutInput.getAttribute('inputMode');
  const idlePattern = await idleTimeoutInput.getAttribute('pattern');
  const correctInputType = idleInputType === 'text' && idleInputMode === 'numeric' && idlePattern === '[0-9]*';

  results.checks.correctInputAttributes = {
    pass: correctInputType,
    measured: `type="${idleInputType}", inputMode="${idleInputMode}", pattern="${idlePattern}"`,
    expected: 'type="text" inputMode="numeric" pattern="[0-9]*" (not type="number")'
  };

  // Check 8: No horizontal scroll and no console errors
  const scrollWidth = await page.evaluate(() => document.documentElement.scrollWidth);
  const clientWidth = await page.evaluate(() => document.documentElement.clientWidth);
  const noHorizontalScroll = scrollWidth <= clientWidth + 1;

  const consoleErrors = [];
  page.on('console', msg => {
    if (msg.type() === 'error') {
      consoleErrors.push(msg.text());
    }
  });
  page.on('pageerror', err => {
    consoleErrors.push(err.message);
  });
  await page.waitForTimeout(500);
  const realErrors = consoleErrors.filter(e =>
    !e.includes('favicon') &&
    !e.includes('manifest') &&
    !e.includes('Extension')
  );
  const noConsoleErrors = realErrors.length === 0;

  results.checks.noHorizontalScroll = {
    pass: noHorizontalScroll,
    measured: `scrollWidth=${scrollWidth}, clientWidth=${clientWidth}`,
    expected: 'no horizontal scrollbar'
  };

  results.checks.noConsoleErrors = {
    pass: noConsoleErrors,
    measured: realErrors.length > 0 ? realErrors.join('; ') : 'none',
    expected: 'no console errors'
  };

  // Take screenshot
  await takeScreenshot(page, `admin-rules-manage-${label}.png`);

  return results;
}

async function measureAdminDashboard(page, viewportWidth, viewportHeight, label, adminToken) {
  const results = { label, viewportWidth, checks: {} };

  // Set auth in browser before navigating
  await setAuthInBrowser(page, adminToken, 'admin');

  // Navigate to Admin Dashboard
  await page.goto(`${FRONTEND_BASE}/admin`);
  await waitForPageLoad(page, '.admin-dashboard-page');

  // Wait for form to load
  await page.waitForSelector('#create-test-heading', { timeout: 10000 });
  await page.waitForTimeout(500);

  // Check 1: Create Test form duration_min input is typeable
  const durationInput = page.locator('#duration_min');
  await durationInput.click();
  await durationInput.fill('');
  await page.keyboard.type('45');
  await page.waitForTimeout(100);
  const typedDuration = await durationInput.inputValue();
  const durationTypeable = typedDuration === '45';

  results.checks.durationTypeable = {
    pass: durationTypeable,
    measured: `typed "45", got "${typedDuration}"`,
    expected: 'can type digits directly into duration_min field (inputMode="numeric")'
  };

  // Check 2: Create Test form idle_timeout_seconds input is typeable
  const idleInput = page.locator('#idle_timeout_seconds');
  await idleInput.click();
  await idleInput.fill('');
  await page.keyboard.type('600');
  await page.waitForTimeout(100);
  const typedIdle = await idleInput.inputValue();
  const idleTypeable = typedIdle === '600';

  results.checks.idleTypeable = {
    pass: idleTypeable,
    measured: `typed "600", got "${typedIdle}"`,
    expected: 'can type digits directly into idle_timeout_seconds field (inputMode="numeric")'
  };

  // Check 3: leave_limit select works
  const leaveLimitSelect = page.locator('#leave_limit');
  await leaveLimitSelect.selectOption('2');
  await page.waitForTimeout(100);
  const selectedLeave = await leaveLimitSelect.inputValue();
  const leaveSelectWorks = selectedLeave === '2';

  results.checks.leaveLimitSelectWorks = {
    pass: leaveSelectWorks,
    measured: `selected "2", got "${selectedLeave}"`,
    expected: 'leave_limit dropdown selects correctly'
  };

  // Check 4: Input types are text with inputMode="numeric" (not type="number")
  const durationType = await durationInput.getAttribute('type');
  const durationInputMode = await durationInput.getAttribute('inputMode');
  const durationPattern = await durationInput.getAttribute('pattern');
  const idleType = await idleInput.getAttribute('type');
  const idleInputMode = await idleInput.getAttribute('inputMode');
  const idlePattern = await idleInput.getAttribute('pattern');

  const correctInputTypes = durationType === 'text' && durationInputMode === 'numeric' && durationPattern === '[0-9]*' &&
                            idleType === 'text' && idleInputMode === 'numeric' && idlePattern === '[0-9]*';

  results.checks.correctInputAttributes = {
    pass: correctInputTypes,
    measured: `duration: type="${durationType}", inputMode="${durationInputMode}", pattern="${durationPattern}"; idle: type="${idleType}", inputMode="${idleInputMode}", pattern="${idlePattern}"`,
    expected: 'both inputs: type="text" inputMode="numeric" pattern="[0-9]*" (not type="number")'
  };

  // Check 5: Create Test form validation works
  // Fill required fields
  await page.locator('#title').fill('ZZ-CHECK-Admin-Rules Test');
  await page.locator('#subject').fill('Test Subject');
  await durationInput.fill('30');
  await idleInput.fill('120');
  await leaveLimitSelect.selectOption('1');

  const createBtn = page.locator('button:has-text("Create Test")');
  await createBtn.click();
  await page.waitForTimeout(2000);

  // Check for success
  const successAlert = page.locator('.alert-success');
  const createSuccess = await successAlert.count() > 0;

  results.checks.createTestWorks = {
    pass: createSuccess,
    measured: createSuccess ? 'test created successfully' : 'test creation failed',
    expected: 'Create Test form submits and shows success message'
  };

  // Check 6: Validation - duration must be positive integer
  await page.locator('#title').fill('ZZ-CHECK-Validation Test');
  await page.locator('#subject').fill('Test Subject');
  await durationInput.fill('0');
  await createBtn.click();
  await page.waitForTimeout(1000);
  const errorAlert = page.locator('.alert-error');
  const durationValidation = await errorAlert.count() > 0;

  results.checks.durationValidation = {
    pass: durationValidation,
    measured: durationValidation ? 'validation error shown for 0' : 'no validation error for 0',
    expected: 'validation rejects duration_min < 1'
  };

  // Check 7: Validation - idle_timeout_seconds validation
  await page.locator('#title').fill('ZZ-CHECK-Validation Test 2');
  await page.locator('#subject').fill('Test Subject');
  await durationInput.fill('30');
  await idleInput.fill('25'); // Invalid
  await createBtn.click();
  await page.waitForTimeout(2000);
  const idleErrorAlert = page.locator('.alert-error');
  const idleValidation = await idleErrorAlert.count() > 0;

  results.checks.idleValidation = {
    pass: idleValidation,
    measured: idleValidation ? 'validation error shown for 25' : 'no validation error for 25',
    expected: 'validation rejects idle_timeout_seconds < 30 (except 0)'
  };

  // Check 8: No horizontal scroll and no console errors
  const scrollWidth = await page.evaluate(() => document.documentElement.scrollWidth);
  const clientWidth = await page.evaluate(() => document.documentElement.clientWidth);
  const noHorizontalScroll = scrollWidth <= clientWidth + 1;

  const consoleErrors = [];
  page.on('console', msg => {
    if (msg.type() === 'error') {
      consoleErrors.push(msg.text());
    }
  });
  page.on('pageerror', err => {
    consoleErrors.push(err.message);
  });
  await page.waitForTimeout(500);
  const realErrors = consoleErrors.filter(e =>
    !e.includes('favicon') &&
    !e.includes('manifest') &&
    !e.includes('Extension')
  );
  const noConsoleErrors = realErrors.length === 0;

  results.checks.noHorizontalScroll = {
    pass: noHorizontalScroll,
    measured: `scrollWidth=${scrollWidth}, clientWidth=${clientWidth}`,
    expected: 'no horizontal scrollbar'
  };

  results.checks.noConsoleErrors = {
    pass: noConsoleErrors,
    measured: realErrors.length > 0 ? realErrors.join('; ') : 'none',
    expected: 'no console errors'
  };

  // Take screenshot
  await takeScreenshot(page, `admin-rules-dashboard-${label}.png`);

  return results;
}

// Check 9: Bug reproduction - type 45 in idle_timeout_seconds, save, reload, verify persistence
// This is the EXACT bug reported: after saving 45, Ctrl+Shift+R shows 120 again
async function testBugReproduction(page, adminToken, testId, testName) {
  const results = { testName, checks: {} };

  // Set auth in browser before navigating
  await setAuthInBrowser(page, adminToken, 'admin');

  // Navigate to Manage Questions page
  await page.goto(`${FRONTEND_BASE}/admin/tests/${testId}`);
  await waitForPageLoad(page, '.manage-questions-page');
  await page.waitForSelector('#test-rules-heading', { timeout: 10000 });
  await page.waitForTimeout(1000);

  const idleTimeoutInput = page.locator('#idle_timeout_seconds');
  const saveBtn = page.locator('button:has-text("Save Rules")');

  // Get original value
  const originalValue = await idleTimeoutInput.inputValue();
  console.log(`  [${testName}] Original idle_timeout_seconds: ${originalValue}`);

  // Type 45 with real key presses (the exact bug scenario)
  await idleTimeoutInput.click();
  await idleTimeoutInput.fill('');
  await page.keyboard.type('45', { delay: 50 });
  await page.waitForTimeout(200);

  const typedValue = await idleTimeoutInput.inputValue();
  console.log(`  [${testName}] Typed value: ${typedValue}`);

  // Click Save Rules
  await saveBtn.click();
  await page.waitForTimeout(2000);

  // Verify success message
  const successAlert = page.locator('.alert-success');
  const saveSuccess = await successAlert.count() > 0;

  results.checks.saveSuccess = {
    pass: saveSuccess,
    measured: saveSuccess ? 'success toast appeared' : 'no success toast',
    expected: 'Save Rules button shows success message'
  };

  // Get value after save (before reload)
  const afterSaveValue = await idleTimeoutInput.inputValue();
  console.log(`  [${testName}] After save (before reload): ${afterSaveValue}`);

  // RELOAD THE PAGE (equivalent to Ctrl+Shift+R)
  await page.reload({ waitUntil: 'networkidle' });
  await waitForPageLoad(page, '.manage-questions-page');
  await page.waitForSelector('#test-rules-heading', { timeout: 10000 });
  await page.waitForTimeout(1000);

  // Get value after reload - THIS IS WHERE THE BUG WAS
  const afterReloadValue = await idleTimeoutInput.inputValue();
  console.log(`  [${testName}] After reload: ${afterReloadValue}`);

  const valuePersisted = afterReloadValue === '45';

  results.checks.valuePersistedAfterReload = {
    pass: valuePersisted,
    measured: `after reload idle_timeout_seconds="${afterReloadValue}" (expected "45")`,
    expected: 'typed value 45 persists after page reload (bug: was reverting to original)'
  };

  // Restore original value
  await idleTimeoutInput.fill(originalValue);
  await saveBtn.click();
  await page.waitForTimeout(2000);
  console.log(`  [${testName}] Restored original value: ${originalValue}`);

  return results;
}

async function runChecks() {
  await checkReachability();

  // Get admin token and a test with questions
  const adminToken = await loginAndGetToken(CREDENTIALS.admin.email, CREDENTIALS.admin.password);
  const testId = await getTestWithQuestions(adminToken);
  const reactTestId = await findReactFundamentalsTestId(adminToken);

  if (!testId) {
    console.error('❌ No test with questions found. Create a test with questions first.');
    process.exitCode = 1;
    return;
  }

  console.log(`Using test_id: ${testId} (for regular checks)`);
  if (reactTestId) {
    console.log(`Found React Fundamentals test_id: ${reactTestId} (for bug reproduction)`);
  } else {
    console.log('React Fundamentals test not found - skipping bug reproduction on real test');
  }

  const { chromium } = await import('@playwright/test');
  const browser = await chromium.launch({ headless: true });
  const page = await browser.newPage();

  try {
    // Track all results
    const allResults = { manage: {}, dashboard: {}, bugRepro: {} };
    let totalFailed = 0;

    for (const vp of VIEWPORTS) {
      await page.setViewportSize({ width: vp.width, height: vp.height });

      // Check Manage Questions page (Test Rules card)
      console.log(`\n--- Checking Manage Questions (Test Rules) at ${vp.label} ---`);
      const manageResults = await measureManageQuestions(page, vp.width, vp.height, vp.label, testId, adminToken);
      allResults.manage[vp.label] = manageResults;

      // Check Admin Dashboard (Create Test form)
      console.log(`\n--- Checking Admin Dashboard (Create Test) at ${vp.label} ---`);
      const dashboardResults = await measureAdminDashboard(page, vp.width, vp.height, vp.label, adminToken);
      allResults.dashboard[vp.label] = dashboardResults;

      // Count failures for this viewport
      for (const [pageName, results] of Object.entries({ manage: manageResults, dashboard: dashboardResults })) {
        for (const [checkName, check] of Object.entries(results.checks)) {
          if (!check.pass) totalFailed++;
        }
      }
    }

    // Bug reproduction on ZZ-CHECK- test (temporary test)
    console.log('\n=== BUG REPRODUCTION ON TEMPORARY ZZ-CHECK- TEST ===');
    // Create a temporary test
    const createRes = await apiFetch(adminToken, 'POST', '/tests', {
      title: 'ZZ-CHECK-BugRepro',
      subject: 'Test',
      duration_min: 30,
      leave_limit: 1,
      idle_timeout_seconds: 120
    });
    const tempTestId = createRes.data.test.test_id;
    console.log(`Created temporary test_id: ${tempTestId}`);

    // Run bug reproduction on 1440px viewport only
    await page.setViewportSize({ width: 1440, height: 900 });
    const bugReproTemp = await testBugReproduction(page, adminToken, tempTestId, 'ZZ-CHECK-TEMP');
    allResults.bugRepro.temp = bugReproTemp;

    // Clean up temporary test
    await apiFetch(adminToken, 'DELETE', `/tests/${tempTestId}`);
    console.log(`Cleaned up temporary test`);

    // Bug reproduction on REAL "React Fundamentals" test
    if (reactTestId) {
      console.log('\n=== BUG REPRODUCTION ON REAL "React Fundamentals" TEST ===');
      const bugReproReal = await testBugReproduction(page, adminToken, reactTestId, 'REACT-FUNDAMENTALS');
      allResults.bugRepro.real = bugReproReal;

      for (const [checkName, check] of Object.entries(bugReproReal.checks)) {
        if (!check.pass) totalFailed++;
      }
    }

    // Count failures from temp test
    for (const [checkName, check] of Object.entries(bugReproTemp.checks)) {
      if (!check.pass) totalFailed++;
    }

    // Print results table
    console.log('\n=== ADMIN RULES UI CHECK RESULTS ===\n');

    const checkNames = [
      'valuesLoadedFromServer',
      'idleTimeoutTypeable',
      'leaveLimitSelectWorks',
      'saveRulesWorks',
      'valuesPersistedAfterReload',
      'idleTimeoutValidation',
      'idleTimeoutZeroAllowed',
      'correctInputAttributes',
      'noHorizontalScroll',
      'noConsoleErrors'
    ];

    // Header
    let header = 'Check'.padEnd(40);
    for (const vp of VIEWPORTS) {
      header += ` | ${vp.label}`.padEnd(12);
    }
    console.log(header);
    console.log('-'.repeat(header.length));

    // Manage Questions results
    console.log('\n--- Manage Questions (Test Rules card) ---');
    for (const checkName of checkNames) {
      let row = checkName.padEnd(40);
      for (const vp of VIEWPORTS) {
        const r = allResults.manage[vp.label];
        const check = r?.checks?.[checkName];
        if (check) {
          const status = check.pass ? 'PASS' : 'FAIL';
          row += ` | ${status}`.padEnd(12);
        } else {
          row += ` | N/A`.padEnd(12);
        }
      }
      console.log(row);
    }

    // Dashboard results
    const dashboardCheckNames = [
      'durationTypeable',
      'idleTypeable',
      'leaveLimitSelectWorks',
      'correctInputAttributes',
      'createTestWorks',
      'durationValidation',
      'idleValidation',
      'noHorizontalScroll',
      'noConsoleErrors'
    ];

    console.log('\n--- Admin Dashboard (Create Test form) ---');
    for (const checkName of dashboardCheckNames) {
      let row = checkName.padEnd(40);
      for (const vp of VIEWPORTS) {
        const r = allResults.dashboard[vp.label];
        const check = r?.checks?.[checkName];
        if (check) {
          const status = check.pass ? 'PASS' : 'FAIL';
          row += ` | ${status}`.padEnd(12);
        } else {
          row += ` | N/A`.padEnd(12);
        }
      }
      console.log(row);
    }

    // Bug Reproduction results
    console.log('\n--- Bug Reproduction (idle_timeout_seconds=45 persist after reload) ---');
    const bugReproChecks = ['saveSuccess', 'valuePersistedAfterReload'];
    for (const [testName, results] of Object.entries(allResults.bugRepro)) {
      if (!results) continue;
      console.log(`\n  ${testName}:`);
      for (const checkName of bugReproChecks) {
        const check = results.checks?.[checkName];
        if (check) {
          const status = check.pass ? 'PASS' : 'FAIL';
          console.log(`    ${checkName.padEnd(35)} ${status}`);
        }
      }
    }

    // Screenshots
    console.log('\n=== SCREENSHOTS ===');
    for (const vp of VIEWPORTS) {
      console.log(`client/screenshots/admin-rules-manage-${vp.label}.png`);
      console.log(`client/screenshots/admin-rules-dashboard-${vp.label}.png`);
    }

    if (totalFailed > 0) {
      console.log(`\n❌ ${totalFailed} check(s) FAILED`);
      process.exitCode = 1;
    } else {
      console.log('\n✅ ALL CHECKS PASSED');
      process.exitCode = 0;
    }
  } finally {
    await browser.close().catch(() => {});
  }
}

runChecks().catch(err => {
  console.error('Error:', err);
  process.exitCode = 1;
});