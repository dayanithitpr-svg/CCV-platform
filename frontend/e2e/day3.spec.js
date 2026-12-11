import { test, expect } from '@playwright/test';
import {
  certificate,
  collegeId,
  courseId,
  departmentId,
  installApiMocks,
  signInAs,
  studentId,
  userFor,
} from './support/apiMocks.js';

const issued = (certificateId, overrides = {}) => certificate({
  certificateId,
  status: 'VERIFIED',
  lifecycleStatus: 'ISSUED',
  verificationStatus: 'VERIFIED',
  transactionHash: `0x${'ab'.repeat(32)}`,
  blockNumber: 10,
  issuedAt: '2026-12-01T00:00:00.000Z',
  ...overrides,
});

const browserErrors = new WeakMap();

test.beforeEach(async ({ page }) => {
  const errors = [];
  browserErrors.set(page, errors);
  page.on('pageerror', (error) => errors.push(`Uncaught page error: ${error.message}`));
  page.on('console', (message) => {
    if (message.type() !== 'error') return;
    const text = message.text();
    // These HTTP failures are expected fixture responses for negative flows.
    if (/^Failed to load resource: the server responded with a status of (401 \(Unauthorized\)|403 \(Forbidden\)|404 \(Not Found\))$/.test(text)) return;
    errors.push(text);
  });
  await page.route('https://fonts.googleapis.com/**', (route) => route.fulfill({
    status: 200,
    contentType: 'text/css',
    body: '',
  }));
});

test.afterEach(({ page }) => {
  expect(browserErrors.get(page), 'browser console should be free of errors').toEqual([]);
});

test.describe('role portals', () => {
  const portals = [
    { role: 'super_admin', path: '/admin/dashboard', heading: 'Credential operations' },
    { role: 'college_admin', path: '/admin/departments', heading: 'Academic Departments' },
    { role: 'department_admin', path: '/admin/departments', heading: 'Academic Departments' },
    { role: 'department_staff', path: '/admin/issue', heading: 'Prepare Academic Certificate Request' },
    { role: 'student', path: '/student/dashboard', heading: 'My Certificates & Marksheets' },
  ];

  for (const portal of portals) {
    test(`${portal.role} can load its scoped portal`, async ({ page }) => {
      await signInAs(page, portal.role, portal.path);
      await expect(page.getByRole('heading', { name: portal.heading })).toBeVisible();
      if (portal.role === 'department_admin') {
        await expect(page.getByRole('button', { name: 'Manage department team' })).toBeVisible();
        await expect(page.getByRole('button', { name: 'Add Department' })).toHaveCount(0);
      }
    });
  }

  test('public verifier opens a certificate verification page without an account', async ({ page }) => {
    const id = 'BCERT-E2E-PUBLIC';
    await installApiMocks(page, {
      verifyResults: {
        [id]: { body: {
          success: true,
          isVerified: true,
          status: 'VERIFIED',
          message: 'Verified from the isolated UI fixture.',
          data: {
            certificateId: id,
            institution: 'E2E College',
            program: 'E2E Computer Science',
            certificateType: 'Degree Certificate',
            blockchainAnchor: { anchored: true, transactionHash: `0x${'ab'.repeat(32)}`, blockNumber: 10 },
          },
        } },
      },
    });
    await page.goto(`/verify/${id}`);
    await expect(page.getByRole('heading', { name: 'VERIFIED' })).toBeVisible();
    await expect(page.getByText('E2E College')).toBeVisible();
  });
});

test('invalid login shows an error without creating an authenticated session', async ({ page }) => {
  await installApiMocks(page, {
    loginResult: { status: 401, body: { success: false, message: 'Invalid email or password.' } },
  });
  await page.goto('/login');
  await page.getByLabel('Email address').fill('blockcert-e2e@example.invalid');
  await page.getByRole('textbox', { name: 'Password' }).fill('wrong-test-password');
  await page.getByRole('button', { name: 'Sign in' }).click();
  await expect(page.getByRole('alert')).toContainText('Invalid email or password.');
  await expect(page).toHaveURL(/\/login$/);
});

