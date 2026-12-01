import { test, expect } from '@playwright/test';
import fs from 'fs';
import path from 'path';

const ADMIN_EMAIL = 'aditya@test.com';
const ADMIN_PASSWORD = 'Test@1234';
const STUDENT_EMAIL = 'student1@test.com';
const STUDENT_PASSWORD = 'Test@1234';
const API_BASE = 'http://localhost:5000/api';
const FRONTEND_BASE = 'http://localhost:5173';

const VIEWPORTS = [
  { width: 1440, height: 900, label: '1440px' },
  { width: 1024, height: 900, label: '1024px' },
  { width: 768, height: 900, label: '768px' },
  { width: 375, height: 900, label: '375px' },
];

const SCREENSHOT_DIR = path.join(process.cwd(), 'screenshots');

async function loginAndGetToken(email, password) {
  const response = await fetch(`${API_BASE}/auth/login`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ email, password })
  });
  const data = await response.json();
  return data.token;
}

async function getTestWithQuestions(token) {
  const response = await fetch(`${API_BASE}/tests`, {
    headers: { 'Authorization': `Bearer ${token}` }
  });
  const data = await response.json();
  const tests = data.tests || [];
  // Find a test that has questions
  for (const test of tests) {
    const qRes = await fetch(`${API_BASE}/tests/${test.test_id}`, {
      headers: { 'Authorization': `Bearer ${token}` }
    });
    const qData = await qRes.json();
    if (qData.questions && qData.questions.length > 0) {
      return test.test_id;
    }
  }
  return tests[0]?.test_id || null;
}

async function setAuthInBrowser(page, token, role) {
  await page.addInitScript((args) => {
    localStorage.setItem('token', args.token);
    localStorage.setItem('user', JSON.stringify({
      user_id: args.role === 'admin' ? 1 : 5,
      name: args.role === 'admin' ? 'Admin User' : 'Student One',
      email: args.role === 'admin' ? 'aditya@test.com' : 'student1@test.com',
      role: args.role
    }));
  }, { token, role });
}

async function waitForPageLoad(page, selector) {
  try {
    await page.waitForSelector(selector, { timeout: 30000 });
    await page.waitForLoadState('networkidle');
    // Wait for React to render (Navbar reads localStorage on mount)
    await page.waitForTimeout(2000);
  } catch (e) {
    const content = await page.content();
    console.log(`[DEBUG] Page content length: ${content.length}`);
    console.log(`[DEBUG] Selector "${selector}" not found. First 500 chars:`);
    console.log(content.substring(0, 500));
    throw e;
  }
}

async function takeScreenshot(page, name) {
  if (!fs.existsSync(SCREENSHOT_DIR)) {
    fs.mkdirSync(SCREENSHOT_DIR, { recursive: true });
  }
  await page.screenshot({ path: path.join(SCREENSHOT_DIR, name), fullPage: true });
}

function approxEqual(a, b, tolerance = 2) {
  return Math.abs(a - b) <= tolerance;
}

