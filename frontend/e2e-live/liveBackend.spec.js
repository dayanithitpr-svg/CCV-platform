import { test, expect } from '@playwright/test';

const TEST_PASSWORD = 'Blockcert-Live-Test-2026!';

test.beforeEach(async ({ page }) => {
  await page.route('https://fonts.googleapis.com/**', (route) => route.fulfill({
    status: 200,
    contentType: 'text/css',
    body: '',
  }));
});

const portals = [
  { account: 'super-admin', path: '/admin/colleges', heading: 'Central College Master Registry' },
  { account: 'college-admin', path: '/admin/departments', heading: 'Academic Departments' },
  { account: 'outside-college-admin', path: '/admin/departments', heading: 'Academic Departments' },
  { account: 'department-admin', path: '/admin/departments', heading: 'Academic Departments' },
  { account: 'outside-department-admin', path: '/admin/departments', heading: 'Academic Departments' },
  { account: 'department-staff', path: '/admin/issue', heading: 'Prepare Academic Certificate Request' },
  { account: 'student', path: '/student/dashboard', heading: 'My Certificates & Marksheets' },
];

for (const portal of portals) {
  test(`${portal.account} signs in and loads its portal through the isolated API`, async ({ page }) => {
    await page.goto('/login');
    await page.getByLabel('Email address').fill(`${portal.account}@example.invalid`);
    await page.getByRole('textbox', { name: 'Password' }).fill(TEST_PASSWORD);
    await page.getByRole('button', { name: 'Sign in' }).click();

    await expect(page).toHaveURL(/\/(admin|student)\//);
    await expect.poll(async () => (await page.context().cookies()).some((cookie) => cookie.name === 'blockcert_access' && cookie.httpOnly)).toBe(true);
    expect(await page.evaluate(() => localStorage.getItem('blockcert_token'))).toBeNull();
    await page.goto(portal.path);
    await expect(page.getByRole('heading', { name: portal.heading })).toBeVisible();
  });
}

test('public verifier resolves an unknown certificate through the isolated API', async ({ page }) => {
  await page.goto('/verify/BCERT-LIVE-E2E-UNKNOWN');
  await expect(page.getByRole('heading', { name: 'CERTIFICATE NOT VERIFIED' })).toBeVisible();
});

async function signIn(page, account) {
  await page.context().clearCookies();
  await page.goto('/login');
  await page.getByLabel('Email address').fill(`${account}@example.invalid`);
  await page.getByRole('textbox', { name: 'Password' }).fill(TEST_PASSWORD);
  await page.getByRole('button', { name: 'Sign in' }).click();
  await expect(page).toHaveURL(/\/(admin|student)\//);
  const cookies = await page.context().cookies();
  expect(cookies.find((cookie) => cookie.name === 'blockcert_access')?.httpOnly).toBe(true);
  expect(cookies.find((cookie) => cookie.name === 'blockcert_refresh')?.httpOnly).toBe(true);
  expect(cookies.find((cookie) => cookie.name === 'blockcert_csrf')?.httpOnly).toBe(false);
  expect(await page.evaluate(() => localStorage.getItem('blockcert_token'))).toBeNull();
}

async function apiRequest(page, path, method = 'GET', body) {
  return page.evaluate(async ({ path, method, body }) => {
    const csrfResponse = !['GET', 'HEAD', 'OPTIONS'].includes(method)
      ? await fetch('/api/auth/csrf', { credentials: 'include', cache: 'no-store' })
      : null;
    const csrfPayload = csrfResponse ? await csrfResponse.json() : null;
    const response = await fetch(path, {
      method,
      credentials: 'include',
      headers: {
        ...(csrfPayload?.data?.csrfToken ? { 'X-CSRF-Token': csrfPayload.data.csrfToken } : {}),
        ...(body === undefined ? {} : { 'Content-Type': 'application/json' }),
      },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    });
    let data = null;
    try { data = await response.json(); } catch { /* Binary responses are checked separately. */ }
    return { status: response.status, data };
  }, { path, method, body });
}

async function prepareCertificate(page, ids, certificateId) {
  const response = await apiRequest(page, '/api/certificates/prepare', 'POST', {
    studentId: ids.studentId,
    courseId: ids.courseId,
    certificateId,
    grade: 'A',
    completionDate: '2026-05-20',
  });
  expect(response.status, JSON.stringify(response.data)).toBe(200);
  expect(response.data?.success).toBe(true);
  expect(response.data?.data?.qrDataUri).toMatch(/^data:image\/png;base64,/);
  expect(response.data?.data?.qrVerificationUrl).toContain(encodeURIComponent(certificateId));
  return response.data.data;
}

test('live API completes isolated certificate lifecycle and blockchain verification', async ({ page }) => {
  const runId = process.env.BLOCKCERT_LIVE_E2E_RUN_ID;
  expect(runId).toMatch(/^[A-F0-9]{12}$/);

  await signIn(page, 'department-staff');
  const [studentsResponse, coursesResponse] = await Promise.all([
    apiRequest(page, '/api/students?limit=100'),
    apiRequest(page, '/api/courses'),
  ]);
  expect(studentsResponse.status).toBe(200);
  expect(coursesResponse.status).toBe(200);
  const student = studentsResponse.data.data.find((record) => record.name === 'Live E2E Student');
  const course = coursesResponse.data.data.find((record) => record.courseName === 'Live E2E Computing');
  expect(student?._id).toBeTruthy();
  expect(course?._id).toBeTruthy();
  const ids = { studentId: student._id, courseId: course._id };
  const certificateIds = {
    original: `BCERT-LIVE-E2E-${runId}-ORIGINAL`,
    replacement: `BCERT-LIVE-E2E-${runId}-REPLACEMENT`,
    revoke: `BCERT-LIVE-E2E-${runId}-REVOKE`,
    reject: `BCERT-LIVE-E2E-${runId}-REJECT`,
  };

  for (const certificateId of Object.values(certificateIds)) {
    await prepareCertificate(page, ids, certificateId);
  }

  const staffApproval = await apiRequest(page, `/api/certificates/${certificateIds.original}/approve`, 'POST', {});
  expect(staffApproval.status).toBe(403);
  const staffRejection = await apiRequest(page, `/api/certificates/${certificateIds.reject}/reject`, 'POST', {
    reason: 'This department staff request must be denied.',
  });
  expect(staffRejection.status).toBe(403);
  const staffIssuance = await apiRequest(page, '/api/certificates/confirm', 'POST', {
    certificateId: certificateIds.original,
  });
  expect(staffIssuance.status).toBe(403);
  const staffRevocation = await apiRequest(page, `/api/certificates/${certificateIds.original}/revoke`, 'POST', {
    reason: 'This department staff request must be denied.',
  });
  expect(staffRevocation.status).toBe(403);
  const staffAudit = await apiRequest(page, '/api/dashboard/audit-logs');
  expect(staffAudit.status).toBe(403);

  await signIn(page, 'outside-department-admin');
  const crossDepartmentRead = await apiRequest(page, `/api/certificates/${certificateIds.original}`);
  expect(crossDepartmentRead.status).toBe(404);
  const outsideCollegeRead = await apiRequest(page, `/api/certificates/${certificateIds.original}/pdf`);
  expect(outsideCollegeRead.status).toBe(404);

  await signIn(page, 'outside-college-admin');
  const crossCollegeRead = await apiRequest(page, `/api/certificates/${certificateIds.original}`);
  expect(crossCollegeRead.status).toBe(404);

  await signIn(page, 'department-admin');
  for (const certificateId of [certificateIds.original, certificateIds.replacement, certificateIds.revoke]) {
    const approved = await apiRequest(page, `/api/certificates/${certificateId}/approve`, 'POST', {});
    expect(approved.status, JSON.stringify(approved.data)).toBe(200);
    expect(approved.data.data.lifecycleStatus).toBe('APPROVED');
  }
  const rejected = await apiRequest(page, `/api/certificates/${certificateIds.reject}/reject`, 'POST', {
    reason: 'Disposable E2E rejection path.',
  });
  expect(rejected.status, JSON.stringify(rejected.data)).toBe(200);
  expect(rejected.data.data.lifecycleStatus).toBe('REJECTED');

  const competingIssuances = await Promise.all([
    apiRequest(page, '/api/certificates/confirm', 'POST', { certificateId: certificateIds.original }),
    apiRequest(page, '/api/certificates/confirm', 'POST', { certificateId: certificateIds.original }),
  ]);
  const successfulOriginalIssues = competingIssuances.filter((issued) => issued.status === 200);
  expect(successfulOriginalIssues).toHaveLength(1);
  for (const issued of competingIssuances.filter((result) => result.status !== 200)) {
    expect([202, 409]).toContain(issued.status);
  }
  for (const issued of successfulOriginalIssues) {
    expect(issued.data.success).toBe(true);
    expect(issued.data.data.lifecycleStatus).toBe('ISSUED');
    expect(issued.data.data.transactionHash).toMatch(/^0x[a-fA-F0-9]{64}$/);
    expect(issued.data.data.blockNumber).toBeGreaterThan(0);
  }

  for (const certificateId of [certificateIds.replacement, certificateIds.revoke]) {
    const issued = await apiRequest(page, '/api/certificates/confirm', 'POST', { certificateId });
    expect(issued.status, JSON.stringify(issued.data)).toBe(200);
    expect(issued.data.success).toBe(true);
    expect(issued.data.data.lifecycleStatus).toBe('ISSUED');
    expect(issued.data.data.transactionHash).toMatch(/^0x[a-fA-F0-9]{64}$/);
    expect(issued.data.data.blockNumber).toBeGreaterThan(0);
  }

  const publicIssued = await apiRequest(page, `/api/verify/${encodeURIComponent(certificateIds.original)}`);
  expect(publicIssued.status).toBe(200);
  expect(publicIssued.data.status).toBe('VERIFIED');
  expect(publicIssued.data.isVerified).toBe(true);
  const publicPayload = JSON.stringify(publicIssued.data);
  for (const privateField of [
    '_id', 'email', 'phone', 'passwordHash', 'studentRef', 'localFilePath', 'pdfUrl', 'ipfsCid', 'encryptionIv',
  ]) {
    expect(publicPayload).not.toContain(`"${privateField}"`);
  }
  expect(publicPayload).not.toContain('/private-uploads/');

  await page.goto(`/verify/${encodeURIComponent(certificateIds.original)}`);
  await expect(page.getByRole('heading', { name: 'VERIFIED' })).toBeVisible();

  await signIn(page, 'student');
  const studentRevocation = await apiRequest(page, `/api/certificates/${certificateIds.original}/revoke`, 'POST', {
    reason: 'Student role must not revoke its own certificate.',
  });
  expect(studentRevocation.status).toBe(403);
  const authorizedPdf = await page.evaluate(async (certificateId) => {
    const response = await fetch(`/api/certificates/${encodeURIComponent(certificateId)}/pdf`, {
      credentials: 'include',
    });
    const bytes = new Uint8Array(await response.arrayBuffer());
    return {
      status: response.status,
      contentType: response.headers.get('content-type'),
      signature: Array.from(bytes.slice(0, 5)),
    };
  }, certificateIds.original);
  expect(authorizedPdf.status).toBe(200);
  expect(authorizedPdf.contentType).toContain('application/pdf');
  expect(authorizedPdf.signature).toEqual([37, 80, 68, 70, 45]);

  await signIn(page, 'student-outsider');
  const unauthorizedPdf = await apiRequest(page, `/api/certificates/${certificateIds.original}/pdf`);
  expect(unauthorizedPdf.status).toBe(404);

  await signIn(page, 'department-admin');
  const superseded = await apiRequest(page, `/api/certificates/${certificateIds.original}/supersede`, 'POST', {
    replacementCertificateId: certificateIds.replacement,
  });
  expect(superseded.status, JSON.stringify(superseded.data)).toBe(200);
  expect(superseded.data.data.lifecycleStatus).toBe('SUPERSEDED');
  await page.goto(`/verify/${encodeURIComponent(certificateIds.original)}`);
  await expect(page.getByRole('heading', { name: 'CERTIFICATE SUPERSEDED' })).toBeVisible();

  const revoked = await apiRequest(page, `/api/certificates/${certificateIds.revoke}/revoke`, 'POST', {
    reason: 'Disposable E2E revocation path.',
  });
  expect(revoked.status, JSON.stringify(revoked.data)).toBe(200);
  expect(revoked.data.data.status).toBe('REVOKED');
  await page.goto(`/verify/${encodeURIComponent(certificateIds.revoke)}`);
  await expect(page.getByRole('heading', { name: 'CERTIFICATE REVOKED' })).toBeVisible();

  const audit = await apiRequest(page, '/api/dashboard/audit-logs');
  expect(audit.status).toBe(200);
  for (const action of [
    'CERTIFICATE_PREPARE',
    'CERTIFICATE_APPROVE',
    'CERTIFICATE_REJECT',
    'CERTIFICATE_ISSUE',
    'CERTIFICATE_SUPERSEDE',
    'CERTIFICATE_REVOKE',
  ]) {
    expect(audit.data.data.some((event) => event.action === action)).toBe(true);
  }
});