test('browser login does not store or send a bearer token and initializes CSRF protection', async ({ page }) => {
  const { requests } = await installApiMocks(page, {
    loginResult: { status: 200, body: { success: true, data: userFor('student') } },
  });
  await page.goto('/login');
  await page.getByLabel('Email address').fill('blockcert-e2e@example.invalid');
  await page.getByRole('textbox', { name: 'Password' }).fill('valid-test-password');
  await page.getByRole('button', { name: 'Sign in' }).click();
  await expect(page).toHaveURL(/\/student\//);
  expect(await page.evaluate(() => localStorage.getItem('blockcert_token'))).toBeNull();
  const loginRequest = requests.find((request) => request.pathname === '/api/auth/login');
  expect(loginRequest?.csrfToken).toMatch(/^[A-Za-z0-9_-]{43}$/);
  expect(loginRequest?.authorization).toBeNull();
});

test('parallel browser tabs serialize refresh-token rotation', async ({ page }) => {
  const context = page.context();
  let refreshCount = 0;
  let refreshesInFlight = 0;
  let maximumInFlight = 0;
  let authenticated = false;
  const initialSessionChecks = new WeakSet();
  const user = userFor('student');

  await context.route('https://fonts.googleapis.com/**', (route) => route.fulfill({
    status: 200,
    contentType: 'text/css',
    body: '',
  }));
  await context.route('**/api/auth/csrf', (route) => route.fulfill({
    status: 200,
    contentType: 'application/json',
    body: JSON.stringify({ success: true, data: { csrfToken: 'A'.repeat(43) } }),
  }));
  await context.route('**/api/auth/me', (route) => {
    const tab = route.request().frame().page();
    const firstCheckForTab = !initialSessionChecks.has(tab);
    initialSessionChecks.add(tab);
    const isAuthenticated = !firstCheckForTab && authenticated;
    return route.fulfill({
      status: isAuthenticated ? 200 : 401,
      contentType: 'application/json',
      body: JSON.stringify(isAuthenticated
        ? { success: true, data: user }
        : { success: false, message: 'Access session expired.' }),
    });
  });
  await context.route('**/api/auth/refresh', async (route) => {
    refreshCount += 1;
    refreshesInFlight += 1;
    maximumInFlight = Math.max(maximumInFlight, refreshesInFlight);
    await new Promise((resolve) => setTimeout(resolve, 150));
    authenticated = true;
    refreshesInFlight -= 1;
    await route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify({ success: true, data: { authenticated: true, user } }),
    });
  });

  const otherTab = await context.newPage();
  await Promise.all([page.goto('/login'), otherTab.goto('/login')]);
  await expect.poll(() => refreshCount).toBe(2);
  expect(maximumInFlight).toBe(1);
  await otherTab.close();
});

test('student is redirected from an admin route and receives an access-denied explanation', async ({ page }) => {
  await signInAs(page, 'student', '/admin/dashboard');
  await expect(page).toHaveURL(/\/access-denied$/);
  await expect(page.getByRole('heading', { name: 'This page is outside your workspace' })).toBeVisible();
});

test('expired cookie session returns to sign-in and clears a legacy browser token', async ({ page }) => {
  await page.addInitScript(() => localStorage.setItem('blockcert_token', 'e2e-session-token'));
  await installApiMocks(page, {
    user: userFor('student'),
    beforeRoute: async (route, { method, pathname }) => {
      if (method === 'GET' && pathname === '/api/auth/me') {
        await route.fulfill({
          status: 401,
          contentType: 'application/json',
          body: JSON.stringify({ success: false, message: 'Access session expired.' }),
        });
        return true;
      }
      if (method === 'POST' && pathname === '/api/auth/refresh') {
        await route.fulfill({
          status: 401,
          contentType: 'application/json',
          body: JSON.stringify({ success: false, message: 'Session expired.' }),
        });
        return true;
      }
      return false;
    },
  });
  await page.goto('/student/dashboard');
  await expect(page).toHaveURL(/\/login\?reason=session-expired$/);
  await expect(page.getByRole('status')).toContainText('Your session expired');
  expect(await page.evaluate(() => localStorage.getItem('blockcert_token'))).toBeNull();
});

