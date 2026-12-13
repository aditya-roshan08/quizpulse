import { test, expect } from '@playwright/test';
import {
  API_BASE,
  FRONTEND_BASE,
  VIEWPORTS,
  SCREENSHOT_DIR,
  CREDENTIALS,
  checkReachability,
  loginAndGetToken,
  getTestWithQuestions,
  setAuthInBrowser,
  waitForPageLoad,
  takeScreenshot,
  approxEqual,
  getLuminance,
  contrastRatio,
  measureDashboard,
  apiFetch
} from './config.mjs';

// Legacy alias for backward compat
const apiRequest = apiFetch;

async function measureAdminDashboard(page, viewportWidth, viewportHeight, label, baselineDashboard) {
  const results = { label, viewportWidth, page: 'admin-dashboard', checks: {} };

  const container = page.locator('.container').first();
  const navbar = page.locator('nav').first();
  const createTestForm = page.locator('.create-test-form');
  const formGroups = page.locator('.form-group');
  const testsTable = page.locator('.table');
  const tableRows = page.locator('.table tbody tr');

  // 1. No horizontal scrollbar
  const scrollWidth = await page.evaluate(() => document.documentElement.scrollWidth);
  const clientWidth = await page.evaluate(() => document.documentElement.clientWidth);
  results.checks.noHorizontalScroll = {
    pass: scrollWidth <= clientWidth + 1,
    measured: scrollWidth,
    expected: `<= ${clientWidth}`
  };

  // 2. Dashboard container centered, max-width ~1100px (matches student dashboard)
  const containerBox = await container.boundingBox();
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

    // Container width should be ~1100px max (or viewport width if smaller)
    const expectedMax = Math.min(1100, viewportWidth);
    const widthOk = containerBox.width >= expectedMax - 20 && containerBox.width <= expectedMax + 1;
    results.checks.containerWidth = {
      pass: widthOk,
      measured: `width=${Math.round(containerBox.width)}`,
      expected: `~${expectedMax}px`
    };
  }

  // 3. containerMatchesDashboard: compare container width and left offset with student Dashboard
  // Only at 1440 and 1024; mark 768 and 375 as N/A with reason
  if (baselineDashboard && baselineDashboard.containerBox) {
    if (viewportWidth >= 1024) {
      const adminBox = containerBox;
      const studentBox = baselineDashboard.containerBox;
      const widthMatch = approxEqual(adminBox.width, studentBox.width, 2);
      const leftMatch = approxEqual(adminBox.x, studentBox.x, 2);
      results.checks.containerMatchesDashboard = {
        pass: widthMatch && leftMatch,
        measured: `admin: width=${Math.round(adminBox.width)}, x=${Math.round(adminBox.x)}; student: width=${Math.round(studentBox.width)}, x=${Math.round(studentBox.x)}`,
        expected: 'width and left offset match student dashboard (within 2px)'
      };
    } else {
      results.checks.containerMatchesDashboard = {
        pass: true, // N/A treated as pass for summary
        measured: 'N/A',
        expected: 'N/A at <1024px (mobile layout differs)'
      };
    }
  } else {
    results.checks.containerMatchesDashboard = {
      pass: true,
      measured: 'N/A',
      expected: 'N/A (no baseline)'
    };
  }

  // Navbar full width
  if (navbarExists && navbarBox) {
    results.checks.navbarFullWidth = {
      pass: navbarBox.width >= viewportWidth - 1,
      measured: navbarBox.width,
      expected: `${viewportWidth}`
    };
  } else {
    results.checks.navbarFullWidth = {
      pass: false,
      measured: 'navbar not present',
      expected: 'navbar to be added in redesign'
    };
  }

  // 4. Create Test form layout (3-col desktop / 1-col mobile)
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

  // 5. Tests table - subject column exists, 2 action buttons per row (Manage Questions + Delete)
  const rowCount = await tableRows.count();
  let tableChecksPass = true;
  let tableDetails = '';

  if (rowCount > 0) {
    const firstRow = tableRows.first();
    const cells = firstRow.locator('td');
    const cellCount = await cells.count();
    const actionButtons = firstRow.locator('td:last-child .btn');
    const buttonCount = await actionButtons.count();

    const hasSubjectColumn = cellCount >= 4; // Title, Subject, Duration, Actions
    const hasTwoActions = buttonCount >= 2;

    // Check buttons are on same line, same height, not overlapping
    let buttonsSameLine = true;
    let buttonsSameHeight = true;
    let buttonsNotOverlapping = true;
    if (buttonCount >= 2) {
      const btn1 = actionButtons.nth(0);
      const btn2 = actionButtons.nth(1);
      const box1 = await btn1.boundingBox();
      const box2 = await btn2.boundingBox();
      if (box1 && box2) {
        buttonsSameLine = approxEqual(box1.y, box2.y, 2);
        buttonsSameHeight = approxEqual(box1.height, box2.height, 2);
        buttonsNotOverlapping = (box1.x + box1.width) <= box2.x + 1; // no overlap, small gap ok
      }
    }

    tableChecksPass = hasSubjectColumn && hasTwoActions && buttonsSameLine && buttonsSameHeight && buttonsNotOverlapping;
    tableDetails = `rows=${rowCount}, cells=${cellCount}, actionButtons=${buttonCount}, hasSubject=${hasSubjectColumn}, hasTwoActions=${hasTwoActions}, sameLine=${buttonsSameLine}, sameHeight=${buttonsSameHeight}, notOverlapping=${buttonsNotOverlapping}`;
  } else {
    tableChecksPass = true; // No tests yet is OK
    tableDetails = 'no tests yet';
  }

  results.checks.testsTableStructure = {
    pass: tableChecksPass,
    measured: tableDetails,
    expected: 'subject column present, 2 action buttons per row (same line, same height, no overlap)'
  };

  // 6. Card gap check: vertical distance between Create New Test card and Existing Tests card >= 16px
  const createTestCard = page.locator('section.card').nth(0);
  const existingTestsCard = page.locator('section.card').nth(1);
  const createTestCardBox = await createTestCard.boundingBox();
  const existingTestsCardBox = await existingTestsCard.boundingBox();
  let cardGapPass = true;
  let cardGapDetails = '';
  if (createTestCardBox && existingTestsCardBox) {
    const gap = existingTestsCardBox.y - (createTestCardBox.y + createTestCardBox.height);
    cardGapPass = gap >= 16;
    cardGapDetails = `gap=${Math.round(gap)}px`;
  } else {
    cardGapPass = false;
    cardGapDetails = 'cards not found';
  }
  results.checks.cardGap = {
    pass: cardGapPass,
    measured: cardGapDetails,
    expected: 'vertical gap between cards >= 16px'
  };

  // 7. Console errors check
  const consoleErrors = [];
  page.on('console', msg => {
    if (msg.type() === 'error') {
      consoleErrors.push(msg.text());
    }
  });
  // Trigger a re-render to catch any errors
  await page.waitForTimeout(500);
  results.checks.noConsoleErrors = {
    pass: consoleErrors.length === 0,
    measured: consoleErrors.length > 0 ? consoleErrors.join('; ') : 'none',
    expected: 'no console errors'
  };

  return { results, containerBox };
}

