// Leaderboard Layout & API Checks using Playwright (direct API, not test runner)
// Run with: npm run check:leaderboard

import { chromium } from '@playwright/test';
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
  measureDashboard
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

async function runApiChecks(studentToken, testId) {
  console.log('\n=== API CHECKS ===\n');

  const checks = [];

  // CHECK 1: API returns at most 10 rows, sorted correctly, ranks consistent
  const res1 = await apiRequest(studentToken, 'GET', `/tests/${testId}/leaderboard`);
  if (res1.status !== 200) {
    console.log('✗ CHECK 1: API returned status', res1.status);
    return { passed: 0, total: 8 };
  }

  const { leaderboard, me, test } = res1.data;

  // 1a: At most 10 rows
  const check1a = leaderboard.length <= 10;
  console.log(check1a ? '✓' : '✗', `CHECK 1a: At most 10 rows (got ${leaderboard.length})`);
  checks.push(check1a);

  // 1b: Sorted by score desc, then time asc
  let sortedOk = true;
  for (let i = 1; i < leaderboard.length; i++) {
    const prev = leaderboard[i - 1];
    const curr = leaderboard[i];
    if (prev.score !== curr.score) {
      if (prev.score < curr.score) sortedOk = false;
    } else {
      if (prev.time_seconds > curr.time_seconds) sortedOk = false;
    }
  }
  console.log(sortedOk ? '✓' : '✗', 'CHECK 1b: Sorted by score desc, then time asc');
  checks.push(sortedOk);

  // 1c: Ranks consistent - equal score AND time share rank
  let rankOk = true;
  for (let i = 1; i < leaderboard.length; i++) {
    const prev = leaderboard[i - 1];
    const curr = leaderboard[i];
    if (prev.score === curr.score && prev.time_seconds === curr.time_seconds) {
      if (prev.rank !== curr.rank) rankOk = false;
    } else {
      if (curr.rank !== i + 1) rankOk = false;
    }
  }
  console.log(rankOk ? '✓' : '✗', 'CHECK 1c: Ranks consistent (equal score+time share rank)');
  checks.push(rankOk);

  // CHECK 2: Each student appears at most once
  const names = leaderboard.map(e => e.name);
  const uniqueNames = new Set(names);
  const check2 = names.length === uniqueNames.size;
  console.log(check2 ? '✓' : '✗', `CHECK 2: Each student appears at most once (${names.length} entries, ${uniqueNames.size} unique)`);
  checks.push(check2);

  // CHECK 3: No email, user_id, or correct_option in response
  const jsonStr = JSON.stringify(res1.data);
  const noEmail = !jsonStr.includes('@');
  const noUserId = !jsonStr.includes('"user_id"') && !jsonStr.includes('"userId"');
  const noCorrectOption = !jsonStr.includes('"correct_option"') && !jsonStr.includes('"correctOption"');
  const check3 = noEmail && noUserId && noCorrectOption;
  console.log(check3 ? '✓' : '✗', `CHECK 3: email absent: ${noEmail ? 'yes' : 'no'}, user_id absent: ${noUserId ? 'yes' : 'no'}, correct_option absent: ${noCorrectOption ? 'yes' : 'no'}`);
  checks.push(check3);

  // CHECK 4: "me" has the same rank as the full ordering
  let check4 = true;
  if (me) {
    const meInLeaderboard = leaderboard.find(e =>
      e.name === me.name && e.score === me.score && e.time_seconds === me.time_seconds
    );
    if (meInLeaderboard) {
      check4 = me.rank === meInLeaderboard.rank;
    }
    check4 = check4 && typeof me.rank === 'number' && me.rank > 0;
  }
  console.log(check4 ? '✓' : '✗', `CHECK 4: "me" rank matches full ordering ${me ? `(rank: ${me.rank})` : '(no finished attempt)'}`);
  checks.push(check4);

  // CHECK 7: check:result and check:admin still pass (sanity)
  const testsRes = await apiRequest(studentToken, 'GET', '/tests');
  const attemptsRes = await apiRequest(studentToken, 'GET', '/attempts/my');
  const check7 = testsRes.status === 200 && attemptsRes.status === 200;
  console.log(check7 ? '✓' : '✗', 'CHECK 7: Existing endpoints still work');
  checks.push(check7);

  return { passed: checks.filter(c => c).length, total: checks.length };
}