test('department staff can submit a scoped certificate request', async ({ page }) => {
  const academic = {
    colleges: [{ _id: collegeId, collegeName: 'E2E College', collegeCode: 'E2E' }],
    departments: [{ _id: departmentId, departmentName: 'E2E Department', departmentCode: 'E2E', college: collegeId }],
    courses: [{ _id: courseId, courseName: 'E2E Computer Science', college: collegeId, department: departmentId }],
    batches: [{ _id: '777777777777777777777777', name: '2026', college: collegeId, department: departmentId, course: courseId }],
    students: [{
      _id: studentId,
      name: 'E2E Student',
      registerNumber: 'E2E-REG-1',
      college: collegeId,
      departmentRef: departmentId,
      courseRef: courseId,
      batch: '2026',
      degree: 'BSc Computer Science',
      institution: 'E2E College',
    }],
  };
  const { requests } = await installApiMocks(page, { user: userFor('department_staff'), academic });
  await page.goto('/admin/issue');

  await page.getByText('Choose a college...', { exact: true }).click();
  await page.getByRole('option', { name: /E2E College/ }).click();
  await page.getByLabel('Select department').selectOption(departmentId);
  await page.getByText('Choose a course...', { exact: true }).click();
  await page.getByRole('option', { name: /E2E Computer Science/ }).click();
  await page.getByLabel('Select batch').selectOption('777777777777777777777777');
  await page.getByLabel('Academic Certificate / Credential ID').fill('BCERT-E2E-SUBMITTED');
  await page.getByLabel('Approved grade or result').fill('A');
  await page.getByLabel('Completion date').fill('2026-05-20');
  await page.getByRole('button', { name: 'Prepare Certificate for Approval' }).click();

  await expect(page.getByRole('heading', { name: /Certificate request prepared/ })).toBeVisible();
  const prepareRequest = requests.find((request) => request.pathname === '/api/certificates/prepare');
  expect(prepareRequest?.data.certificateId).toBe('BCERT-E2E-SUBMITTED');
  expect(prepareRequest?.csrfToken).toMatch(/^[A-Za-z0-9_-]{43}$/);
  expect(prepareRequest?.authorization).toBeNull();
});

test('reviewer approves, issues, then revokes only after the mocked confirmation response', async ({ page }) => {
  const pending = certificate({ certificateId: 'BCERT-E2E-LIFECYCLE' });
  const { requests } = await signInAsWithData(page, 'department_admin', '/admin/certificates', [pending]);

  await page.getByTitle('Approve certificate request').click();
  await expect(page.getByRole('row', { name: /BCERT-E2E-LIFECYCLE/ }).getByText('APPROVED')).toBeVisible();
  await page.getByTitle('Submit or reconcile blockchain issuance').click();
  await expect(page.getByRole('row', { name: /BCERT-E2E-LIFECYCLE/ }).getByText('ISSUED')).toBeVisible();
  await page.getByTitle('Revoke Certificate On-Chain').click();
  await page.getByRole('button', { name: 'Confirm On-Chain Revocation' }).click();
  await expect(page.getByRole('row', { name: /BCERT-E2E-LIFECYCLE/ }).getByText('REVOKED')).toBeVisible();

  expect(requests.map((request) => request.pathname)).toEqual([
    '/api/certificates/BCERT-E2E-LIFECYCLE/approve',
    '/api/certificates/confirm',
    '/api/certificates/BCERT-E2E-LIFECYCLE/revoke',
  ]);
});

test('reviewer rejection sends a reason and keeps the certificate rejected', async ({ page }) => {
  const pending = certificate({ certificateId: 'BCERT-E2E-REJECT' });
  const { requests } = await signInAsWithData(page, 'college_admin', '/admin/certificates', [pending]);
  await page.evaluate(() => { window.prompt = () => 'Incorrect academic record'; });
  await page.getByTitle('Reject certificate request').click();
  await expect(page.getByRole('row', { name: /BCERT-E2E-REJECT/ }).getByText('REJECTED')).toBeVisible();
  expect(requests[0].data.reason).toBe('Incorrect academic record');
});

