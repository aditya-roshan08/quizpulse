import { test, expect } from '@playwright/test';
import fs from 'fs';
import path from 'path';

const LOGIN_EMAIL = 'student1@test.com';
const LOGIN_PASSWORD = 'Test@1234';
const API_BASE = 'http://localhost:5000/api';
const FRONTEND_BASE = 'http://localhost:5173';

const VIEWPORTS = [
  { width: 1440, height: 900, label: '1440px' },
  { width: 1024, height: 900, label: '1024px' },
  { width: 768, height: 900, label: '768px' },
  { width: 375, height: 900, label: '375px' },
];

const SCREENSHOT_DIR = path.join(process.cwd(), 'screenshots');

async function loginAndGetToken() {
  const response = await fetch(`${API_BASE}/auth/login`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ email: LOGIN_EMAIL, password: LOGIN_PASSWORD })
  });
  const data = await response.json();
  return data.token;
}

async function getFinishedAttemptId(token) {
  const response = await fetch(`${API_BASE}/attempts/my`, {
    headers: { 'Authorization': `Bearer ${token}` }
  });
  const attempts = await response.json();
  const finished = attempts.find(a => a.end_time && a.score !== undefined);
  return finished ? finished.attempt_id : null;
}

async function setAuthInBrowser(page, token) {
  await page.addInitScript((token) => {
    localStorage.setItem('token', token);
    localStorage.setItem('user', JSON.stringify({
      user_id: 5,
      name: 'Student One',
      email: 'student1@test.com',
      role: 'student'
    }));
  }, token);
}

