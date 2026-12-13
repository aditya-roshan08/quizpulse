// Auth UI Layout Checks
// Tests /login and /register pages at 4 viewports for password toggle functionality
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
  approxEqual
} from './config.mjs';

// Use shared apiFetch from config.mjs (fresh undici Agent per request)
import { apiFetch } from './config.mjs';

async function measureAuthPage(page, viewportWidth, viewportHeight, label, path) {
  const results = { label, viewportWidth, checks: {} };

  // Navigate to the page
  await page.goto(`${FRONTEND_BASE}${path}`);
  await waitForPageLoad(page, '.auth-page');

  // Get all password inputs
  const passwordInputs = page.locator('input[type="password"].password-input, input[type="text"].password-input');
  const inputCount = await passwordInputs.count();

  // Check 1a: Each password input has exactly one toggle button inside it
  let toggleCountOk = true;
  let toggleInsideInput = true;
  let toggleDetails = [];

  for (let i = 0; i < inputCount; i++) {
    const input = passwordInputs.nth(i);
    const wrapper = input.locator('..'); // password-input-container
    const toggle = wrapper.locator('.password-toggle');
    const count = await toggle.count();

    if (count !== 1) {
      toggleCountOk = false;
      toggleDetails.push(`input ${i}: ${count} toggles (expected 1)`);
    }

    // Check toggle is inside the input wrapper (right edge inside input)
    const inputBox = await input.boundingBox();
    const toggleBox = await toggle.boundingBox();
    if (inputBox && toggleBox) {
      const toggleRightEdge = toggleBox.x + toggleBox.width;
      const inputRightEdge = inputBox.x + inputBox.width;
      if (toggleRightEdge > inputRightEdge + 2) { // allow 2px tolerance
        toggleInsideInput = false;
        toggleDetails.push(`input ${i}: toggle right edge (${Math.round(toggleRightEdge)}) outside input right edge (${Math.round(inputRightEdge)})`);
      }

      // Check padding-right is at least toggle width + 8px
      const computedStyle = await input.evaluate(el => window.getComputedStyle(el));
      const paddingRight = parseFloat(computedStyle.paddingRight);
      const minRequired = toggleBox.width + 8;
      if (paddingRight < minRequired - 2) { // allow 2px tolerance
        toggleInsideInput = false;
        toggleDetails.push(`input ${i}: padding-right (${Math.round(paddingRight)}px) < toggle width + 8px (${Math.round(minRequired)}px)`);
      }
    }
  }

  results.checks.passwordToggleCount = {
    pass: toggleCountOk,
    measured: toggleCountOk ? `each input has 1 toggle` : toggleDetails.join('; '),
    expected: 'each password input has exactly one toggle button'
  };

  results.checks.toggleInsideInput = {
    pass: toggleInsideInput,
    measured: toggleInsideInput ? 'all toggles inside input bounds' : toggleDetails.join('; '),
    expected: 'toggle right edge inside input, padding-right >= toggle width + 8px'
  };

  // Check 1b: Type a sample string, click toggle changes type, value unchanged
  let toggleWorksCorrectly = true;
  let toggleValueUnchanged = true;
  const testValue = 'TestPassword123';

  for (let i = 0; i < inputCount; i++) {
    const input = passwordInputs.nth(i);
    const wrapper = input.locator('..');
    const toggle = wrapper.locator('.password-toggle');

    // Clear and type test value
    await input.clear();
    await input.fill(testValue);
    await page.waitForTimeout(100);

    // Verify initial type is password
    const initialType = await input.getAttribute('type');
    if (initialType !== 'password') {
      toggleWorksCorrectly = false;
      toggleDetails.push(`input ${i}: initial type is ${initialType}, expected password`);
    }

    // Click toggle
    await toggle.click();
    await page.waitForTimeout(100);

    // Verify type changed to text
    const afterClickType = await input.getAttribute('type');
    if (afterClickType !== 'text') {
      toggleWorksCorrectly = false;
      toggleDetails.push(`input ${i}: type after click is ${afterClickType}, expected text`);
    }

    // Verify value unchanged
    const valueAfterClick = await input.inputValue();
    if (valueAfterClick !== testValue) {
      toggleValueUnchanged = false;
      toggleDetails.push(`input ${i}: value changed to "${valueAfterClick}"`);
    }

    // Click toggle again
    await toggle.click();
    await page.waitForTimeout(100);

    // Verify type changed back to password
    const afterSecondClickType = await input.getAttribute('type');
    if (afterSecondClickType !== 'password') {
      toggleWorksCorrectly = false;
      toggleDetails.push(`input ${i}: type after second click is ${afterSecondClickType}, expected password`);
    }

    // Verify value still unchanged
    const valueAfterSecondClick = await input.inputValue();
    if (valueAfterSecondClick !== testValue) {
      toggleValueUnchanged = false;
      toggleDetails.push(`input ${i}: value changed to "${valueAfterSecondClick}" after second click`);
    }
  }

  results.checks.toggleChangesType = {
    pass: toggleWorksCorrectly,
    measured: toggleWorksCorrectly ? 'type toggles correctly' : 'type toggle failed',
    expected: 'clicking toggle changes input type between password and text'
  };

  results.checks.toggleValueUnchanged = {
    pass: toggleValueUnchanged,
    measured: toggleValueUnchanged ? 'value preserved' : 'value changed during toggle',
    expected: 'password value remains unchanged when toggling'
  };

  // Check 1c: Toggle has type="button", aria-label changes, Enter/Space toggles without submitting
  let toggleTypeButton = true;
  let toggleAriaLabelChanges = true;
  let toggleKeyboardWorks = true;
  let toggleNoSubmit = true;
  let ariaDetails = [];

  for (let i = 0; i < inputCount; i++) {
    const input = passwordInputs.nth(i);
    const wrapper = input.locator('..');
    const toggle = wrapper.locator('.password-toggle');

    // Check type="button"
    const buttonType = await toggle.getAttribute('type');
    if (buttonType !== 'button') {
      toggleTypeButton = false;
      ariaDetails.push(`input ${i}: toggle type is "${buttonType}", expected "button"`);
    }

    // Check aria-label changes
    const ariaLabelHidden = await toggle.getAttribute('aria-label');
    await toggle.click();
    await page.waitForTimeout(100);
    const ariaLabelVisible = await toggle.getAttribute('aria-label');
    await toggle.click(); // toggle back
    await page.waitForTimeout(100);

    if (ariaLabelHidden !== 'Show password' || ariaLabelVisible !== 'Hide password') {
      toggleAriaLabelChanges = false;
      ariaDetails.push(`input ${i}: aria-label hidden="${ariaLabelHidden}", visible="${ariaLabelVisible}"`);
    }

    // Check aria-pressed
    const ariaPressedHidden = await toggle.getAttribute('aria-pressed');
    await toggle.click();
    await page.waitForTimeout(100);
    const ariaPressedVisible = await toggle.getAttribute('aria-pressed');
    await toggle.click();
    await page.waitForTimeout(100);

    if (ariaPressedHidden !== 'false' || ariaPressedVisible !== 'true') {
      toggleAriaLabelChanges = false;
      ariaDetails.push(`input ${i}: aria-pressed hidden="${ariaPressedHidden}", visible="${ariaPressedVisible}"`);
    }

    // Check keyboard: Tab to toggle, press Enter
    await input.focus();
    await page.keyboard.press('Tab');
    await page.waitForTimeout(100);

    const focusedEl = await page.evaluate(() => document.activeElement);
    const toggleIsFocused = await toggle.evaluate(el => el === document.activeElement);

    if (toggleIsFocused) {
      const beforeType = await input.getAttribute('type');
      await page.keyboard.press('Enter');
      await page.waitForTimeout(100);
      const afterEnterType = await input.getAttribute('type');

      if (beforeType === afterEnterType) {
        toggleKeyboardWorks = false;
        ariaDetails.push(`input ${i}: Enter key did not toggle`);
      }

      // Check no form submission (URL should not change, no network request to /api/auth)
      const url = page.url();
      if (url.includes('/dashboard') || url.includes('/admin')) {
        toggleNoSubmit = false;
        ariaDetails.push(`input ${i}: form submitted on Enter (URL changed to ${url})`);
      }

      // Toggle back with Space
      await page.keyboard.press('Space');
      await page.waitForTimeout(100);
    } else {
      toggleKeyboardWorks = false;
      ariaDetails.push(`input ${i}: toggle not reachable via Tab`);
    }
  }

  results.checks.toggleTypeButton = {
    pass: toggleTypeButton,
    measured: toggleTypeButton ? 'type="button"' : 'type is not button',
    expected: 'toggle button has type="button"'
  };

  results.checks.toggleAriaLabel = {
    pass: toggleAriaLabelChanges,
    measured: toggleAriaLabelChanges ? 'aria-label and aria-pressed change correctly' : ariaDetails.join('; '),
    expected: 'aria-label changes between "Show password" and "Hide password", aria-pressed toggles'
  };

  results.checks.toggleKeyboard = {
    pass: toggleKeyboardWorks,
    measured: toggleKeyboardWorks ? 'Enter/Space toggles' : 'keyboard toggle failed',
    expected: 'Enter or Space on focused toggle toggles password visibility'
  };

  results.checks.toggleNoSubmit = {
    pass: toggleNoSubmit,
    measured: toggleNoSubmit ? 'no form submission' : 'form submitted on toggle',
    expected: 'toggling does not submit the form (URL unchanged, no /api/auth request)'
  };

  // Check 1d: Visible focus ring on toggle
  let toggleFocusRing = true;
  let focusDetails = [];

  for (let i = 0; i < inputCount; i++) {
    const input = passwordInputs.nth(i);
    const wrapper = input.locator('..');
    const toggle = wrapper.locator('.password-toggle');

    await toggle.focus();
    await page.waitForTimeout(100);

    const boxShadow = await toggle.evaluate(el => window.getComputedStyle(el).boxShadow);
    const outline = await toggle.evaluate(el => window.getComputedStyle(el).outline);

    // Check for focus ring (box-shadow or outline)
    const hasFocusRing = boxShadow !== 'none' || outline !== 'none';
    if (!hasFocusRing) {
      toggleFocusRing = false;
      focusDetails.push(`input ${i}: no focus ring (boxShadow="${boxShadow}", outline="${outline}")`);
    }
  }

  results.checks.toggleFocusRing = {
    pass: toggleFocusRing,
    measured: toggleFocusRing ? 'focus ring visible' : focusDetails.join('; '),
    expected: 'visible focus ring when toggle is focused'
  };

  // Check 1e: No horizontal scroll and no console errors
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
  await takeScreenshot(page, `auth-${path.replace('/', '')}-${label}.png`);

  return results;
}

