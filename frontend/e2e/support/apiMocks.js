export const collegeId = '111111111111111111111111';
export const departmentId = '222222222222222222222222';
export const studentId = '333333333333333333333333';
export const courseId = '444444444444444444444444';

export function userFor(role) {
  return {
    _id: '555555555555555555555555',
    name: `E2E ${role.replaceAll('_', ' ')}`,
    email: 'blockcert-e2e@example.invalid',
    role,
    emailVerified: true,
    collegeRef: ['college_admin', 'department_admin', 'department_staff'].includes(role)
      ? { _id: collegeId, collegeName: 'E2E College', collegeCode: 'E2E' }
      : null,
    departmentRef: ['department_admin', 'department_staff'].includes(role)
      ? { _id: departmentId, departmentName: 'E2E Department', departmentCode: 'E2E', college: collegeId }
      : null,
    studentRef: role === 'student'
      ? { _id: studentId, registerNumber: 'E2E-REG-1', institution: 'E2E College', department: 'E2E Department', batch: '2026' }
      : null,
  };
}

export function certificate(overrides = {}) {
  return {
    _id: '666666666666666666666666',
    certificateId: 'BCERT-E2E-1',
    student: { _id: studentId, name: 'E2E Student' },
    course: { _id: courseId, courseName: 'E2E Computer Science' },
    grade: 'A',
    completionDate: '2026-05-20',
    certificateType: 'Degree Certificate',
    institutionId: 'E2E College',
    status: 'PENDING',
    lifecycleStatus: 'PENDING_APPROVAL',
    verificationStatus: 'PENDING',
    pdfUrl: '/api/certificates/BCERT-E2E-1/pdf',
    ...overrides,
  };
}