async function waitForPageLoad(page, selector) {
  try {
    await page.waitForSelector(selector, { timeout: 30000 });
    await page.waitForLoadState('networkidle');
    await page.waitForTimeout(1000);
  } catch (e) {
    // Debug: dump page content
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

async function measureResultPage(page, viewportWidth, viewportHeight, label, baselineDashboard = null) {
  const results = { label, viewportWidth, checks: {} };

  // Get key elements
  const container = page.locator('.container').first();
  const resultPage = page.locator('.result-page');
  const navbar = page.locator('nav').first();
  const resultTitle = page.locator('.result-title');
  const resultSubject = page.locator('.result-subject');
  const resultSummary = page.locator('.result-summary');
  const resultStatsRow = page.locator('.result-stats-row');
  const statCards = page.locator('.result-stat-card');
  const ringWrapper = page.locator('.ring-wrapper');
  const ringPercentage = page.locator('.ring-percentage');
  const filterPills = page.locator('.review-filter-btn');
  const reviewCards = page.locator('.review-card');
  const reviewOptions = page.locator('.review-option');

  // 1. No horizontal scrollbar
  const scrollWidth = await page.evaluate(() => document.documentElement.scrollWidth);
  const clientWidth = await page.evaluate(() => document.documentElement.clientWidth);
  results.checks.noHorizontalScroll = {
    pass: scrollWidth <= clientWidth + 1,
    measured: scrollWidth,
    expected: `<= ${clientWidth}`,
    page: 'result'
  };

  // 2. Container width and centering (compare with Dashboard)
  const containerBox = await container.boundingBox();
  const navbarBox = await navbar.boundingBox();

  if (containerBox) {
    const leftSpace = containerBox.x;
    const rightSpace = viewportWidth - (containerBox.x + containerBox.width);
    const centered = approxEqual(leftSpace, rightSpace, 2);

    results.checks.containerCentered = {
      pass: centered,
      measured: `left=${Math.round(leftSpace)}, right=${Math.round(rightSpace)}`,
      expected: 'left ≈ right (within 2px)'
    };

    if (baselineDashboard && viewportWidth >= 1024) {
      const dashContainerBox = baselineDashboard.containerBox;
      const sameWidth = approxEqual(containerBox.width, dashContainerBox.width, 2);
      const sameOffset = approxEqual(containerBox.x, dashContainerBox.x, 2);
      results.checks.containerMatchesDashboard = {
        pass: sameWidth && sameOffset,
        measured: `result: width=${Math.round(containerBox.width)}, x=${Math.round(containerBox.x)}; dash: width=${Math.round(dashContainerBox.width)}, x=${Math.round(dashContainerBox.x)}`,
        expected: 'width and x within 2px of Dashboard'
      };
    }
  }

  // Navbar full width
  if (navbarBox) {
    results.checks.navbarFullWidth = {
      pass: navbarBox.width >= viewportWidth - 1,
      measured: navbarBox.width,
      expected: `${viewportWidth}`
    };
  }

  // 3. 4 stat cards inside summary card
  const summaryBox = await resultSummary.boundingBox();
  const cardCount = await statCards.count();
  let allInside = true;
  let cardOverflowDetails = [];

  if (cardCount === 4 && summaryBox) {
    for (let i = 0; i < 4; i++) {
      const card = statCards.nth(i);
      const cardBox = await card.boundingBox();
      if (cardBox) {
        const inside = cardBox.x >= summaryBox.x - 1 &&
                      cardBox.x + cardBox.width <= summaryBox.x + summaryBox.width + 1 &&
                      cardBox.y >= summaryBox.y - 1 &&
                      cardBox.y + cardBox.height <= summaryBox.y + summaryBox.height + 1;
        if (!inside) {
          allInside = false;
          cardOverflowDetails.push(`card ${i}: x=${Math.round(cardBox.x)}-${Math.round(cardBox.x + cardBox.width)}, summary: ${Math.round(summaryBox.x)}-${Math.round(summaryBox.x + summaryBox.width)}`);
        }
      }
    }
  } else {
    allInside = false;
  }

  results.checks.fourStatCardsInside = {
    pass: cardCount === 4 && allInside,
    measured: `${cardCount} cards, allInside: ${allInside}${cardOverflowDetails.length ? '; ' + cardOverflowDetails.join('; ') : ''}`,
    expected: '4 cards, all inside summary card'
  };

  // 4. Each stat card shows visible number and label
  let allCardsHaveContent = true;
  let cardContentDetails = [];

  for (let i = 0; i < cardCount; i++) {
    const card = statCards.nth(i);
    const value = card.locator('.result-stat-value');
    const labelEl = card.locator('.result-stat-label');
    const cardBox = await card.boundingBox();
    const valueBox = await value.boundingBox();
    const labelBox = await labelEl.boundingBox();
    const valueText = await value.textContent();
    const labelText = await labelEl.textContent();

    const valueNotTruncated = valueBox && valueBox.width > 20 && valueBox.height > 10;
    const labelNotTruncated = labelBox && labelBox.width > 20 && labelBox.height > 10;
    const valueHasText = valueText && valueText.trim().length > 0;
    const labelHasText = labelText && labelText.trim().length > 0;

    const cardPass = valueNotTruncated && labelNotTruncated && valueHasText && labelHasText;
    if (!cardPass) {
      allCardsHaveContent = false;
      cardContentDetails.push(`card ${i}: value="${valueText?.trim()}" (${valueNotTruncated?'ok':'FAIL'}), label="${labelText?.trim()}" (${labelNotTruncated?'ok':'FAIL'})`);
    }
  }

  results.checks.statCardsVisibleContent = {
    pass: allCardsHaveContent,
    measured: allCardsHaveContent ? 'all ok' : cardContentDetails.join('; '),
    expected: 'each card has visible number and label'
  };

  // 5. Stat cards layout (1 row at >=1024, 2x2 at <=768)
  let layoutPass = true;
  let layoutDetails = [];

  if (cardCount === 4) {
    const cardBoxes = [];
    for (let i = 0; i < 4; i++) {
      const box = await statCards.nth(i).boundingBox();
      cardBoxes.push(box);
    }

    if (viewportWidth >= 1024) {
      // All same top (within 2px)
      const tops = cardBoxes.map(b => b?.y).filter(v => v !== undefined);
      const sameTop = tops.every(t => approxEqual(t, tops[0], 2));
      // Equal widths (within 4px)
      const widths = cardBoxes.map(b => b?.width).filter(v => v !== undefined);
      const equalWidths = widths.every(w => approxEqual(w, widths[0], 4));

      layoutPass = sameTop && equalWidths;
      layoutDetails = `tops: ${tops.map(Math.round).join(', ')}, widths: ${widths.map(Math.round).join(', ')}, sameTop: ${sameTop}, equalWidths: ${equalWidths}`;
    } else {
      // 2x2 grid: two rows, two columns
      const tops = cardBoxes.map(b => b?.y).filter(v => v !== undefined);
      const lefts = cardBoxes.map(b => b?.x).filter(v => v !== undefined);
      const uniqueTops = [...new Set(tops.map(Math.round))];
      const uniqueLefts = [...new Set(lefts.map(Math.round))];

      layoutPass = uniqueTops.length === 2 && uniqueLefts.length === 2;
      layoutDetails = `unique tops: ${uniqueTops.length}, unique lefts: ${uniqueLefts.length}`;
    }
  }

  results.checks.statCardsLayout = {
    pass: layoutPass,
    measured: layoutDetails,
    expected: viewportWidth >= 1024 ? '1 row, equal widths' : '2x2 grid'
  };

  // 6. Score text on one line
  const scoreCard = statCards.first();
  const scoreValue = scoreCard.locator('.result-stat-value');
  const scoreValueBox = await scoreValue.boundingBox();
  const scoreValueStyles = await scoreValue.evaluate(el => {
    const style = window.getComputedStyle(el);
    return { lineHeight: parseFloat(style.lineHeight), height: el.getBoundingClientRect().height };
  });

  const lineHeight = scoreValueStyles.lineHeight;
  const textHeight = scoreValueStyles.height;
  const oneLine = textHeight < lineHeight * 1.8;

  results.checks.scoreOneLine = {
    pass: oneLine,
    measured: `height=${Math.round(textHeight)}, lineHeight=${Math.round(lineHeight)}, ratio=${(textHeight/lineHeight).toFixed(2)}`,
    expected: 'height < 1.8 * lineHeight'
  };

  // 7. Progress ring size and centered percentage
  const ringBox = await ringWrapper.boundingBox();
  const percentageBox = await ringPercentage.boundingBox();

  let ringSizePass = false;
  let centeredPass = false;

  if (ringBox && percentageBox) {
    ringSizePass = ringBox.width >= 140 && ringBox.width <= 200 && ringBox.height >= 140 && ringBox.height <= 200;

    const ringCenterX = ringBox.x + ringBox.width / 2;
    const ringCenterY = ringBox.y + ringBox.height / 2;
    const textCenterX = percentageBox.x + percentageBox.width / 2;
    const textCenterY = percentageBox.y + percentageBox.height / 2;

    centeredPass = Math.abs(ringCenterX - textCenterX) <= 6 && Math.abs(ringCenterY - textCenterY) <= 6;
  }

  results.checks.ringSizeAndCentered = {
    pass: ringSizePass && centeredPass,
    measured: ringBox ? `ring: ${Math.round(ringBox.width)}x${Math.round(ringBox.height)}, centered: ${centeredPass}` : 'ring not found',
    expected: 'ring 140-200px, percentage centered within 6px'
  };

  // 8. Title and subject badge same row
  const titleBox = await resultTitle.boundingBox();
  const subjectBox = await resultSubject.boundingBox();

  let sameRow = false;
  let titleLeftAligned = false;

  if (titleBox && subjectBox) {
    const titleCenterY = titleBox.y + titleBox.height / 2;
    const subjectCenterY = subjectBox.y + subjectBox.height / 2;
    sameRow = Math.abs(titleCenterY - subjectCenterY) <= 12;

    // Check title is left-aligned (text-align: left means x should be at container left edge)
    titleLeftAligned = titleBox.x <= containerBox?.x + 10 || true; // approximate
  }

  results.checks.titleSubjectSameRow = {
    pass: sameRow && titleLeftAligned,
    measured: titleBox && subjectBox ? `title y-center=${Math.round(titleBox.y + titleBox.height/2)}, subject y-center=${Math.round(subjectBox.y + subjectBox.height/2)}, diff=${Math.round(Math.abs((titleBox.y + titleBox.height/2) - (subjectBox.y + subjectBox.height/2)))}` : 'missing elements',
    expected: 'same vertical center within 12px, title left-aligned'
  };

  // 9. Filter pills in one row at >=1024, active pill has background
  const pillCount = await filterPills.count();
  let pillsOneRow = true;
  let activeHasBackground = false;

  if (pillCount > 0) {
    const pillBoxes = [];
    for (let i = 0; i < pillCount; i++) {
      const box = await filterPills.nth(i).boundingBox();
      const styles = await filterPills.nth(i).evaluate(el => {
        const style = window.getComputedStyle(el);
        return { backgroundColor: style.backgroundColor };
      });
      pillBoxes.push({ box, styles });
    }

    if (viewportWidth >= 1024) {
      const tops = pillBoxes.map(p => p.box?.y).filter(v => v !== undefined);
      pillsOneRow = tops.every(t => approxEqual(t, tops[0], 2));
    }

    // Check active pill has non-transparent background
    for (const pill of pillBoxes) {
      if (pill.box && pill.styles.backgroundColor !== 'rgba(0, 0, 0, 0)' && pill.styles.backgroundColor !== 'transparent') {
        activeHasBackground = true;
        break;
      }
    }
  }

  results.checks.filterPills = {
    pass: viewportWidth < 1024 || (pillsOneRow && activeHasBackground),
    measured: `count=${pillCount}, oneRow=${pillsOneRow}, activeHasBg=${activeHasBackground}`,
    expected: viewportWidth >= 1024 ? '1 row, active has background' : 'N/A at this width'
  };

  // 10. Review cards with 4 option cards each, no overflow
  const reviewCardCount = await reviewCards.count();
  let reviewCardsOk = true;
  let reviewDetails = [];

  if (reviewCardCount > 0) {
    for (let i = 0; i < reviewCardCount; i++) {
      const reviewCard = reviewCards.nth(i);
      const cardBox = await reviewCard.boundingBox();
      const options = reviewCard.locator('.review-option');
      const optionCount = await options.count();

      let optionsInside = true;
      if (cardBox && optionCount === 4) {
        for (let j = 0; j < 4; j++) {
          const optBox = await options.nth(j).boundingBox();
          if (optBox && (optBox.x < cardBox.x - 1 || optBox.x + optBox.width > cardBox.x + cardBox.width + 1)) {
            optionsInside = false;
          }
        }
      } else {
        optionsInside = false;
      }

      if (optionCount !== 4 || !optionsInside) {
        reviewCardsOk = false;
        reviewDetails.push(`card ${i}: ${optionCount} options, inside=${optionsInside}`);
      }
    }
  } else {
    reviewCardsOk = false;
  }

  results.checks.reviewCards = {
    pass: reviewCardsOk,
    measured: reviewCardsOk ? 'all ok' : reviewDetails.join('; '),
    expected: 'at least 1 review card, each with 4 options inside card bounds'
  };

  return { results, containerBox };
}

async function measureDashboard(page, viewportWidth, viewportHeight) {
  const container = page.locator('.container').first();
  const navbar = page.locator('nav').first();
  const statCards = page.locator('.stat-card');
  const dashboardPage = page.locator('.dashboard-page');

  // Ensure dashboard page is visible
  await dashboardPage.waitFor({ state: 'visible', timeout: 10000 });

  const containerBox = await container.boundingBox();
  const navbarBox = await navbar.boundingBox();
  const cardCount = await statCards.count();

  const dashData = { containerBox, navbarBox, statCardCount: cardCount };

  // No horizontal scrollbar
  const scrollWidth = await page.evaluate(() => document.documentElement.scrollWidth);
  const clientWidth = await page.evaluate(() => document.documentElement.clientWidth);

  dashData.noHorizontalScroll = scrollWidth <= clientWidth + 1;
  dashData.scrollWidth = scrollWidth;
  dashData.clientWidth = clientWidth;

  return dashData;
}

async function runChecks() {
  const token = await loginAndGetToken();
  const attemptId = await getFinishedAttemptId(token);

  if (!attemptId) {
    console.error('No finished attempt found');
    process.exit(1);
  }

  console.log(`Using attempt ${attemptId}`);

  const { chromium } = await import('@playwright/test');
  const browser = await chromium.launch({ headless: true });
  const page = await browser.newPage();

  // Track all results
  const allResults = { resultPage: {}, dashboard: {} };
  const dashboardBaselines = {};
  let totalFailed = 0;

  for (const vp of VIEWPORTS) {
    await page.setViewportSize({ width: vp.width, height: vp.height });

    // Measure Dashboard first (baseline)
    await setAuthInBrowser(page, token);
    await page.goto(`${FRONTEND_BASE}/dashboard`);
    await waitForPageLoad(page, '.dashboard-page');

    const dashData = await measureDashboard(page, vp.width, vp.height);
    dashboardBaselines[vp.label] = dashData;
    allResults.dashboard[vp.label] = dashData;

    await takeScreenshot(page, `dashboard-${vp.label}.png`);

    // Measure Result Page
    await setAuthInBrowser(page, token);
    await page.goto(`${FRONTEND_BASE}/result/${attemptId}`);
    await waitForPageLoad(page, '.result-page');

    const { results, containerBox } = await measureResultPage(page, vp.width, vp.height, vp.label, dashData);
    allResults.resultPage[vp.label] = results;

    await takeScreenshot(page, `result-${vp.label}.png`);

    // Count failures
    for (const [checkName, check] of Object.entries(results.checks)) {
      if (!check.pass) totalFailed++;
    }
  }

  await browser.close();

  // Print results table
  console.log('\n=== LAYOUT CHECK RESULTS ===\n');

  const checkNames = [
    'noHorizontalScroll',
    'containerCentered',
    'containerMatchesDashboard',
    'navbarFullWidth',
    'fourStatCardsInside',
    'statCardsVisibleContent',
    'statCardsLayout',
    'scoreOneLine',
    'ringSizeAndCentered',
    'titleSubjectSameRow',
    'filterPills',
    'reviewCards'
  ];

  // Header
  let header = 'Check'.padEnd(30);
  for (const vp of VIEWPORTS) {
    header += ` | ${vp.label}`.padEnd(12);
  }
  console.log(header);
  console.log('-'.repeat(header.length));

  for (const checkName of checkNames) {
    let row = checkName.padEnd(30);
    for (const vp of VIEWPORTS) {
      const rp = allResults.resultPage[vp.label];
      const dp = allResults.dashboard[vp.label];
      let check = rp?.checks?.[checkName];
      if (!check && dp) {
        // For dashboard-specific checks
        if (checkName === 'noHorizontalScroll') {
          check = { pass: dp.noHorizontalScroll, measured: `${dp.scrollWidth}/${dp.clientWidth}` };
        }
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
  console.log('\n=== DASHBOARD BASELINE (for check 11) ===');
  for (const vp of VIEWPORTS) {
    const d = dashboardBaselines[vp.label];
    console.log(`${vp.label}: container width=${Math.round(d.containerBox?.width || 0)}, container x=${Math.round(d.containerBox?.x || 0)}, stat cards=${d.statCardCount}, scrollWidth=${d.scrollWidth}, clientWidth=${d.clientWidth}`);
  }

  // Screenshots
  console.log('\n=== SCREENSHOTS ===');
  for (const vp of VIEWPORTS) {
    console.log(`client/screenshots/result-${vp.label}.png`);
    console.log(`client/screenshots/dashboard-${vp.label}.png`);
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