async function measureAdminDashboard(page, viewportWidth, viewportHeight, label, baselineDashboard) {
  const results = { label, viewportWidth, page: 'admin-dashboard', checks: {} };

  // Current legacy structure uses .dashboard-container (not .container)
  const container = page.locator('.container').first();
  const navbar = page.locator('nav').first();
  const adminDashboard = page.locator('.admin-dashboard');
  const createTestForm = page.locator('.create-test-form');
  const formGroups = page.locator('.form-group');
  const testsTable = page.locator('.tests-table');
  const tableRows = page.locator('.tests-table tbody tr');

  
  // 1. No horizontal scrollbar
  const scrollWidth = await page.evaluate(() => document.documentElement.scrollWidth);
  const clientWidth = await page.evaluate(() => document.documentElement.clientWidth);
  results.checks.noHorizontalScroll = {
    pass: scrollWidth <= clientWidth + 1,
    measured: scrollWidth,
    expected: `<= ${clientWidth}`
  };

  // 2. Dashboard container (legacy) - centered, max-width ~900px
  const containerBox = await container.boundingBox();
  // Check navbar existence first (admin pages don't have navbar yet)
  const navbarExists = await navbar.count() > 0;
  const navbarBox = navbarExists ? await navbar.boundingBox() : null;

  if (containerBox) {
    const leftSpace = containerBox.x;
    const rightSpace = viewportWidth - (containerBox.x + containerBox.width);
    const centered = approxEqual(leftSpace, rightSpace, 2);

    results.checks.containerCentered = {
      pass: centered,
      measured: `left=${Math.round(leftSpace)}, right=${Math.round(rightSpace)}`,
      expected: 'left ≈ right (within 2px)'
    };

    // Legacy container should be ~900px max-width
    results.checks.legacyContainerWidth = {
      pass: containerBox.width >= 880 && containerBox.width <= 920,
      measured: `width=${Math.round(containerBox.width)}`,
      expected: '~900px (legacy)'
    };
  }

  // Navbar full width - admin pages currently DON'T have navbar (will be added in redesign)
  if (navbarExists && navbarBox) {
    results.checks.navbarFullWidth = {
      pass: navbarBox.width >= viewportWidth - 1,
      measured: navbarBox.width,
      expected: `${viewportWidth} (expected after redesign adds navbar)`
    };
  } else {
    results.checks.navbarFullWidth = {
      pass: false,
      measured: 'navbar not present',
      expected: 'navbar to be added in redesign'
    };
  }

  // 3. Create Test form layout (3-col desktop / 1-col mobile)
  const formGroupCount = await formGroups.count();
  let formLayoutPass = true;
  let formLayoutDetails = '';

  if (formGroupCount >= 3) {
    const groupBoxes = [];
    for (let i = 0; i < 3; i++) {
      const box = await formGroups.nth(i).boundingBox();
      groupBoxes.push(box);
    }

    if (viewportWidth >= 1024) {
      // All same top (within 2px) - single row
      const tops = groupBoxes.map(b => b?.y).filter(v => v !== undefined);
      const sameTop = tops.every(t => approxEqual(t, tops[0], 2));
      formLayoutPass = sameTop;
      formLayoutDetails = `3-col desktop: tops ${tops.map(Math.round).join(', ')}, sameTop: ${sameTop}`;
    } else {
      // Stacked vertically - each below the previous
      const tops = groupBoxes.map(b => b?.y).filter(v => v !== undefined);
      const stacked = tops.every((t, i) => i === 0 || t > tops[i - 1]);
      formLayoutPass = stacked;
      formLayoutDetails = `1-col mobile: tops ${tops.map(Math.round).join(', ')}, stacked: ${stacked}`;
    }
  } else {
    formLayoutPass = false;
    formLayoutDetails = `only ${formGroupCount} form groups found`;
  }

  results.checks.createTestFormLayout = {
    pass: formLayoutPass,
    measured: formLayoutDetails,
    expected: viewportWidth >= 1024 ? '3 columns in one row' : '1 column stacked'
  };

  // 4. Tests table - subject column exists, 2 action buttons per row
  const rowCount = await tableRows.count();
  let tableChecksPass = true;
  let tableDetails = '';

  if (rowCount > 0) {
    const firstRow = tableRows.first();
    const cells = firstRow.locator('td');
    const cellCount = await cells.count();
    const actionButtons = firstRow.locator('.btn-link, .btn-danger');
    const buttonCount = await actionButtons.count();

    const hasSubjectColumn = cellCount >= 3; // Title, Subject, Duration, Actions
    const hasTwoActions = buttonCount >= 2;

    tableChecksPass = hasSubjectColumn && hasTwoActions;
    tableDetails = `rows=${rowCount}, cells=${cellCount}, actionButtons=${buttonCount}, hasSubject=${hasSubjectColumn}, hasTwoActions=${hasTwoActions}`;
  } else {
    tableChecksPass = true; // No tests yet is OK
    tableDetails = 'no tests yet';
  }

  results.checks.testsTableStructure = {
    pass: tableChecksPass,
    measured: tableDetails,
    expected: 'subject column present, 2 action buttons per row'
  };

  return { results, containerBox };
}

