// Shared configuration for check scripts
// Reads from environment variables with sensible defaults

export const API_BASE = process.env.API_URL || 'http://localhost:5000/api';
export const FRONTEND_BASE = process.env.CLIENT_URL || 'http://localhost:5173';

export const VIEWPORTS = [
  { width: 1440, height: 900, label: '1440px' },
  { width: 1024, height: 900, label: '1024px' },
  { width: 768, height: 900, label: '768px' },
  { width: 375, height: 900, label: '375px' },
];

export const SCREENSHOT_DIR = 'screenshots';

export const CREDENTIALS = {
  student: { email: 'student1@test.com', password: 'Test@1234' },
  admin: { email: 'aditya@test.com', password: 'Test@1234' },
};

// ============================================================
// Shared HTTP helper with fresh fetch per request
// Prevents "Attempt 1 failed" retry on idle connections
// Uses native fetch with no connection reuse
// ============================================================

// Fresh fetch per request with timeout and no cache
// This avoids the "fetch failed" retry on first request after long idle
export async function apiFetch(token, method, url, data = null, extraHeaders = {}) {
  const options = {
    method,
    headers: {
      'Content-Type': 'application/json',
      ...(token ? { 'Authorization': `Bearer ${token}` } : {}),
      ...extraHeaders
    },
    // Prevent any caching/reuse
    cache: 'no-store',
    // Timeout after 30 seconds
    signal: AbortSignal.timeout(30000)
  };
  if (data) options.body = JSON.stringify(data);

  const response = await fetch(`${API_BASE}${url}`, options);
  const json = await response.json();
  return { status: response.status, data: json };
}

// Legacy apiRequest (kept for backward compat)
export async function apiRequest(token, method, url, data = null, extraHeaders = {}) {
  return apiFetch(token, method, url, data, extraHeaders);
}

// apiRequest with Connection: close and retry logic for cleanup operations
export async function apiRequestWithRetry(token, method, url, data = null, retries = 3, delayMs = 1000) {
  for (let attempt = 1; attempt <= retries; attempt++) {
    try {
      // Use fresh fetch each retry attempt with Connection: close
      const result = await apiFetch(token, method, url, data, { 'Connection': 'close' });
      return result;
    } catch (err) {
      if (attempt === retries) throw err;
      console.log(`  Attempt ${attempt} failed, retrying in ${delayMs}ms... (${err.message})`);
      await new Promise(r => setTimeout(r, delayMs));
    }
  }
}

/**
 * Check if both client and API are reachable
 * Exits with code 1 and clear message if not
 */
export async function checkReachability() {
  try {
    // Check API - just verify server responds (even 401 is OK, means server is up)
    const apiRes = await fetch(API_BASE.replace('/api', '/api/tests'), { method: 'GET', signal: AbortSignal.timeout(3000) });
    if (apiRes.status === 0 || apiRes.status >= 500) throw new Error(`API returned ${apiRes.status}`);

    // Check client
    const clientRes = await fetch(FRONTEND_BASE, { method: 'GET', signal: AbortSignal.timeout(3000) });
    if (clientRes.status === 0 || clientRes.status >= 500) throw new Error(`Client returned ${clientRes.status}`);
  } catch (err) {
    console.error(`❌ Cannot reach services. Start the client on 5173 and the server on 5000 first.`);
    console.error(`   API_URL: ${API_BASE}`);
    console.error(`   CLIENT_URL: ${FRONTEND_BASE}`);
    console.error(`   Error: ${err.message}`);
    process.exit(1);
  }
}

export async function loginAndGetToken(email, password) {
  const response = await fetch(`${API_BASE}/auth/login`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ email, password })
  });
  const data = await response.json();
  return data.token;
}

export async function getTestWithQuestions(token) {
  const response = await fetch(`${API_BASE}/tests`, {
    headers: { 'Authorization': `Bearer ${token}` }
  });
  const data = await response.json();
  const tests = data.tests || [];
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

export async function getFinishedAttemptId(token) {
  const response = await fetch(`${API_BASE}/attempts/my`, {
    headers: { 'Authorization': `Bearer ${token}` }
  });
  const attempts = await response.json();
  const finished = attempts.find(a => a.end_time && a.score !== undefined);
  return finished ? finished.attempt_id : null;
}

export async function setAuthInBrowser(page, token, role) {
  const userId = role === 'admin' ? 1 : 5;
  const name = role === 'admin' ? 'Admin User' : 'Student One';
  const email = role === 'admin' ? 'aditya@test.com' : 'student1@test.com';

  await page.addInitScript((args) => {
    localStorage.setItem('token', args.token);
    localStorage.setItem('user', JSON.stringify({
      user_id: args.userId,
      name: args.name,
      email: args.email,
      role: args.role
    }));
  }, { token, userId, name, email, role });
}

export async function waitForPageLoad(page, selector, timeout = 60000) {
  try {
    await page.waitForSelector(selector, { timeout });
    await page.waitForLoadState('networkidle');
    await page.waitForTimeout(3000);
  } catch (e) {
    const content = await page.content();
    console.log(`[DEBUG] Page content length: ${content.length}`);
    console.log(`[DEBUG] Selector "${selector}" not found. First 500 chars:`);
    console.log(content.substring(0, 500));
    throw e;
  }
}

export async function takeScreenshot(page, name) {
  const fs = await import('fs');
  const path = await import('path');
  if (!fs.existsSync(SCREENSHOT_DIR)) {
    fs.mkdirSync(SCREENSHOT_DIR, { recursive: true });
  }
  await page.screenshot({ path: path.join(process.cwd(), SCREENSHOT_DIR, name), fullPage: true });
}

export function approxEqual(a, b, tolerance = 2) {
  return Math.abs(a - b) <= tolerance;
}

export function getLuminance(r, g, b) {
  const srgb = [r, g, b].map(v => {
    v /= 255;
    return v <= 0.03928 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4);
  });
  return 0.2126 * srgb[0] + 0.7152 * srgb[1] + 0.0722 * srgb[2];
}

export function contrastRatio(rgb1, rgb2) {
  const l1 = getLuminance(...rgb1);
  const l2 = getLuminance(...rgb2);
  const lighter = Math.max(l1, l2);
  const darker = Math.min(l1, l2);
  return (lighter + 0.05) / (darker + 0.05);
}

export async function measureDashboard(page, viewportWidth, viewportHeight) {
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