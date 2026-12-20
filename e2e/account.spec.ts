import { expect, forgetAttempts, test } from './helpers.ts';
import { newName } from '../supabase/tests/local.ts';

const PASSWORD = 'a long enough phrase';
const CHANGED = 'another long phrase';

test('register, log out, log in, recover and change the password', async ({ page }) => {
  forgetAttempts();
  const name = newName();
  await page.goto('/#/register');
  await page.getByLabel('Username').fill(name);
  await page.getByLabel('Password', { exact: true }).fill(PASSWORD);
  await page.getByRole('button', { name: 'Create account' }).click();
  await expect(page.getByRole('heading', { name: 'Save your recovery codes' })).toBeVisible();
  const code = await page.getByRole('listitem').first().innerText();
  await page.getByLabel('I have saved these codes').check();
  await page.getByRole('button', { name: 'Continue' }).click();
  await expect(page.getByRole('heading', { name })).toBeVisible();

  await page.reload();
  await expect(page.getByRole('heading', { name })).toBeVisible();
  await page.getByRole('button', { name: 'Log out', exact: true }).click();

  const login = async (password: string) => {
    await expect(page.getByRole('heading', { name: 'Log in' })).toBeVisible();
    await page.getByLabel('Username').fill(name);
    await page.getByLabel('Password', { exact: true }).fill(password);
    await page.getByRole('button', { name: 'Log in' }).click();
  };
  await login('not the password');
  await expect(page.getByRole('alert')).toHaveText('The username or password is not correct.');

  await page.getByRole('link', { name: 'Forgot your password?' }).click();
  await expect(page.getByRole('heading', { name: 'Set a new password' })).toBeVisible();
  await page.getByLabel('Username').fill(name);
  await page.getByLabel('Recovery code').fill(code.toLowerCase());
  await page.getByLabel('New password', { exact: true }).fill(CHANGED);
  await page.getByRole('button', { name: 'Set password and log in' }).click();
  await expect(page.getByRole('heading', { name })).toBeVisible();

  await page.getByText('Change password').first().click();
  await page.getByLabel('Current password', { exact: true }).fill(CHANGED);
  await page.getByLabel('New password', { exact: true }).fill(PASSWORD);
  await page.getByRole('button', { name: 'Change password' }).click();
  await expect(page.getByRole('status').filter({ hasText: 'Password changed.' })).toBeVisible();
  await page.getByRole('button', { name: 'Log out', exact: true }).click();
  await login(PASSWORD);
  await expect(page.getByRole('heading', { name })).toBeVisible();
});