export async function installApiMocks(page, {
  user = null,
  certificates = [],
  academic = {},
  verifyResults = {},
  beforeRoute,
  loginResult,
} = {}) {
  const requests = [];
  let records = certificates.map((record) => structuredClone(record));
  let currentUser = user;

  await page.route('**/api/**', async (route) => {
    const request = route.request();
    const url = new URL(request.url());
    const method = request.method();
    const pathname = decodeURIComponent(url.pathname);

    if (beforeRoute && await beforeRoute(route, { method, pathname, url, request, requests })) return;

    const json = (body, status = 200) => route.fulfill({
      status,
      contentType: 'application/json',
      body: JSON.stringify(body),
    });

    if (pathname === '/api/auth/csrf' && method === 'GET') {
      return json({ success: true, data: { csrfToken: 'A'.repeat(43) } });
    }
    if (pathname === '/api/auth/refresh' && method === 'POST') {
      return json(currentUser
        ? { success: true, data: { authenticated: true, user: currentUser } }
        : { success: true, data: { authenticated: false } });
    }

    if (pathname === '/api/auth/me') {
      return currentUser
        ? json({ success: true, data: currentUser })
        : json({ success: false, message: 'Not authorized' }, 401);
    }
    if (pathname === '/api/auth/login' && method === 'POST') {
      requests.push({ method, pathname, csrfToken: request.headers()['x-csrf-token'] || null, authorization: request.headers().authorization || null });
      if (loginResult) {
        if ((loginResult.status || 200) < 400) currentUser = loginResult.body.data || null;
        return json(loginResult.body, loginResult.status || 200);
      }
      if (currentUser) {
        return json({ success: true, data: currentUser });
      }
      return json({ success: false, message: 'Invalid email or password.' }, 401);
    }
    if (pathname === '/api/auth/logout' && method === 'POST') {
      currentUser = null;
      return json({ success: true });
    }

    if (pathname === '/api/dashboard/stats') {
      return json({
        success: true,
        scope: 'department',
        stats: {
          totalStudents: 0,
          totalColleges: 0,
          totalDepartments: 0,
          totalCourses: 0,
          totalIssued: 0,
          activeCertificates: 0,
          pendingCertificates: 0,
          revokedCertificates: 0,
          totalBatches: 0,
        },
        chartData: [],
        recentActivity: [],
      });
    }
    if (pathname === '/api/dashboard/audit-logs') {
      return json({
        success: true,
        count: 1,
        data: [{
          id: 'E2E-AUDIT-1',
          action: 'CERTIFICATE_PREPARE',
          description: 'certificate BCERT-E2E-1',
          actor: 'department_staff',
          phase: 'INTENT',
          status: 'IN_PROGRESS',
          outcomePending: true,
          reconciled: false,
          timestamp: '2026-12-06T00:00:00.000Z',
          category: 'Administrative',
        }],
        verificationEvents: [],
      });
    }

    if (pathname === '/api/colleges') {
      return json({ success: true, data: academic.colleges || [{ _id: collegeId, collegeName: 'E2E College', collegeCode: 'E2E' }] });
    }
    if (pathname === `/api/colleges/${collegeId}`) {
      return json({ success: true, data: { _id: collegeId, collegeName: 'E2E College', collegeCode: 'E2E' } });
    }
    if (pathname === '/api/departments') {
      return json({ success: true, count: 1, data: academic.departments || [{
        _id: departmentId,
        departmentId: 'DEP-E2E-1',
        departmentName: 'E2E Department',
        departmentCode: 'E2E',
        college: { _id: collegeId, collegeName: 'E2E College', collegeCode: 'E2E' },
      }] });
    }
    if (/^\/api\/departments\/[^/]+\/users$/.test(pathname)) {
      if (method === 'POST') {
        const data = request.postDataJSON();
        requests.push({ method, pathname, data, csrfToken: request.headers()['x-csrf-token'] || null, authorization: request.headers().authorization || null });
        return json({ success: true, data: { _id: '777777777777777777777777', ...data, status: 'PENDING' } }, 201);
      }
      return json({ success: true, count: 0, data: [] });
    }

    if (pathname === '/api/students') {
      const rows = academic.students || [];
      return json({ success: true, data: rows, total: rows.length, totalPages: 1, count: rows.length });
    }
    if (pathname === '/api/courses') return json({ success: true, data: academic.courses || [], count: (academic.courses || []).length });
    if (pathname === '/api/batches') return json({ success: true, data: academic.batches || [], count: (academic.batches || []).length });

    if (pathname === '/api/certificates/prepare' && method === 'POST') {
      const data = request.postDataJSON();
      requests.push({ method, pathname, data, csrfToken: request.headers()['x-csrf-token'] || null, authorization: request.headers().authorization || null });
      const draft = certificate({
        certificateId: data.certificateId,
        student: (academic.students || []).find((row) => row._id === data.studentId) || { _id: data.studentId, name: 'E2E Student' },
        course: (academic.courses || []).find((row) => row._id === data.courseId) || { _id: data.courseId, courseName: 'E2E Course' },
        grade: data.grade,
        completionDate: data.completionDate,
        status: 'PENDING',
        lifecycleStatus: 'PENDING_APPROVAL',
        verificationStatus: 'PENDING',
      });
      records.push(draft);
      return json({ success: true, data: { certificateId: data.certificateId, qrVerificationUrl: `/verify/${encodeURIComponent(data.certificateId)}` } });
    }

    if (pathname === '/api/certificates' && method === 'GET') {
      const requestedStatus = url.searchParams.get('status');
      const visible = requestedStatus
        ? records.filter((record) => record.lifecycleStatus === requestedStatus || record.status === requestedStatus)
        : records;
      return json({ success: true, count: visible.length, data: visible });
    }
    if (pathname === '/api/certificates/confirm' && method === 'POST') {
      const data = request.postDataJSON();
      requests.push({ method, pathname, data, csrfToken: request.headers()['x-csrf-token'] || null, authorization: request.headers().authorization || null });
      records = records.map((record) => record.certificateId === data.certificateId
        ? { ...record, status: 'VERIFIED', lifecycleStatus: 'ISSUED', verificationStatus: 'VERIFIED', transactionHash: `0x${'ab'.repeat(32)}`, blockNumber: 10 }
        : record);
      return json({ success: true, data: { certificateId: data.certificateId, lifecycleStatus: 'ISSUED' } });
    }
    if (/^\/api\/certificates\/[^/]+\/pdf$/.test(pathname) && method === 'GET') {
      return route.fulfill({
        status: 200,
        contentType: 'application/pdf',
        headers: { 'content-disposition': 'attachment; filename="BCERT-E2E-1.pdf"' },
        body: Buffer.from('%PDF-1.4 E2E only'),
      });
    }
    if (/^\/api\/certificates\/[^/]+$/.test(pathname) && method === 'GET') {
      const certificateId = pathname.split('/').at(-1);
      const record = records.find((item) => item.certificateId === certificateId);
      return record
        ? json({ success: true, data: record })
        : json({ success: false, message: 'Certificate not found.' }, 404);
    }
    if (/^\/api\/certificates\/[^/]+\/(approve|reject|revoke|supersede)$/.test(pathname) && method === 'POST') {
      const [, , , certificateId, action] = pathname.split('/');
      const data = request.postDataJSON();
      requests.push({ method, pathname, data, csrfToken: request.headers()['x-csrf-token'] || null, authorization: request.headers().authorization || null });
      if (action === 'supersede') {
        records = records.map((record) => record.certificateId === certificateId
          ? { ...record, status: 'SUPERSEDED', lifecycleStatus: 'SUPERSEDED', verificationStatus: 'INVALID', supersededByCertificateId: data.replacementCertificateId }
          : record);
      } else if (action === 'approve') {
        records = records.map((record) => record.certificateId === certificateId
          ? { ...record, status: 'PENDING', lifecycleStatus: 'APPROVED' }
          : record);
      } else if (action === 'reject') {
        records = records.map((record) => record.certificateId === certificateId
          ? { ...record, status: 'PENDING', lifecycleStatus: 'REJECTED', rejectionReason: data.reason }
          : record);
      } else if (action === 'revoke') {
        records = records.map((record) => record.certificateId === certificateId
          ? { ...record, status: 'REVOKED', lifecycleStatus: 'REVOKED', revocationReason: data.reason }
          : record);
      }
      return json({ success: true, data: records.find((record) => record.certificateId === certificateId) || {} });
    }

    if (pathname.startsWith('/api/verify/')) {
      const certificateId = pathname.split('/').at(-1);
      const result = verifyResults[certificateId] || verifyResults.default;
      if (!result) {
        return json({ success: false, isVerified: false, status: 'INVALID', message: 'No certificate record was found.' }, 404);
      }
      return json(result.body, result.status || 200);
    }

    return json({ success: true, count: 0, data: [] });
  });

  return { requests };
}

export async function signInAs(page, role, path) {
  await installApiMocks(page, { user: userFor(role) });
  await page.goto(path);
}
