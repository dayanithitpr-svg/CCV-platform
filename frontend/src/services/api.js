import { buildApiUrl, resolveApiBase } from './apiBase.js';

const API_BASE = resolveApiBase(import.meta.env.VITE_API_BASE_URL, {
  production: import.meta.env.PROD,
  pageOrigin: window.location.origin,
});
export const apiUrl = (endpoint) => buildApiUrl(API_BASE, endpoint);

let csrfToken = null;
let csrfRequest = null;
let refreshRequest = null;
const NO_AUTO_REFRESH = new Set(['/auth/csrf', '/auth/login', '/auth/refresh']);

async function getCsrfToken() {
  if (csrfToken) return csrfToken;
  if (csrfRequest) return csrfRequest;

  csrfRequest = (async () => {
    const response = await fetch(apiUrl('/auth/csrf'), {
      method: 'GET',
      credentials: 'include',
      cache: 'no-store',
      headers: { Accept: 'application/json' },
    });
    const result = await response.json().catch(() => ({}));
    if (!response.ok || typeof result.data?.csrfToken !== 'string') {
      throw new Error(result.message || 'Session security token could not be initialized.');
    }
    csrfToken = result.data.csrfToken;
    return csrfToken;
  })();

  try {
    return await csrfRequest;
  } finally {
    csrfRequest = null;
  }
}

async function fetchApi(endpoint, config = {}) {
  const method = (config.method || 'GET').toUpperCase();
  const headers = { ...(config.headers || {}) };
  if (!['GET', 'HEAD', 'OPTIONS'].includes(method)) {
    headers['X-CSRF-Token'] = await getCsrfToken();
  }

  return fetch(apiUrl(endpoint), {
    ...config,
    method,
    headers,
    credentials: 'include',
  });
}

async function refreshSession() {
  if (refreshRequest) return refreshRequest;

  const performRefresh = async () => {
    const response = await fetchApi('/auth/refresh', {
      method: 'POST',
      headers: { Accept: 'application/json' },
      body: JSON.stringify({}),
    });
    const result = await response.json().catch(() => ({}));
    if (!response.ok || !result.data?.authenticated) {
      csrfToken = null;
      return { authenticated: false, expired: response.status === 401 };
    }
    if (result.data.user) {
      window.dispatchEvent(new CustomEvent('blockcert:session-refreshed', { detail: result.data.user }));
    }
    return { authenticated: true, user: result.data.user || null, expired: false };
  };

  const lockManager = globalThis.navigator?.locks;
  if (!lockManager?.request) return { authenticated: false, expired: true };
  refreshRequest = lockManager.request('blockcert-auth-refresh', { mode: 'exclusive' }, performRefresh);

  try {
    return await refreshRequest;
  } catch {
    csrfToken = null;
    return { authenticated: false, expired: false };
  } finally {
    refreshRequest = null;
  }
}

async function initializeSession() {
  const currentResponse = await fetchApi('/auth/me', { headers: { Accept: 'application/json' } });
  if (currentResponse.ok) {
    const currentResult = await currentResponse.json().catch(() => ({}));
    return { success: true, data: { authenticated: true, user: currentResult.data } };
  }
  if (currentResponse.status !== 401) {
    const failure = await currentResponse.json().catch(() => ({}));
    const error = new Error(failure.message || 'Session could not be checked.');
    error.status = currentResponse.status;
    throw error;
  }

  const refreshed = await refreshSession();
  if (!refreshed.authenticated) {
    return { success: true, data: { authenticated: false }, sessionExpired: refreshed.expired };
  }

  const retryResponse = await fetchApi('/auth/me', { headers: { Accept: 'application/json' } });
  const retryResult = await retryResponse.json().catch(() => ({}));
  if (!retryResponse.ok) {
    const error = new Error(retryResult.message || 'Session could not be restored.');
    error.status = retryResponse.status;
    throw error;
  }
  return { success: true, data: { authenticated: true, user: refreshed.user || retryResult.data } };
}