async function measureManageQuestions(page, viewportWidth, viewportHeight, label, baselineDashboard) {
  const results = { label, viewportWidth, page: 'manage-questions', checks: {} };

  // Current legacy structure uses .dashboard-container (not .container)
  const container = page.locator('.container').first();
  const navbar = page.locator('nav').first();
  const backLink = page.locator('.back-link, a.btn-link').first();
  const testTitle = page.locator('h2').first();
  const subjectBadge = page.locator('.badge').first();
  const questionForm = page.locator('.question-form');
  const optionInputs = page.locator('#opt_a, #opt_b, #opt_c, #opt_d');
  const questionsList = page.locator('.questions-list');
  const questionCards = page.locator('.question-card');
  const correctOptions = page.locator('.option-item.correct');
  const editButtons = page.locator('.question-actions .btn-link');
  const deleteButtons = page.locator('.question-actions .btn-danger');

  // 1. No horizontal scrollbar
  const scrollWidth = await page.evaluate(() => document.documentElement.scrollWidth);
  const clientWidth = await page.evaluate(() => document.documentElement.clientWidth);
  results.checks.noHorizontalScroll = {
    pass: scrollWidth <= clientWidth + 1,
    measured: scrollWidth,
    expected: `<= ${clientWidth}`
  };

  // 2. Dashboard container (legacy) - centered, max-width ~900px
  const containerBox = await container.boundingBox();
  // Check navbar existence first (admin pages don't have navbar yet)
  const navbarExists = await navbar.count() > 0;
  const navbarBox = navbarExists ? await navbar.boundingBox() : null;

  if (containerBox) {
    const leftSpace = containerBox.x;
    const rightSpace = viewportWidth - (containerBox.x + containerBox.width);
    const centered = approxEqual(leftSpace, rightSpace, 2);

    results.checks.containerCentered = {
      pass: centered,
      measured: `left=${Math.round(leftSpace)}, right=${Math.round(rightSpace)}`,
      expected: 'left ≈ right (within 2px)'
    };

    // Legacy container should be ~900px max-width
    results.checks.legacyContainerWidth = {
      pass: containerBox.width >= 880 && containerBox.width <= 920,
      measured: `width=${Math.round(containerBox.width)}`,
      expected: '~900px (legacy)'
    };
  }

  // Navbar full width - admin pages currently DON'T have navbar (will be added in redesign)
  if (navbarExists && navbarBox) {
    results.checks.navbarFullWidth = {
      pass: navbarBox.width >= viewportWidth - 1,
      measured: navbarBox.width,
      expected: `${viewportWidth} (expected after redesign adds navbar)`
    };
  } else {
    results.checks.navbarFullWidth = {
      pass: false,
      measured: 'navbar not present',
      expected: 'navbar to be added in redesign'
    };
  }

  // 3. Back link with ← arrow
  const backLinkCount = await backLink.count();
  let backLinkPass = false;
  let backLinkDetails = '';

  if (backLinkCount > 0) {
    const backLinkText = await backLink.textContent();
    const backLinkBox = await backLink.boundingBox();
    backLinkPass = backLinkText && backLinkText.includes('←');
    backLinkDetails = `found: "${backLinkText?.trim()}", hasArrow: ${backLinkPass}`;
  } else {
    backLinkDetails = 'no back link found';
  }

  results.checks.backLinkWithArrow = {
    pass: backLinkPass,
    measured: backLinkDetails,
    expected: 'back link with ← arrow'
  };

  // 4. Test title + subject badge + duration
  const titleCount = await testTitle.count();
  const subjectCount = await subjectBadge.count();
  let titleSubjectPass = false;
  let titleSubjectDetails = '';

  if (titleCount > 0 && subjectCount > 0) {
    const titleText = await testTitle.textContent();
    const subjectText = await subjectBadge.textContent();
    titleSubjectPass = true;
    titleSubjectDetails = `title: "${titleText?.trim()}", subject: "${subjectText?.trim()}"`;
  } else {
    titleSubjectDetails = `titleCount=${titleCount}, subjectCount=${subjectCount}`;
  }

  results.checks.testTitleSubjectBadge = {
    pass: titleSubjectPass,
    measured: titleSubjectDetails,
    expected: 'test title, subject badge visible'
  };

  // 5. Add Question form - 2x2 options grid with letter circles
  // Check if opt_a, opt_b, opt_c, opt_d inputs exist and their layout
  const optCount = await optionInputs.count();
  let optionsLayoutPass = true;
  let optionsLayoutDetails = '';

  if (optCount === 4) {
    const optBoxes = [];
    for (let i = 0; i < 4; i++) {
      const box = await optionInputs.nth(i).boundingBox();
      optBoxes.push(box);
    }

    if (viewportWidth >= 1024) {
      // 2x2 grid: two rows, two columns
      const tops = optBoxes.map(b => b?.y).filter(v => v !== undefined);
      const lefts = optBoxes.map(b => b?.x).filter(v => v !== undefined);
      const uniqueTops = [...new Set(tops.map(Math.round))];
      const uniqueLefts = [...new Set(lefts.map(Math.round))];

      optionsLayoutPass = uniqueTops.length === 2 && uniqueLefts.length === 2;
      optionsLayoutDetails = `2x2 grid: unique tops=${uniqueTops.length}, unique lefts=${uniqueLefts.length}`;
    } else {
      // Stacked vertically
      const tops = optBoxes.map(b => b?.y).filter(v => v !== undefined);
      const stacked = tops.every((t, i) => i === 0 || t > tops[i - 1]);
      optionsLayoutPass = stacked;
      optionsLayoutDetails = `1-col mobile: tops ${tops.map(Math.round).join(', ')}, stacked: ${stacked}`;
    }
  } else {
    optionsLayoutPass = false;
    optionsLayoutDetails = `only ${optCount} option inputs found`;
  }

  results.checks.addQuestionFormOptionsLayout = {
    pass: optionsLayoutPass,
    measured: optionsLayoutDetails,
    expected: viewportWidth >= 1024 ? '2x2 grid' : '1 column stacked'
  };

  // 6. Questions list - numbered 1..N, correct option highlighted, edit/delete buttons
  const qCardCount = await questionCards.count();
  let questionsListPass = true;
  let questionsListDetails = '';

  if (qCardCount > 0) {
    const firstCard = questionCards.first();
    const qNumber = firstCard.locator('.question-number');
    const qNumberText = await qNumber.textContent();
    const correctCount = await correctOptions.count();
    const editCount = await editButtons.count();
    const deleteCount = await deleteButtons.count();

    const hasNumbering = qNumberText && qNumberText.includes('Q');
    const hasCorrectHighlight = correctCount >= qCardCount; // at least one per card
    const hasEditDelete = editCount >= qCardCount && deleteCount >= qCardCount;

    questionsListPass = hasNumbering && hasCorrectHighlight && hasEditDelete;
    questionsListDetails = `cards=${qCardCount}, numbering=${hasNumbering}("${qNumberText?.trim()}"), correctHighlight=${hasCorrectHighlight}(${correctCount}), edit=${editCount}, delete=${deleteCount}`;
  } else {
    questionsListPass = true; // No questions yet is OK
    questionsListDetails = 'no questions yet';
  }

  results.checks.questionsListStructure = {
    pass: questionsListPass,
    measured: questionsListDetails,
    expected: 'numbered Q1..N, correct highlighted, edit+delete per question'
  };

  return { results, containerBox };
}