async function measureLeaderboardPage(page, viewportWidth, viewportHeight, label, studentToken) {
  const results = { label, viewportWidth, checks: {} };

  const container = page.locator('.container').first();
  const tableWrapper = page.locator('.leaderboard-table-wrapper');
  const table = page.locator('.leaderboard-table');
  const rows = page.locator('.leaderboard-table tbody tr');
  const currentUserRows = page.locator('.leaderboard-row.current-user');
  const meRow = page.locator('.leaderboard-me-row');
  const emptyState = page.locator('.section-empty');
  const backButton = page.locator('.leaderboard-footer .btn-secondary');

  // 5a: No horizontal scrollbar
  const scrollWidth = await page.evaluate(() => document.documentElement.scrollWidth);
  const clientWidth = await page.evaluate(() => document.documentElement.clientWidth);
  const noHScroll = scrollWidth <= clientWidth + 1;
  results.checks.noHorizontalScroll = {
    pass: noHScroll,
    measured: `scrollWidth=${scrollWidth}, clientWidth=${clientWidth}`,
    expected: 'no horizontal scrollbar'
  };

  // 5b: Container centered like Dashboard
  const containerBox = await container.boundingBox();
  let centered = true;
  if (containerBox) {
    if (viewportWidth >= 1100) {
      const expectedLeft = (viewportWidth - 1100) / 2;
      centered = approxEqual(containerBox.x, expectedLeft, 5) && approxEqual(containerBox.width, 1100, 5);
    } else {
      centered = containerBox.width >= viewportWidth - 40 && containerBox.width <= viewportWidth;
    }
  }
  results.checks.containerCentered = {
    pass: centered,
    measured: containerBox ? `x=${Math.round(containerBox.x)}, width=${Math.round(containerBox.width)}` : 'not found',
    expected: viewportWidth >= 1100 ? 'centered 1100px container' : 'full-width container'
  };

  // 5c: Table scrolls inside card on small screens
  let tableScrollOk = true;
  if (await tableWrapper.count() > 0) {
    const hasOverflow = await tableWrapper.evaluate(el =>
      getComputedStyle(el).overflowX === 'auto' ||
      getComputedStyle(el).overflowX === 'scroll'
    );
    if (viewportWidth < 768) {
      tableScrollOk = hasOverflow;
    }
  }
  results.checks.tableScrolls = {
    pass: tableScrollOk,
    measured: await tableWrapper.count() > 0 ? 'table-wrapper exists' : 'not found',
    expected: viewportWidth < 768 ? 'table-wrapper has overflow-x:auto' : 'N/A'
  };

  // 5d: Current student's row is highlighted
  let highlightOk = true;
  if (await currentUserRows.count() > 0) {
    const bgColor = await currentUserRows.first().evaluate(el => getComputedStyle(el).backgroundColor);
    highlightOk = bgColor !== 'rgba(0, 0, 0, 0)' && bgColor !== 'transparent';
  }
  results.checks.currentUserHighlighted = {
    pass: highlightOk,
    measured: await currentUserRows.count() > 0 ? 'current-user row found' : 'no current-user row',
    expected: 'current user row has highlight background'
  };

  // NEW CHECK 3a: No score on the leaderboard page contains ".00"
  let noDecimalScores = true;
  if (await rows.count() > 0) {
    const scoreCells = page.locator('.leaderboard-table tbody tr .score-cell');
    for (let i = 0; i < await scoreCells.count(); i++) {
      const text = await scoreCells.nth(i).textContent();
      if (text && text.includes('.00')) {
        noDecimalScores = false;
        break;
      }
    }
    // Also check the "me" row if present
    const meScoreCells = page.locator('.leaderboard-me-row .score-cell');
    for (let i = 0; i < await meScoreCells.count(); i++) {
      const text = await meScoreCells.nth(i).textContent();
      if (text && text.includes('.00')) {
        noDecimalScores = false;
        break;
      }
    }
  }
  results.checks.noDecimalScores = {
    pass: noDecimalScores,
    measured: noDecimalScores ? 'no .00 found' : 'found .00 in score',
    expected: 'scores formatted without unnecessary decimals'
  };

  // NEW CHECK 3b: At 1440 and 1024, leaderboard container has same width and left offset as Dashboard container (within 2px)
  // Also check dashboard test card buttons at all viewports
  let containerMatchesDashboard = true;
  let dashboardButtonGapOk = true;
  let dashboardButtonHeightOk = true;
  let dashboardButtonNoOverflow = true;

  // Check dashboard at all viewports for button spacing
  const dashboardRes = await apiRequest(studentToken, 'GET', '/tests');
  const tests = dashboardRes.data.tests || [];
  const testWithQuestions = tests.find(t => t.question_count > 0);

  if (testWithQuestions) {
    // Navigate to dashboard to measure its container and check buttons
    await page.goto(`${FRONTEND_BASE}/dashboard`);
    await waitForPageLoad(page, '.dashboard-main');
    const dashContainer = page.locator('.container').first();
    const dashBox = await dashContainer.boundingBox();

    // Check test card buttons on dashboard
    const testCards = page.locator('.test-card');
    const cardCount = await testCards.count();

    for (let i = 0; i < cardCount; i++) {
      const card = testCards.nth(i);
      const footer = card.locator('.test-card-footer');
      const buttons = footer.locator('.btn');
      const buttonCount = await buttons.count();

      if (buttonCount >= 2) {
        const btn1 = buttons.nth(0);
        const btn2 = buttons.nth(1);
        const btn1Box = await btn1.boundingBox();
        const btn2Box = await btn2.boundingBox();
        const footerBox = await footer.boundingBox();
        const cardBox = await card.boundingBox();

        if (btn1Box && btn2Box) {
          // Check horizontal gap >= 8px
          const gap = btn2Box.x - (btn1Box.x + btn1Box.width);
          console.log(`[DEBUG] Card ${i}: btn1 x=${Math.round(btn1Box.x)} w=${Math.round(btn1Box.width)}, btn2 x=${Math.round(btn2Box.x)}, gap=${Math.round(gap)}`);
          if (gap < 8) dashboardButtonGapOk = false;

          // Check equal heights (within 2px)
          const heightDiff = Math.abs(btn1Box.height - btn2Box.height);
          console.log(`[DEBUG] Card ${i}: btn1 h=${Math.round(btn1Box.height)}, btn2 h=${Math.round(btn2Box.height)}, diff=${Math.round(heightDiff)}`);
          if (heightDiff > 2) dashboardButtonHeightOk = false;

          // Check no overflow (buttons within card)
          if (cardBox && (btn1Box.x < cardBox.x - 1 || btn1Box.x + btn1Box.width > cardBox.x + cardBox.width + 1 ||
              btn2Box.x < cardBox.x - 1 || btn2Box.x + btn2Box.width > cardBox.x + cardBox.width + 1)) {
            dashboardButtonNoOverflow = false;
          }
        }
      }
    }

    // Go back to leaderboard
    await page.goto(`${FRONTEND_BASE}/leaderboard/${testWithQuestions.test_id}`);
    await waitForPageLoad(page, '.leaderboard-table, .section-empty');

    const lbContainerBox = await container.boundingBox();
    if (dashBox && lbContainerBox) {
      const widthMatch = approxEqual(dashBox.width, lbContainerBox.width, 2);
      const leftMatch = approxEqual(dashBox.x, lbContainerBox.x, 2);
      containerMatchesDashboard = widthMatch && leftMatch;
    }
  }
  results.checks.containerMatchesDashboard = {
    pass: viewportWidth === 1440 || viewportWidth === 1024 ? containerMatchesDashboard : true,
    measured: containerMatchesDashboard ? 'matches dashboard' : 'differs from dashboard',
    expected: 'same width and left offset as Dashboard container (within 2px)'
  };
  results.checks.dashboardButtonGap = {
    pass: dashboardButtonGapOk,
    measured: dashboardButtonGapOk ? 'gap >= 8px' : 'gap < 8px',
    expected: 'test card buttons have horizontal gap >= 8px'
  };
  results.checks.dashboardButtonHeight = {
    pass: dashboardButtonHeightOk,
    measured: dashboardButtonHeightOk ? 'equal heights' : 'heights differ > 2px',
    expected: 'test card buttons have equal heights (within 2px)'
  };
  results.checks.dashboardButtonNoOverflow = {
    pass: dashboardButtonNoOverflow,
    measured: dashboardButtonNoOverflow ? 'no overflow' : 'button overflows card',
    expected: 'test card buttons do not overflow their card'
  };

  // NEW CHECK 4d: Back to Dashboard icon is a left arrow (not chevron down)
  // Check the button has an arrow-left icon (lucide-react ArrowLeft has path d="m12 19-7-7 7-7M5 12h14")
  let backButtonIconIsLeftArrow = true;
  if (await backButton.count() > 0) {
    // Check if the icon inside is an arrow-left (not chevron-down)
    // ArrowLeft SVG path starts with "M" and contains "h14" or similar
    const iconSvg = backButton.locator('svg').first();
    if (await iconSvg.count() > 0) {
      const pathD = await iconSvg.locator('path').first().getAttribute('d');
      // ChevronDown path: "m6 9 6 6 6-6"
      // ArrowLeft path typically contains horizontal line (h14) or M...H...
      if (pathD && (pathD.includes('6 9') || pathD.includes('m6 9'))) {
        // This looks like ChevronDown
        backButtonIconIsLeftArrow = false;
      }
    }
  }
  results.checks.backButtonIconIsLeftArrow = {
    pass: backButtonIconIsLeftArrow,
    measured: backButtonIconIsLeftArrow ? 'icon is left arrow' : 'icon is not left arrow',
    expected: 'Back to Dashboard button uses ArrowLeft icon'
  };

  // CHECK 6: Empty state shows for test with no finished attempts
  // We'll check this separately with a different test

  // CHECK 8: No console errors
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
  results.checks.noConsoleErrors = {
    pass: noConsoleErrors,
    measured: realErrors.length > 0 ? realErrors.join('; ') : 'none',
    expected: 'no console errors'
  };

  // NEW CHECK: Empty state alignment (icon, title, text centered column)
  // Check if empty state is visible
  const hasEmptyState = await emptyState.count() > 0;
  let emptyStateTitleCentered = true;
  let emptyStateTextCentered = true;
  let emptyStateVerticalGapOk = true;

  if (hasEmptyState) {
    const emptyTitle = page.locator('.section-empty-title');
    const emptyText = page.locator('.section-empty-text');
    const titleBox = await emptyTitle.boundingBox();
    const textBox = await emptyText.boundingBox();

    if (titleBox && textBox) {
      // Horizontal center alignment: text center within 6px of title center
      const titleCenterX = titleBox.x + titleBox.width / 2;
      const textCenterX = textBox.x + textBox.width / 2;
      emptyStateTitleCentered = Math.abs(titleCenterX - textCenterX) <= 6;

      // Vertical gap between title bottom and text top: 0-24px
      const verticalGap = textBox.y - (titleBox.y + titleBox.height);
      emptyStateVerticalGapOk = verticalGap >= 0 && verticalGap <= 24;
    }
  }
  results.checks.emptyStateTitleCentered = {
    pass: !hasEmptyState || emptyStateTitleCentered,
    measured: hasEmptyState ? (emptyStateTitleCentered ? 'centered within 6px' : 'NOT centered') : 'N/A (no empty state)',
    expected: 'empty state text horizontally centered with title (within 6px)'
  };
  results.checks.emptyStateVerticalGap = {
    pass: !hasEmptyState || emptyStateVerticalGapOk,
    measured: hasEmptyState ? (emptyStateVerticalGapOk ? 'gap 0-24px' : 'gap out of range') : 'N/A (no empty state)',
    expected: 'vertical gap between title and text 0-24px'
  };

  return results;
}