async function fetchWithSession(endpoint, config = {}) {
  let response = await fetchApi(endpoint, config);
  if (response.status !== 401 || NO_AUTO_REFRESH.has(endpoint)) return response;

  if ((await refreshSession()).authenticated) {
    response = await fetchApi(endpoint, config);
    return response;
  }

  window.dispatchEvent(new Event('blockcert:session-expired'));
  return response;
}

async function downloadAuthenticatedFile(endpoint, fallbackFilename = 'download') {
  const response = await fetchWithSession(endpoint, { headers: { Accept: 'application/pdf, application/json' } });
  if (!response.ok) {
    const contentType = response.headers.get('content-type') || '';
    const payload = contentType.includes('application/json')
      ? await response.json().catch(() => ({}))
      : { message: await response.text().catch(() => '') };
    throw new Error(payload.message || 'Download could not be completed.');
  }

  const disposition = response.headers.get('content-disposition') || '';
  const filenameMatch = disposition.match(/filename="?([^";]+)"?/i);
  const filename = filenameMatch?.[1] || fallbackFilename;
  const objectUrl = URL.createObjectURL(await response.blob());
  const anchor = document.createElement('a');
  anchor.href = objectUrl;
  anchor.download = filename;
  document.body.appendChild(anchor);
  anchor.click();
  anchor.remove();
  window.setTimeout(() => URL.revokeObjectURL(objectUrl), 1000);
}

export async function apiRequest(endpoint, method = 'GET', data = null) {
  const config = {
    method,
    headers: { Accept: 'application/json' },
  };

  if (data !== null && data !== undefined) {
    config.headers['Content-Type'] = 'application/json';
    config.body = JSON.stringify(data);
  }

  const response = await fetchWithSession(endpoint, config);
  const result = await response.json().catch(() => ({}));

  if (!response.ok) {
    const error = new Error(result.message || 'API request failed');
    error.status = response.status;
    error.data = result;

    throw error;
  }

  return result;
}

// Real Auth API
export const authApi = {
  register: (data) => apiRequest('/auth/register', 'POST', data),
  verifyOtp: (data) => apiRequest('/auth/verify-otp', 'POST', data),
  resendVerificationOtp: (data) => apiRequest('/auth/resend-verification-otp', 'POST', data),
  verifyEmail: (data) => apiRequest('/auth/verify-email', 'POST', data),
  login: (credentials) => apiRequest('/auth/login', 'POST', credentials),
  refresh: () => apiRequest('/auth/refresh', 'POST', {}),
  initializeSession,
  forgotPassword: (data) => apiRequest('/auth/forgot-password', 'POST', data),
  resetPassword: (data) => apiRequest('/auth/reset-password', 'POST', data),
  setupPassword: (data) => apiRequest('/auth/setup-password', 'POST', data),
  getMe: () => apiRequest('/auth/me', 'GET'),
  logout: () => apiRequest('/auth/logout', 'POST'),
};

// Colleges API
export const collegeApi = {
  getAll: (params = '') => apiRequest(`/colleges?${params}`, 'GET'),
  getById: (id) => apiRequest(`/colleges/${id}`, 'GET'),
  create: (data) => apiRequest('/colleges', 'POST', data),
  createAdmin: (collegeId, data) => apiRequest(`/colleges/${collegeId}/admin`, 'POST', data),
  resendAdminInvitation: (collegeId, data) => apiRequest(`/colleges/${collegeId}/admin/resend`, 'POST', data),
};

// Departments API
export const departmentApi = {
  getAll: (params = '') => apiRequest(`/departments?${params}`, 'GET'),
  create: (data) => apiRequest('/departments', 'POST', data),
  getUsers: (departmentId) => apiRequest(`/departments/${encodeURIComponent(departmentId)}/users`, 'GET'),
  createUser: (departmentId, data) => apiRequest(`/departments/${encodeURIComponent(departmentId)}/users`, 'POST', data),
  resendUserInvitation: (departmentId, userId) => apiRequest(`/departments/${encodeURIComponent(departmentId)}/users/${encodeURIComponent(userId)}/resend`, 'POST', {}),
};

