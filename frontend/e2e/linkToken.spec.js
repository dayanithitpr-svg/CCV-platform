import { expect, test } from '@playwright/test';
import { installApiMocks } from './support/apiMocks.js';

test('reset and invitation links remove bearer tokens from the address bar', async ({ page }) => {
  const token = 'a'.repeat(64);

  await installApiMocks(page);
  await page.goto(`/reset-password?token=${token}`);
  await expect(page).toHaveURL(/\/reset-password$/);
  await expect(page.getByRole('heading', { name: 'Choose New Password' })).toBeVisible();

  await page.goto(`/setup-password#token=${token}`);
  await expect(page).toHaveURL(/\/setup-password$/);
  await expect(page.getByRole('heading', { name: 'Account Password Setup' })).toBeVisible();
});

test('email verification submits its fragment token after removing it from the URL', async ({ page }) => {
  const token = 'b'.repeat(64);
  let submittedToken;
  await installApiMocks(page);
  await page.route('**/api/auth/verify-email', async (route) => {
    submittedToken = route.request().postDataJSON()?.token;
    await route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify({ success: true, message: 'Verification passed.' }),
    });
  });

  await page.goto(`/verify-email#token=${token}`);
  await expect(page.getByText('Verification passed.')).toBeVisible();
  await expect(page).toHaveURL(/\/verify-email$/);
  expect(submittedToken).toBe(token);
});