test('authorized admin can supersede and link an issued certificate to its replacement', async ({ page }) => {
  const oldCertificate = issued('BCERT-E2E-OLD', { _id: '666666666666666666666667' });
  const replacement = issued('BCERT-E2E-NEW', { _id: '666666666666666666666668' });
  const { requests } = await signInAsWithData(page, 'department_admin', '/admin/certificates', [oldCertificate, replacement]);
  await page.getByRole('button', { name: 'Supersede BCERT-E2E-OLD' }).click();
  await page.getByLabel('Issued replacement certificate').selectOption('BCERT-E2E-NEW');
  await page.getByRole('button', { name: 'Confirm supersession' }).click();
  await expect(page.getByRole('row', { name: /BCERT-E2E-OLD/ }).getByText('SUPERSEDED')).toBeVisible();
  await expect(page.getByRole('row', { name: /BCERT-E2E-OLD/ })).toContainText('BCERT-E2E-NEW');
  expect(requests.at(-1)).toMatchObject({
    pathname: '/api/certificates/BCERT-E2E-OLD/supersede',
    data: { replacementCertificateId: 'BCERT-E2E-NEW' },
  });
});

test('student can open a QR that contains only the public verification URL', async ({ page }) => {
  const record = issued('BCERT-E2E-QR');
  await signInAsWithData(page, 'student', '/student/dashboard', [record]);
  await page.getByRole('button', { name: 'Show QR' }).click();
  await expect(page.getByRole('dialog', { name: 'Certificate QR Code' })).toBeVisible();
  await expect(page.getByLabel('Public verification link')).toContainText('/verify/BCERT-E2E-QR');
  await expect(page.getByLabel('Public verification link')).not.toContainText(record._id);
});

test('student downloads an issued PDF through the authenticated certificate API', async ({ page }) => {
  const record = issued('BCERT-E2E-DOWNLOAD');
  await signInAsWithData(page, 'student', `/student/certificates/${record.certificateId}`, [record]);
  const downloadPromise = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Download issued certificate PDF' }).click();
  const download = await downloadPromise;
  expect(download.suggestedFilename()).toBe('BCERT-E2E-1.pdf');
});

test('student cannot start a PDF download for a pending certificate', async ({ page }) => {
  const record = certificate({ certificateId: 'BCERT-E2E-PENDING-PDF' });
  await signInAsWithData(page, 'student', `/student/certificates/${record.certificateId}`, [record]);
  await expect(page.getByRole('button', { name: /Download .*certificate PDF/ })).toHaveCount(0);
});

test('student sees the owner authorization denial for another student PDF', async ({ page }) => {
  const certificateId = 'BCERT-E2E-OTHER-OWNER';
  const record = issued(certificateId, {
    student: { _id: '777777777777777777777777', name: 'Another E2E Student' },
  });
  let deniedRequest = false;
  await installApiMocks(page, {
    user: userFor('student'),
    certificates: [record],
    beforeRoute: async (route, { method, pathname }) => {
      if (method === 'GET' && pathname === `/api/certificates/${certificateId}/pdf`) {
        deniedRequest = true;
        await route.fulfill({
          status: 403,
          contentType: 'application/json',
          body: JSON.stringify({ success: false, message: 'You are not authorized to access this certificate.' }),
        });
        return true;
      }
      return false;
    },
  });

  await page.goto(`/student/certificates/${certificateId}`);
  await page.getByRole('button', { name: 'Download issued certificate PDF' }).click();
  await expect(page.getByRole('alert')).toContainText('not authorized');
  await expect(page.getByRole('heading', { name: 'Academic record' })).toBeVisible();
  expect(deniedRequest).toBe(true);
});