// Students API
export const studentApi = {
  getAll: (params = '') => apiRequest(`/students?${params}`, 'GET'),
  getById: (id) => apiRequest(`/students/${id}`, 'GET'),
  create: (data) => apiRequest('/students', 'POST', data),
  importCsv: (data) => apiRequest('/students/import', 'POST', data),
  update: (id, data) => apiRequest(`/students/${id}`, 'PUT', data),
  delete: (id) => apiRequest(`/students/${id}`, 'DELETE'),
};

// Courses API
export const courseApi = {
  getAll: (params = '') => apiRequest(`/courses?${params}`, 'GET'),
  getById: (id) => apiRequest(`/courses/${id}`, 'GET'),
  create: (data) => apiRequest('/courses', 'POST', data),
  update: (id, data) => apiRequest(`/courses/${id}`, 'PUT', data),
  delete: (id) => apiRequest(`/courses/${id}`, 'DELETE'),
};

// Certificates API
export const certificateApi = {
  getAll: (params = '') => apiRequest(`/certificates?${params}`, 'GET'),
  getById: (id) => apiRequest(`/certificates/${id}`, 'GET'),
  prepare: (data) => apiRequest('/certificates/prepare', 'POST', data),
  approve: (id) => apiRequest(`/certificates/${encodeURIComponent(id)}/approve`, 'POST', {}),
  reject: (id, data) => apiRequest(`/certificates/${encodeURIComponent(id)}/reject`, 'POST', data),
  confirm: (data) => apiRequest('/certificates/confirm', 'POST', data),
  revoke: (id, data) => apiRequest(`/certificates/${encodeURIComponent(id)}/revoke`, 'POST', data),
  supersede: (id, data) => apiRequest(`/certificates/${encodeURIComponent(id)}/supersede`, 'POST', data),
  downloadPdf: (id) => downloadAuthenticatedFile(`/certificates/${encodeURIComponent(id)}/pdf`, `${id}.pdf`),
};

// Merkle Batches API
export const batchApi = {
  getAll: (params = '') => apiRequest(`/batches?${params}`, 'GET'),
  getById: (batchId) => apiRequest(`/batches/${batchId}`, 'GET'),
  create: (data) => apiRequest('/batches', 'POST', data),
  generateRoot: (batchId) => apiRequest(`/batches/${batchId}/generate-root`, 'POST'),
  anchor: (batchId, data) => apiRequest(`/batches/${batchId}/anchor`, 'POST', data),
};

// Public Verification API
export const verifyApi = {
  verify: (certificateId) => apiRequest(`/verify/${encodeURIComponent(certificateId)}`, 'GET'),
};

// Document Upload & IPFS API
export const documentApi = {
  upload: async (formData) => {
    const response = await fetchWithSession('/documents/upload', {
      method: 'POST',
      body: formData,
    });
    const result = await response.json();
    if (!response.ok) throw new Error(result.message || 'Document upload failed');
    return result;
  },
  getByStudent: (studentId) => apiRequest(`/documents/student/${studentId}`, 'GET'),
  verifyFile: async (formData) => {
    const response = await fetchWithSession('/documents/verify-file', {
      method: 'POST',
      body: formData,
    });
    const result = await response.json();
    if (!response.ok) throw new Error(result.message || 'File verification failed');
    return result;
  },
  download: (downloadUrl, filename = 'academic-document') => downloadAuthenticatedFile(downloadUrl, filename),
};

// Dashboard Stats API
export const dashboardApi = {
  getStats: () => apiRequest('/dashboard/stats', 'GET'),
};

export const settingsApi = {
  get: () => apiRequest('/settings', 'GET'),
  update: (data) => apiRequest('/settings', 'PUT', data),
};
