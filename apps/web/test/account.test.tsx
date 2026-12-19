import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { createMemoryRouter, RouterProvider } from 'react-router';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { routes } from '../src/app/routes.tsx';
import { useAccount } from '../src/features/account/accountStore.ts';
import type { Profile } from '../src/features/account/accountStore.ts';
import * as identity from '../src/features/account/identity.ts';

vi.mock('../src/features/account/identity.ts', async (original) => ({
  ...(await original<typeof identity>()),
  login: vi.fn(), register: vi.fn(), recover: vi.fn(), changePassword: vi.fn(),
  replaceRecoveryCodes: vi.fn(), logout: vi.fn(),
}));
const api = vi.mocked(identity);

const profile: Profile = {
  id: '1', username: 'alice', avatar: 'knight', rating: 1200, created_at: '2026-12-19T12:00:00Z',
};
const signIn = () => useAccount.setState({ status: 'signedIn', profile });

function open(path: string) {
  render(<RouterProvider router={createMemoryRouter(routes, { initialEntries: [path] })} />);
  return userEvent.setup();
}

beforeEach(() => {
  vi.resetAllMocks();
  useAccount.setState({ status: 'signedOut', profile: null });
});

describe('registration', () => {
  it('asks for no email and insists that the codes are saved', async () => {
    api.register.mockImplementation(async () => {
      signIn(); // the session starts before the codes are returned
      await Promise.resolve();
      return ['AAAA-BBBB-CCCC-DDDD'];
    });
    const user = open('/register');
    expect(screen.queryByLabelText(/email/i)).toBeNull();
    await user.type(screen.getByLabelText('Username'), 'alice');
    await user.type(screen.getByLabelText('Password'), 'long enough');
    await user.click(screen.getByRole('button', { name: 'Create account' }));
    expect(await screen.findByText('AAAA-BBBB-CCCC-DDDD')).toBeTruthy();
    expect(api.register).toHaveBeenCalledWith('alice', 'long enough');
    const next = screen.getByRole('button', { name: 'Continue' });
    expect(next.hasAttribute('disabled')).toBe(true);
    await user.click(screen.getByRole('checkbox'));
    await user.click(next);
    expect(screen.getByRole('heading', { name: 'alice' })).toBeTruthy();
  });
  it('shows why it failed and keeps the form', async () => {
    api.register.mockRejectedValue(new identity.IdentityError('That username is not available.'));
    const user = open('/register');
    await user.type(screen.getByLabelText('Username'), 'alice');
    await user.type(screen.getByLabelText('Password'), 'long enough');
    await user.click(screen.getByRole('button', { name: 'Create account' }));
    expect((await screen.findByRole('alert')).textContent).toBe('That username is not available.');
    expect((screen.getByLabelText('Username') as HTMLInputElement).value).toBe('alice');
  });
});

describe('login and recovery', () => {
  it('logs in and moves on to the account', async () => {
    api.login.mockImplementation(async () => signIn());
    const user = open('/login');
    await user.type(screen.getByLabelText('Username'), 'alice');
    await user.type(screen.getByLabelText('Password'), 'secret-pw{Enter}');
    expect(await screen.findByRole('heading', { name: 'alice' })).toBeTruthy();
    expect(api.login).toHaveBeenCalledWith('alice', 'secret-pw');
  });
  it('can show the typed password', async () => {
    const user = open('/login');
    const field = screen.getByLabelText('Password');
    expect(field.getAttribute('type')).toBe('password');
    await user.click(screen.getByRole('button', { name: 'Show password' }));
    expect(field.getAttribute('type')).toBe('text');
  });
  it('sends code and new password', async () => {
    api.recover.mockImplementation(async () => signIn());
    const user = open('/recover');
    await user.type(screen.getByLabelText('Username'), 'alice');
    await user.type(screen.getByLabelText('Recovery code'), 'CODE');
    await user.type(screen.getByLabelText('New password'), 'brand new pw');
    await user.click(screen.getByRole('button', { name: 'Set password and log in' }));
    expect(api.recover).toHaveBeenCalledWith('alice', 'CODE', 'brand new pw');
  });
});

describe('account page', () => {
  it('sends visitors without a session to the login', () => {
    open('/account');
    expect(screen.getByRole('heading', { name: 'Log in' })).toBeTruthy();
  });
  it('changes the password and logs out', async () => {
    signIn();
    const user = open('/account');
    await user.click(screen.getByText('Change password', { selector: 'summary' }));
    await user.type(screen.getByLabelText('Current password'), 'old one');
    await user.type(screen.getByLabelText('New password'), 'brand new pw');
    await user.click(screen.getByRole('button', { name: 'Change password' }));
    expect(api.changePassword).toHaveBeenCalledWith('alice', 'old one', 'brand new pw');
    expect(await screen.findByText('Password changed.')).toBeTruthy();
    api.logout.mockResolvedValue();
    await user.click(screen.getByRole('button', { name: 'Log out everywhere' }));
    expect(api.logout).toHaveBeenCalledWith(true);
  });
  it('explains when accounts are not available', () => {
    useAccount.setState({ status: 'unavailable', profile: null });
    open('/login');
    expect(screen.getByText(/not available in this copy/)).toBeTruthy();
    expect(screen.queryByRole('link', { name: 'Log in' })).toBeNull();
  });
});