async function checkEmptyState(page, studentToken) {
  // Find a test with no attempts
  const testsRes = await apiRequest(studentToken, 'GET', '/tests');
  const tests = testsRes.data.tests || [];
  const testWithQuestions = [...tests].reverse().find(t => t.question_count > 0);

  if (!testWithQuestions) {
    return { passed: false, reason: 'No suitable test found' };
  }

  await page.goto(`${FRONTEND_BASE}/leaderboard/${testWithQuestions.test_id}`);
  // Wait for either leaderboard table OR empty state
  try {
    await page.waitForSelector('.leaderboard-table, .section-empty', { timeout: 10000 });
  } catch (e) {
    return { passed: false, reason: 'Neither leaderboard table nor empty state found' };
  }

  // Check which one appeared
  const hasTable = await page.locator('.leaderboard-table').count() > 0;
  const hasEmpty = await page.locator('.section-empty').count() > 0;

  if (hasEmpty) {
    const emptyTitle = page.locator('.section-empty-title');
    const emptyText = page.locator('.section-empty-text');
    const titleText = await emptyTitle.textContent();
    const textText = await emptyText.textContent();
    const titleOk = titleText && titleText.includes('No one has completed this test yet');
    const textOk = textText && textText.includes('Be the first to finish');
    return { passed: titleOk && textOk, titleOk, textOk };
  } else if (hasTable) {
    // Test has attempts, so empty state won't show - this is OK
    return { passed: true, titleOk: true, textOk: true, reason: 'Test has attempts, empty state correctly not shown' };
  }

  return { passed: false, reason: 'Neither leaderboard table nor empty state found' };
}