async function measureManageQuestions(page, viewportWidth, viewportHeight, label, baselineDashboard) {
  const results = { label, viewportWidth, page: 'manage-questions', checks: {} };

  const container = page.locator('.container').first();
  const navbar = page.locator('nav').first();
  const backLink = page.locator('.back-link, a.btn-link').first();
  const testTitle = page.locator('h2').first();
  const subjectBadge = page.locator('.badge').first();
  const optionInputs = page.locator('#opt_a, #opt_b, #opt_c, #opt_d');
  const questionsList = page.locator('.questions-list');
  const questionCards = page.locator('.question-card');
  const correctOptions = page.locator('.option-item.correct');
  const editButtons = page.locator('.question-actions .btn-link, .question-actions .btn-secondary');
  const deleteButtons = page.locator('.question-actions .btn-danger');

  // 1. No horizontal scrollbar
  const scrollWidth = await page.evaluate(() => document.documentElement.scrollWidth);
  const clientWidth = await page.evaluate(() => document.documentElement.clientWidth);
  results.checks.noHorizontalScroll = {
    pass: scrollWidth <= clientWidth + 1,
    measured: scrollWidth,
    expected: `<= ${clientWidth}`
  };

  // 2. Dashboard container centered, max-width ~1100px
  const containerBox = await container.boundingBox();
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

    const expectedMax = Math.min(1100, viewportWidth);
    const widthOk = containerBox.width >= expectedMax - 20 && containerBox.width <= expectedMax + 1;
    results.checks.containerWidth = {
      pass: widthOk,
      measured: `width=${Math.round(containerBox.width)}`,
      expected: `~${expectedMax}px`
    };
  }

  // 3. containerMatchesDashboard
  if (baselineDashboard && baselineDashboard.containerBox) {
    if (viewportWidth >= 1024) {
      const adminBox = containerBox;
      const studentBox = baselineDashboard.containerBox;
      const widthMatch = approxEqual(adminBox.width, studentBox.width, 2);
      const leftMatch = approxEqual(adminBox.x, studentBox.x, 2);
      results.checks.containerMatchesDashboard = {
        pass: widthMatch && leftMatch,
        measured: `admin: width=${Math.round(adminBox.width)}, x=${Math.round(adminBox.x)}; student: width=${Math.round(studentBox.width)}, x=${Math.round(studentBox.x)}`,
        expected: 'width and left offset match student dashboard (within 2px)'
      };
    } else {
      results.checks.containerMatchesDashboard = {
        pass: true,
        measured: 'N/A',
        expected: 'N/A at <1024px (mobile layout differs)'
      };
    }
  } else {
    results.checks.containerMatchesDashboard = {
      pass: true,
      measured: 'N/A',
      expected: 'N/A (no baseline)'
    };
  }

  // Navbar full width
  if (navbarExists && navbarBox) {
    results.checks.navbarFullWidth = {
      pass: navbarBox.width >= viewportWidth - 1,
      measured: navbarBox.width,
      expected: `${viewportWidth}`
    };
  } else {
    results.checks.navbarFullWidth = {
      pass: false,
      measured: 'navbar not present',
      expected: 'navbar to be added in redesign'
    };
  }

  // 4. Back link with ← arrow
  const backLinkCount = await backLink.count();
  let backLinkPass = false;
  let backLinkDetails = '';

  if (backLinkCount > 0) {
    const backLinkText = await backLink.textContent();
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

  // 5. Test title + subject badge + duration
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

  // 6. Add Question form - 2x2 options grid with letter circles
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
      const tops = optBoxes.map(b => b?.y).filter(v => v !== undefined);
      const lefts = optBoxes.map(b => b?.x).filter(v => v !== undefined);
      const uniqueTops = [...new Set(tops.map(Math.round))];
      const uniqueLefts = [...new Set(lefts.map(Math.round))];

      optionsLayoutPass = uniqueTops.length === 2 && uniqueLefts.length === 2;
      optionsLayoutDetails = `2x2 grid: unique tops=${uniqueTops.length}, unique lefts=${uniqueLefts.length}`;
    } else {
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

  // 7. Questions list - numbered 1..N by position
  const qCardCount = await questionCards.count();
  let numberingPass = true;
  let numberingDetails = '';

  if (qCardCount > 0) {
    const numberings = [];
    for (let i = 0; i < qCardCount; i++) {
      const card = questionCards.nth(i);
      const qNumber = card.locator('.question-number');
      const qNumberText = await qNumber.textContent();
      const expected = `Q${i + 1}`;
      numberings.push({ found: qNumberText?.trim(), expected });
    }
    numberingPass = numberings.every(n => n.found === n.expected);
    numberingDetails = numberings.map(n => `${n.found}==${n.expected}`).join(', ');
  } else {
    numberingDetails = 'no questions yet';
  }

  results.checks.questionNumbering = {
    pass: numberingPass,
    measured: numberingDetails,
    expected: 'questions numbered Q1..N by position'
  };

  // 8. Each question card has exactly one green correct option
  const correctCount = await correctOptions.count();
  let correctHighlightPass = true;
  let correctHighlightDetails = '';

  if (qCardCount > 0) {
    correctHighlightPass = correctCount === qCardCount;
    correctHighlightDetails = `cards=${qCardCount}, correctOptions=${correctCount}`;
  } else {
    correctHighlightDetails = 'no questions yet';
  }

  results.checks.correctOptionHighlight = {
    pass: correctHighlightPass,
    measured: correctHighlightDetails,
    expected: 'exactly one green correct option per question card'
  };

  // 9. Edit and Delete buttons inside card, same line, same height, not overlapping
  const editCount = await editButtons.count();
  const deleteCount = await deleteButtons.count();
  let editDeletePass = true;
  let editDeleteDetails = '';

  if (qCardCount > 0 && editCount >= qCardCount && deleteCount >= qCardCount) {
    // Check first card's buttons
    const firstCard = questionCards.first();
    const cardEditBtn = firstCard.locator('.question-actions .btn-link, .question-actions .btn-secondary').first();
    const cardDeleteBtn = firstCard.locator('.question-actions .btn-danger').first();
    const editBox = await cardEditBtn.boundingBox();
    const deleteBox = await cardDeleteBtn.boundingBox();
    const cardBox = await firstCard.boundingBox();

    let insideCard = false;
    let sameLine = false;
    let sameHeight = false;
    let notOverlapping = false;

    if (editBox && deleteBox && cardBox) {
      insideCard = editBox.x >= cardBox.x - 1 && (editBox.x + editBox.width) <= (cardBox.x + cardBox.width) + 1 &&
                   deleteBox.x >= cardBox.x - 1 && (deleteBox.x + deleteBox.width) <= (cardBox.x + cardBox.width) + 1;
      sameLine = approxEqual(editBox.y, deleteBox.y, 2);
      sameHeight = approxEqual(editBox.height, deleteBox.height, 2);
      notOverlapping = (editBox.x + editBox.width) <= deleteBox.x + 1;
    }

    editDeletePass = insideCard && sameLine && sameHeight && notOverlapping;
    editDeleteDetails = `editCount=${editCount}, deleteCount=${deleteCount}, insideCard=${insideCard}, sameLine=${sameLine}, sameHeight=${sameHeight}, notOverlapping=${notOverlapping}`;
  } else {
    editDeletePass = qCardCount === 0; // OK if no questions
    editDeleteDetails = `cards=${qCardCount}, edit=${editCount}, delete=${deleteCount}`;
  }

  results.checks.editDeleteButtons = {
    pass: editDeletePass,
    measured: editDeleteDetails,
    expected: 'Edit and Delete buttons inside card, same line, same height, no overlap'
  };

  // 10. Primary buttons and badges contrast >= 4.5:1
  // Check .btn-primary and .badge-primary contrast
  let contrastPass = true;
  let contrastDetails = '';

  // We'll check by evaluating computed styles
  const primaryBtn = page.locator('.btn-primary').first();
  const primaryBadge = page.locator('.badge-primary').first();

  if (await primaryBtn.count() > 0) {
    const btnStyles = await primaryBtn.evaluate(el => {
      const cs = getComputedStyle(el);
      return {
        bg: cs.backgroundColor,
        color: cs.color
      };
    });
    // Parse rgb values
    const parseRgb = (str) => {
      const match = str.match(/rgba?\((\d+),\s*(\d+),\s*(\d+)/);
      return match ? [parseInt(match[1]), parseInt(match[2]), parseInt(match[3])] : null;
    };
    const bgRgb = parseRgb(btnStyles.bg);
    const textRgb = parseRgb(btnStyles.color);
    if (bgRgb && textRgb) {
      const ratio = contrastRatio(bgRgb, textRgb);
      const btnPass = ratio >= 4.5;
      contrastPass = contrastPass && btnPass;
      contrastDetails += `btn-primary: ${ratio.toFixed(2)}:1 (${btnPass ? 'PASS' : 'FAIL'})`;
    }
  }

  if (await primaryBadge.count() > 0) {
    const badgeStyles = await primaryBadge.evaluate(el => {
      const cs = getComputedStyle(el);
      return {
        bg: cs.backgroundColor,
        color: cs.color
      };
    });
    const parseRgb = (str) => {
      const match = str.match(/rgba?\((\d+),\s*(\d+),\s*(\d+)/);
      return match ? [parseInt(match[1]), parseInt(match[2]), parseInt(match[3])] : null;
    };
    const bgRgb = parseRgb(badgeStyles.bg);
    const textRgb = parseRgb(badgeStyles.color);
    if (bgRgb && textRgb) {
      const ratio = contrastRatio(bgRgb, textRgb);
      const badgePass = ratio >= 4.5;
      contrastPass = contrastPass && badgePass;
      contrastDetails += ` ${contrastDetails ? '; ' : ''}badge-primary: ${ratio.toFixed(2)}:1 (${badgePass ? 'PASS' : 'FAIL'})`;
    }
  }

  if (!contrastDetails) {
    contrastDetails = 'no primary buttons/badges found';
  }

  results.checks.contrastRatio = {
    pass: contrastPass,
    measured: contrastDetails,
    expected: 'primary buttons and badges contrast >= 4.5:1'
  };

  // 11. Card gap checks on Manage Questions page: header -> Add Question card -> Questions List card
  const headerEl = page.locator('.manage-questions-header').first();
  const addQuestionCard = page.locator('section.card').nth(0);
  const questionsListCard = page.locator('section.card').nth(1);
  const headerBox = await headerEl.boundingBox();
  const addQuestionCardBox = await addQuestionCard.boundingBox();
  const questionsListCardBox = await questionsListCard.boundingBox();
  let cardGapPass = true;
  let cardGapDetails = '';
  if (headerBox && addQuestionCardBox && questionsListCardBox) {
    const gap1 = addQuestionCardBox.y - (headerBox.y + headerBox.height);
    const gap2 = questionsListCardBox.y - (addQuestionCardBox.y + addQuestionCardBox.height);
    cardGapPass = gap1 >= 16 && gap2 >= 16;
    cardGapDetails = `header->form gap=${Math.round(gap1)}px, form->list gap=${Math.round(gap2)}px`;
  } else {
    cardGapPass = false;
    cardGapDetails = `header=${!!headerBox}, formCard=${!!addQuestionCardBox}, listCard=${!!questionsListCardBox}`;
  }
  results.checks.cardGap = {
    pass: cardGapPass,
    measured: cardGapDetails,
    expected: 'vertical gaps between header, form card, and list card >= 16px'
  };

  // 12. Console errors check
  const consoleErrors = [];
  page.on('console', msg => {
    if (msg.type() === 'error') {
      consoleErrors.push(msg.text());
    }
  });
  await page.waitForTimeout(500);
  results.checks.noConsoleErrors = {
    pass: consoleErrors.length === 0,
    measured: consoleErrors.length > 0 ? consoleErrors.join('; ') : 'none',
    expected: 'no console errors'
  };

  return { results, containerBox };
}

async function runChecks() {
  await checkReachability();

  const studentToken = await loginAndGetToken(CREDENTIALS.student.email, CREDENTIALS.student.password);
  const adminToken = await loginAndGetToken(CREDENTIALS.admin.email, CREDENTIALS.admin.password);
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
    await waitForPageLoad(page, '.admin-dashboard-page');

    const { results: adminResults, containerBox: adminContainerBox } = await measureAdminDashboard(page, vp.width, vp.height, vp.label, dashData);
    allResults.adminDashboard[vp.label] = adminResults;

    await takeScreenshot(page, `admin-dashboard-${vp.label}.png`);

    // Measure Manage Questions - use ADMIN
    await page.goto(`${FRONTEND_BASE}/admin/tests/${testId}`);
    await waitForPageLoad(page, '.manage-questions-page');

    const { results: manageResults } = await measureManageQuestions(page, vp.width, vp.height, vp.label, dashData);
    allResults.manageQuestions[vp.label] = manageResults;

    await takeScreenshot(page, `manage-questions-${vp.label}.png`);

    // Count failures (only real FAILs, not N/A)
    for (const [checkName, check] of Object.entries(adminResults.checks)) {
      if (check.measured !== 'N/A' && !check.pass) totalFailed++;
    }
    for (const [checkName, check] of Object.entries(manageResults.checks)) {
      if (check.measured !== 'N/A' && !check.pass) totalFailed++;
    }
  }

  await browser.close();

  // Print results table
  console.log('\n=== ADMIN LAYOUT CHECK RESULTS ===\n');

  const checkNames = [
    'noHorizontalScroll',
    'containerCentered',
    'containerWidth',
    'containerMatchesDashboard',
    'navbarFullWidth',
    'createTestFormLayout',
    'testsTableStructure',
    'backLinkWithArrow',
    'testTitleSubjectBadge',
    'addQuestionFormOptionsLayout',
    'questionNumbering',
    'correctOptionHighlight',
    'editDeleteButtons',
    'contrastRatio',
    'cardGap',
    'noConsoleErrors'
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
        const isNA = check.measured === 'N/A';
        const status = isNA ? 'N/A' : (check.pass ? 'PASS' : 'FAIL');
        row += ` | ${status}`.padEnd(12);
      } else {
        row += ` | N/A`.padEnd(12);
      }
    }
    console.log(row);
  }

  // Dashboard baseline measurements
  console.log('\n=== DASHBOARD BASELINE (for containerMatchesDashboard) ===');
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
    process.exitCode = 1;
  } else {
    console.log('\n✅ ALL CHECKS PASSED');
    process.exitCode = 0;
  }
}

runChecks().catch(err => {
  console.error('Error:', err);
  process.exitCode = 1;
});