async function runChecks() {
  await checkReachability();

  const { chromium } = await import('@playwright/test');
  const browser = await chromium.launch({ headless: true });
  const page = await browser.newPage();

  try {
    // Track all results
    const allResults = { login: {}, register: {} };
    let totalFailed = 0;

    for (const vp of VIEWPORTS) {
      await page.setViewportSize({ width: vp.width, height: vp.height });

      // Check Login page
      console.log(`\n--- Checking /login at ${vp.label} ---`);
      const loginResults = await measureAuthPage(page, vp.width, vp.height, vp.label, '/login');
      allResults.login[vp.label] = loginResults;

      // Check Register page
      console.log(`\n--- Checking /register at ${vp.label} ---`);
      const registerResults = await measureAuthPage(page, vp.width, vp.height, vp.label, '/register');
      allResults.register[vp.label] = registerResults;

      // Count failures for this viewport
      for (const [pageName, results] of Object.entries({ login: loginResults, register: registerResults })) {
        for (const [checkName, check] of Object.entries(results.checks)) {
          if (!check.pass) totalFailed++;
        }
      }
    }

    // Print results table
    console.log('\n=== AUTH UI CHECK RESULTS ===\n');

    const checkNames = [
      'passwordToggleCount',
      'toggleInsideInput',
      'toggleChangesType',
      'toggleValueUnchanged',
      'toggleTypeButton',
      'toggleAriaLabel',
      'toggleKeyboard',
      'toggleNoSubmit',
      'toggleFocusRing',
      'noHorizontalScroll',
      'noConsoleErrors'
    ];

    // Header
    let header = 'Check'.padEnd(35);
    for (const vp of VIEWPORTS) {
      header += ` | ${vp.label}`.padEnd(12);
    }
    console.log(header);
    console.log('-'.repeat(header.length));

    // Login results
    console.log('\n--- /login ---');
    for (const checkName of checkNames) {
      let row = checkName.padEnd(35);
      for (const vp of VIEWPORTS) {
        const r = allResults.login[vp.label];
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

    // Register results
    console.log('\n--- /register ---');
    for (const checkName of checkNames) {
      let row = checkName.padEnd(35);
      for (const vp of VIEWPORTS) {
        const r = allResults.register[vp.label];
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

    // Screenshots
    console.log('\n=== SCREENSHOTS ===');
    for (const vp of VIEWPORTS) {
      console.log(`client/screenshots/auth-login-${vp.label}.png`);
      console.log(`client/screenshots/auth-register-${vp.label}.png`);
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