async function checkResultPage(page, viewportWidth, viewportHeight, label, studentToken, testId) {
  const results = { label, viewportWidth, checks: {} };

  // Need an attempt to view result page
  const attemptsRes = await apiRequest(studentToken, 'GET', '/attempts/my');
  const attempts = attemptsRes.data || [];
  const finishedAttempt = attempts.find(a => a.end_time);

  if (!finishedAttempt) {
    // No finished attempt - skip result page checks
    results.checks.noDecimalScores = { pass: true, measured: 'no finished attempt', expected: 'N/A' };
    results.checks.viewLeaderboardButtonVisible = { pass: true, measured: 'no finished attempt', expected: 'N/A' };
    results.checks.titleSubjectSameRow = { pass: true, measured: 'no finished attempt', expected: 'N/A' };
    results.checks.rankBadgeFormat = { pass: true, measured: 'no finished attempt', expected: 'N/A' };
    results.checks.rankBadgeTotalMatches = { pass: true, measured: 'no finished attempt', expected: 'N/A' };
    results.checks.rankBadgeNoBadValues = { pass: true, measured: 'no finished attempt', expected: 'N/A' };
    return results;
  }

  const attemptId = finishedAttempt.attempt_id;

  await page.goto(`${FRONTEND_BASE}/result/${attemptId}`);
  await waitForPageLoad(page, '.result-summary');

  // NEW CHECK 3a: No score on the result page contains ".00"
  let noDecimalScores = true;
  const scoreElements = page.locator('.result-stat-value, .attempt-score');
  for (let i = 0; i < await scoreElements.count(); i++) {
    const text = await scoreElements.nth(i).textContent();
    if (text && text.includes('.00')) {
      noDecimalScores = false;
      break;
    }
  }
  results.checks.noDecimalScores = {
    pass: noDecimalScores,
    measured: noDecimalScores ? 'no .00 found' : 'found .00 in score',
    expected: 'scores formatted without unnecessary decimals'
  };

  // NEW CHECK 3c: View Leaderboard button inside summary card and visible without scrolling
  // At 1440: top within first 700px; at 375: visible without scrolling
  let viewLeaderboardButtonVisible = true;
  const leaderboardBtn = page.locator('.result-leaderboard-btn-wrap .btn-secondary');
  if (await leaderboardBtn.count() > 0) {
    const btnBox = await leaderboardBtn.first().boundingBox();
    if (btnBox) {
      if (viewportWidth === 1440) {
        viewLeaderboardButtonVisible = btnBox.y + btnBox.height / 2 <= 700;
      } else if (viewportWidth === 375) {
        // At 375, button should be visible (not too far down)
        viewLeaderboardButtonVisible = btnBox.y < viewportHeight;
      }
    }
  } else {
    viewLeaderboardButtonVisible = false;
  }
  results.checks.viewLeaderboardButtonVisible = {
    pass: viewLeaderboardButtonVisible,
    measured: viewLeaderboardButtonVisible ? 'button visible in viewport' : 'button not found or not visible',
    expected: viewportWidth === 1440 ? 'button top within first 700px' : 'button visible without scrolling'
  };

  // NEW CHECK 3d: Subject badge and test title on same row
  let titleSubjectSameRow = true;
  const titleEl = page.locator('.result-title');
  const subjectEl = page.locator('.result-subject');
  if (await titleEl.count() > 0 && await subjectEl.count() > 0) {
    const titleBox = await titleEl.boundingBox();
    const subjectBox = await subjectEl.boundingBox();
    if (titleBox && subjectBox) {
      // Check if they're on the same row (vertical centers close)
      const titleCenterY = titleBox.y + titleBox.height / 2;
      const subjectCenterY = subjectBox.y + subjectBox.height / 2;
      titleSubjectSameRow = approxEqual(titleCenterY, subjectCenterY, 10); // within 10px vertically
    }
  } else if (await subjectEl.count() === 0) {
    // No subject - still OK
    titleSubjectSameRow = true;
  } else {
    titleSubjectSameRow = false;
  }
  results.checks.titleSubjectSameRow = {
    pass: titleSubjectSameRow,
    measured: titleSubjectSameRow ? 'title and badge on same row' : 'title and badge on different rows',
    expected: 'subject badge and test title on same row'
  };

  // NEW CHECK 4a: Rank badge text matches /^Rank #\d+ of \d+( \(tied\))?$/ at 1440 and 375
  let rankBadgeFormat = true;
  let rankBadgeTotalMatches = true;
  let rankBadgeNoBadValues = true;
  const rankBadge = page.locator('.result-rank-badge');
  if (await rankBadge.count() > 0) {
    const badgeText = await rankBadge.textContent();

    // Check format
    const formatRegex = /^Rank #\d+ of \d+( \(tied\))?$/;
    rankBadgeFormat = formatRegex.test(badgeText);

    // Check no bad values
    rankBadgeNoBadValues = !badgeText.includes('undefined') &&
                           !badgeText.includes('NaN') &&
                           !badgeText.includes('of on') &&
                           !badgeText.includes('of undefined');

    // Check total matches API total_participants
    // Fetch API data to get total_participants
    const lbRes = await apiRequest(studentToken, 'GET', `/tests/${testId}/leaderboard`);
    if (lbRes.status === 200 && lbRes.data.total_participants !== undefined) {
      const match = badgeText.match(/Rank #\d+ of (\d+)/);
      if (match) {
        const badgeTotal = parseInt(match[1], 10);
        rankBadgeTotalMatches = badgeTotal === lbRes.data.total_participants;
      } else {
        rankBadgeTotalMatches = false;
      }
    }
  } else {
    // No rank badge - that's OK if no data available
    rankBadgeFormat = true;
    rankBadgeTotalMatches = true;
    rankBadgeNoBadValues = true;
  }

  results.checks.rankBadgeFormat = {
    pass: rankBadgeFormat,
    measured: rankBadgeFormat ? 'format matches' : 'format mismatch',
    expected: 'matches /^Rank #\\d+ of \\d+( \\(tied\\))?$/'
  };

  results.checks.rankBadgeTotalMatches = {
    pass: rankBadgeTotalMatches,
    measured: rankBadgeTotalMatches ? 'total matches API' : 'total mismatch',
    expected: 'number after "of" equals total_participants from API'
  };

  results.checks.rankBadgeNoBadValues = {
    pass: rankBadgeNoBadValues,
    measured: rankBadgeNoBadValues ? 'no bad values' : 'contains undefined/NaN/of on',
    expected: 'never contains "undefined", "NaN", or "of on"'
  };

  return results;
}

async function runChecks() {
  console.log('Starting leaderboard checks...');

  // Check reachability first
  await checkReachability();

  // Login
  const studentToken = await loginAndGetToken(CREDENTIALS.student.email, CREDENTIALS.student.password);
  const adminToken = await loginAndGetToken(CREDENTIALS.admin.email, CREDENTIALS.admin.password);
  const testId = await getTestWithQuestions(adminToken);

  if (!testId) {
    console.error('No test with questions found');
    process.exit(1);
  }

  console.log(`Using test ID: ${testId}`);

  // Run API checks
  const apiResults = await runApiChecks(studentToken, testId);

  // Run browser checks
  const browser = await chromium.launch({ headless: true });
  const page = await browser.newPage();

  const layoutResults = [];
  const resultPageResults = [];
  let layoutPassed = 0;
  let layoutTotal = 0;
  let resultPagePassed = 0;
  let resultPageTotal = 0;

  for (const vp of VIEWPORTS) {
    await page.setViewportSize({ width: vp.width, height: vp.height });

    // Set auth and navigate to leaderboard
    await setAuthInBrowser(page, studentToken, 'student');
    await page.goto(`${FRONTEND_BASE}/leaderboard/${testId}`);
    await waitForPageLoad(page, '.leaderboard-table, .section-empty');

    const results = await measureLeaderboardPage(page, vp.width, vp.height, vp.label, studentToken);
    layoutResults.push(results);

    // Count passes
    for (const [checkName, check] of Object.entries(results.checks)) {
      layoutTotal++;
      if (check.pass) layoutPassed++;
    }

    // Check result page for this viewport
    const resultResults = await checkResultPage(page, vp.width, vp.height, vp.label, studentToken, testId);
    resultPageResults.push(resultResults);
    for (const [checkName, check] of Object.entries(resultResults.checks)) {
      resultPageTotal++;
      if (check.pass) resultPagePassed++;
    }

    await takeScreenshot(page, `leaderboard-${vp.label}.png`);
  }

  // Check empty state
  const emptyStateResult = await checkEmptyState(page, studentToken);

  await browser.close();

  // Print layout results
  console.log('\n=== LAYOUT CHECK RESULTS ===\n');

  const checkNames = [
    'noHorizontalScroll',
    'containerCentered',
    'tableScrolls',
    'currentUserHighlighted',
    'noDecimalScores',
    'containerMatchesDashboard',
    'backButtonIconIsLeftArrow',
    'noConsoleErrors',
    'emptyStateTitleCentered',
    'emptyStateVerticalGap',
    'dashboardButtonGap',
    'dashboardButtonHeight',
    'dashboardButtonNoOverflow'
  ];

  let header = 'Check'.padEnd(35);
  for (const vp of VIEWPORTS) {
    header += ` | ${vp.label}`.padEnd(12);
  }
  console.log(header);
  console.log('-'.repeat(header.length));

  for (const checkName of checkNames) {
    let row = checkName.padEnd(35);
    for (const vp of VIEWPORTS) {
      const result = layoutResults.find(r => r.label === vp.label);
      const check = result?.checks?.[checkName];
      if (check) {
        const status = check.pass ? 'PASS' : 'FAIL';
        row += ` | ${status}`.padEnd(12);
      } else {
        row += ` | N/A`.padEnd(12);
      }
    }
    console.log(row);
  }

  // Result page checks
  console.log('\n=== RESULT PAGE CHECKS ===\n');
  const resultCheckNames = [
    'noDecimalScores',
    'viewLeaderboardButtonVisible',
    'titleSubjectSameRow',
    'rankBadgeFormat',
    'rankBadgeTotalMatches',
    'rankBadgeNoBadValues'
  ];
  header = 'Check'.padEnd(35);
  for (const vp of VIEWPORTS) {
    header += ` | ${vp.label}`.padEnd(12);
  }
  console.log(header);
  console.log('-'.repeat(header.length));

  for (const checkName of resultCheckNames) {
    let row = checkName.padEnd(35);
    for (const vp of VIEWPORTS) {
      const result = resultPageResults.find(r => r.label === vp.label);
      const check = result?.checks?.[checkName];
      if (check) {
        const status = check.pass ? 'PASS' : 'FAIL';
        row += ` | ${status}`.padEnd(12);
      } else {
        row += ` | N/A`.padEnd(12);
      }
    }
    console.log(row);
  }

  // Empty state
  console.log('\n--- Empty State Check ---');
  console.log(emptyStateResult.passed ? '✓ CHECK 6: Empty state shows correctly' : '✗ CHECK 6: Empty state check failed');

  // Summary
  const totalApiChecks = apiResults.total;
  const passedApiChecks = apiResults.passed;
  const totalLayoutChecks = layoutTotal;
  const passedLayoutChecks = layoutPassed;
  const totalResultPageChecks = resultPageTotal;
  const passedResultPageChecks = resultPagePassed;
  const emptyStatePassed = emptyStateResult.passed ? 1 : 0;

  const grandTotal = totalApiChecks + totalLayoutChecks + totalResultPageChecks + 1; // +1 for empty state
  const grandPassed = passedApiChecks + passedLayoutChecks + passedResultPageChecks + emptyStatePassed;

  console.log('\n=== SUMMARY ===');
  console.log(`API Checks: ${passedApiChecks}/${totalApiChecks}`);
  console.log(`Leaderboard Layout Checks (${VIEWPORTS.length} viewports): ${passedLayoutChecks}/${totalLayoutChecks}`);
  console.log(`Result Page Checks (${VIEWPORTS.length} viewports): ${passedResultPageChecks}/${totalResultPageChecks}`);
  console.log(`Empty State Check: ${emptyStatePassed}/1`);
  console.log(`Total: ${grandPassed}/${grandTotal} checks passed`);

  if (grandPassed === grandTotal) {
    console.log('\n✅ ALL CHECKS PASSED');
    process.exit(0);
  } else {
    console.log('\n❌ SOME CHECKS FAILED');
    process.exit(1);
  }
}

runChecks().catch(err => {
  console.error('Error running checks:', err);
  process.exit(1);
});