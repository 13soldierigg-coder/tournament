import { render, screen, fireEvent } from '@testing-library/react';
import { vi, it, expect } from 'vitest';
import { SecondFactor } from './SecondFactor';
import { safeNext, profileFields, validatePassword } from '@/lib/account';
const db = vi.hoisted(() => ({
  rpc: vi.fn(),
  auth: {
    signInWithOtp: vi.fn(),
    verifyOtp: vi.fn(),
    mfa: { listFactors: vi.fn(), challengeAndVerify: vi.fn() },
  },
}));
vi.mock('@/lib/supabase/client', () => ({ createClient: () => db }));
it('rejects redirects outside the app and authentication loops', () => {
  for (const url of [
    '//elsewhere',
    'https://elsewhere',
    '/a/..//elsewhere',
    '/\\elsewhere',
    '/login',
    '/auth/recovery',
    '/reset-password',
  ])
    expect(safeNext(url)).toBe('/account');
  expect(safeNext('/tournaments/cup?event=ms')).toBe('/tournaments/cup?event=ms');
});
it('ignores malformed profile fields and enforces password confirmation', () => {
  expect(profileFields({ name: 'An', phone: { test: 'x' } })).toEqual({ name: 'An' });
  expect(validatePassword('short', 'short')).toBeTruthy();
  expect(validatePassword('123456789123', 'wrong')).toBeTruthy();
  expect(validatePassword('123456789123', '123456789123')).toBe('');
});
it('does not activate an admin if the second factor fails', async () => {
  const email = 'test@example.org';
  db.auth.signInWithOtp.mockResolvedValue({});
  db.auth.verifyOtp.mockResolvedValue({ data: { user: { email } } });
  db.auth.mfa.listFactors.mockResolvedValue({ data: { totp: [{ id: 'test-factor' }] } });
  db.auth.mfa.challengeAndVerify.mockResolvedValue({ error: { code: 'mfa_verification_failed' } });
  render(<SecondFactor email={email} en setup />);
  fireEvent.click(screen.getByText('Send code'));
  fireEvent.change(await screen.findByLabelText('Email code'), { target: { value: '123456' } });
  expect(db.auth.signInWithOtp).toHaveBeenCalledWith(
    expect.objectContaining({
      email,
      options: expect.objectContaining({ shouldCreateUser: false }),
    })
  );
  fireEvent.click(screen.getByText('Verify'));
  fireEvent.change(await screen.findByLabelText('6-digit authenticator code'), {
    target: { value: '123456' },
  });
  fireEvent.click(screen.getByText('Verify'));
  expect(await screen.findByRole('alert')).toHaveTextContent('Invalid or expired');
  expect(db.rpc).not.toHaveBeenCalled();
});