async function measureDashboard(page, viewportWidth, viewportHeight) {
  const container = page.locator('.container').first();
  const navbar = page.locator('nav').first();
  const statCards = page.locator('.stat-card');
  const dashboardPage = page.locator('.dashboard-page');

  await dashboardPage.waitFor({ state: 'visible', timeout: 10000 });

  const containerBox = await container.boundingBox();
  const navbarBox = await navbar.boundingBox();
  const cardCount = await statCards.count();

  const dashData = { containerBox, navbarBox, statCardCount: cardCount };

  const scrollWidth = await page.evaluate(() => document.documentElement.scrollWidth);
  const clientWidth = await page.evaluate(() => document.documentElement.clientWidth);

  dashData.noHorizontalScroll = scrollWidth <= clientWidth + 1;
  dashData.scrollWidth = scrollWidth;
  dashData.clientWidth = clientWidth;

  return dashData;
}

async function runChecks() {
  const studentToken = await loginAndGetToken(STUDENT_EMAIL, STUDENT_PASSWORD);
  const adminToken = await loginAndGetToken(ADMIN_EMAIL, ADMIN_PASSWORD);
  const testId = await getTestWithQuestions(adminToken);

  if (!testId) {
    console.error('No test with questions found');
    process.exit(1);
  }

  console.log(`Using test ID: ${testId}`);

  const { chromium } = await import('@playwright/test');
  const browser = await chromium.launch({ headless: true });
  const page = await browser.newPage();

  const allResults = { adminDashboard: {}, manageQuestions: {}, dashboard: {} };
  const dashboardBaselines = {};
  let totalFailed = 0;

  for (const vp of VIEWPORTS) {
    await page.setViewportSize({ width: vp.width, height: vp.height });

    // Measure Dashboard first (baseline) - use STUDENT
    await setAuthInBrowser(page, studentToken, 'student');
    await page.goto(`${FRONTEND_BASE}/dashboard`);
    await waitForPageLoad(page, '.dashboard-page');

    const dashData = await measureDashboard(page, vp.width, vp.height);
    dashboardBaselines[vp.label] = dashData;
    allResults.dashboard[vp.label] = dashData;

    await takeScreenshot(page, `dashboard-${vp.label}.png`);

    // Measure Admin Dashboard - use ADMIN
    await setAuthInBrowser(page, adminToken, 'admin');
    await page.goto(`${FRONTEND_BASE}/admin`);
    await waitForPageLoad(page, '.admin-dashboard-page'); // New design uses .admin-dashboard-page

    const { results: adminResults, containerBox: adminContainerBox } = await measureAdminDashboard(page, vp.width, vp.height, vp.label, dashData);
    allResults.adminDashboard[vp.label] = adminResults;

    await takeScreenshot(page, `admin-dashboard-${vp.label}.png`);

    // Measure Manage Questions - use ADMIN
    await setAuthInBrowser(page, adminToken, 'admin');
    await page.goto(`${FRONTEND_BASE}/admin/tests/${testId}`);
    await waitForPageLoad(page, '.manage-questions-page');

    const { results: manageResults } = await measureManageQuestions(page, vp.width, vp.height, vp.label, dashData);
    allResults.manageQuestions[vp.label] = manageResults;

    await takeScreenshot(page, `manage-questions-${vp.label}.png`);

    // Count failures
    for (const [checkName, check] of Object.entries(adminResults.checks)) {
      if (!check.pass) totalFailed++;
    }
    for (const [checkName, check] of Object.entries(manageResults.checks)) {
      if (!check.pass) totalFailed++;
    }
  }

  await browser.close();

  // Print results table
  console.log('\n=== ADMIN LAYOUT CHECK RESULTS ===\n');

  const checkNames = [
    'noHorizontalScroll',
    'containerCentered',
    'containerMatchesDashboard',
    'navbarFullWidth',
    'createTestFormLayout',
    'testsTableStructure',
    'backLinkWithArrow',
    'testTitleSubjectBadge',
    'addQuestionFormOptionsLayout',
    'questionsListStructure'
  ];

  // Header
  let header = 'Check'.padEnd(35);
  for (const vp of VIEWPORTS) {
    header += ` | ${vp.label}`.padEnd(12);
  }
  console.log(header);
  console.log('-'.repeat(header.length));

  for (const checkName of checkNames) {
    let row = checkName.padEnd(35);
    for (const vp of VIEWPORTS) {
      let check = null;
      // Check in admin dashboard results
      if (allResults.adminDashboard[vp.label]?.checks?.[checkName]) {
        check = allResults.adminDashboard[vp.label].checks[checkName];
      }
      // Check in manage questions results
      else if (allResults.manageQuestions[vp.label]?.checks?.[checkName]) {
        check = allResults.manageQuestions[vp.label].checks[checkName];
      }
      // Check in dashboard baseline
      else if (allResults.dashboard[vp.label] && checkName === 'noHorizontalScroll') {
        check = { pass: allResults.dashboard[vp.label].noHorizontalScroll, measured: `${allResults.dashboard[vp.label].scrollWidth}/${allResults.dashboard[vp.label].clientWidth}` };
      }

      if (check) {
        const status = check.pass ? 'PASS' : 'FAIL';
        row += ` | ${status}`.padEnd(12);
      } else {
        row += ` | N/A`.padEnd(12);
      }
    }
    console.log(row);
  }

  // Dashboard baseline measurements
  console.log('\n=== DASHBOARD BASELINE (for check 3) ===');
  for (const vp of VIEWPORTS) {
    const d = dashboardBaselines[vp.label];
    console.log(`${vp.label}: container width=${Math.round(d.containerBox?.width || 0)}, container x=${Math.round(d.containerBox?.x || 0)}, stat cards=${d.statCardCount}, scrollWidth=${d.scrollWidth}, clientWidth=${d.clientWidth}`);
  }

  // Screenshots
  console.log('\n=== SCREENSHOTS ===');
  for (const vp of VIEWPORTS) {
    console.log(`client/screenshots/admin-dashboard-${vp.label}.png`);
    console.log(`client/screenshots/manage-questions-${vp.label}.png`);
  }

  if (totalFailed > 0) {
    console.log(`\n❌ ${totalFailed} check(s) FAILED`);
    process.exit(1);
  } else {
    console.log('\n✅ ALL CHECKS PASSED');
    process.exit(0);
  }
}

runChecks().catch(err => {
  console.error('Error:', err);
  process.exit(1);
});