test('missing certificate PDF shows a download error and keeps certificate details visible', async ({ page }) => {
  const certificateId = 'BCERT-E2E-MISSING-PDF';
  let missingRequest = false;
  await installApiMocks(page, {
    user: userFor('student'),
    certificates: [issued(certificateId)],
    beforeRoute: async (route, { method, pathname }) => {
      if (method === 'GET' && pathname === `/api/certificates/${certificateId}/pdf`) {
        missingRequest = true;
        await route.fulfill({
          status: 404,
          contentType: 'application/json',
          body: JSON.stringify({ success: false, message: 'Certificate PDF was not found.' }),
        });
        return true;
      }
      return false;
    },
  });

  await page.goto(`/student/certificates/${certificateId}`);
  await page.getByRole('button', { name: 'Download issued certificate PDF' }).click();
  await expect(page.getByRole('alert')).toContainText('PDF was not found');
  await expect(page.getByRole('heading', { name: 'Academic record' })).toBeVisible();
  expect(missingRequest).toBe(true);
});

test('college administrator can inspect and invite a department team member', async ({ page }) => {
  await signInAsWithData(page, 'college_admin', '/admin/departments', []);
  await page.getByRole('button', { name: 'Manage department team' }).click();
  await expect(page.getByRole('heading', { name: 'Department team' })).toBeVisible();
  await page.getByLabel('Full name').fill('E2E Staff Member');
  await page.getByLabel('Email address').fill('staff-e2e@example.invalid');
  const invitationRequest = page.waitForRequest((request) => {
    const url = new URL(request.url());
    return request.method() === 'POST' && url.pathname === `/api/departments/${departmentId}/users`;
  });
  await page.getByRole('button', { name: 'Send invitation' }).click();
  const request = await invitationRequest;
  expect(request.postDataJSON()).toMatchObject({ role: 'department_staff' });
  await expect(page.getByText('Invitation sent to staff-e2e@example.invalid.')).toBeVisible();
});

test('department audit page displays pending and reconciled outcome state', async ({ page }) => {
  await signInAs(page, 'department_admin', '/admin/audit-logs');
  await expect(page.getByText('Outcome pending reconciliation')).toBeVisible();
  await expect(page.getByText('CERTIFICATE_PREPARE')).toBeVisible();
});

const publicStatusCases = [
  { status: 'VERIFIED', heading: 'VERIFIED', isVerified: true },
  { status: 'INVALID', heading: 'CERTIFICATE NOT VERIFIED', httpStatus: 404 },
  { status: 'REVOKED', heading: 'CERTIFICATE REVOKED' },
  { status: 'PENDING', heading: 'VERIFICATION PENDING' },
  { status: 'BLOCKCHAIN_UNAVAILABLE', heading: 'BLOCKCHAIN UNAVAILABLE' },
  { status: 'SUPERSEDED', heading: 'CERTIFICATE SUPERSEDED' },
];

for (const item of publicStatusCases) {
  test(`public verification displays ${item.status} without offering a private PDF`, async ({ page }) => {
    const id = `BCERT-E2E-${item.status}`;
    const body = item.status === 'INVALID'
      ? { success: false, status: 'INVALID', message: 'No record was found.' }
      : {
          success: true,
          isVerified: Boolean(item.isVerified),
          status: item.status,
          message: `E2E ${item.status} response.`,
          data: {
            certificateId: id,
            institution: 'E2E College',
            program: 'E2E Computer Science',
            ...(item.status === 'VERIFIED' ? { blockchainAnchor: { anchored: true, transactionHash: `0x${'cd'.repeat(32)}`, blockNumber: 12 } } : {}),
            ...(item.status === 'SUPERSEDED' ? { supersededByCertificateId: 'BCERT-E2E-REPLACEMENT' } : {}),
          },
        };
    await installApiMocks(page, {
      verifyResults: { [id]: { status: item.httpStatus || 200, body } },
    });
    await page.goto(`/verify/${id}`);
    await expect(page.getByRole('heading', { name: item.heading })).toBeVisible();
    await expect(page.getByRole('link', { name: 'View issued certificate PDF' })).toHaveCount(0);
  });
}

async function signInAsWithData(page, role, path, records) {
  const { requests } = await installApiMocks(page, { user: userFor(role), certificates: records });
  await page.goto(path);
  return { requests };
}
