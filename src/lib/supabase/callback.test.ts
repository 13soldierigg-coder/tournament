// @vitest-environment node
import { vi, it, expect, beforeEach } from 'vitest';
import { NextRequest } from 'next/server';
import { POST } from '@/app/auth/verify/route';
import { finishAuth } from './callback';
const auth = vi.hoisted(() => ({ exchangeCodeForSession: vi.fn(), verifyOtp: vi.fn() }));
vi.mock('./server', () => ({ createClient: async () => ({ auth }) }));
const origin = 'https://example.org';
const req = () =>
  new NextRequest(origin + '/auth/callback?code=test', {
    headers: { cookie: 'vt-next=%2Faccount%3Ftab%3Dme' },
  });
const confirm = (type: string, from = origin) =>
  POST(
    new NextRequest(origin + '/auth/verify', {
      method: 'POST',
      headers: { origin: from, 'content-type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({ type, token_hash: 'a'.repeat(64) }),
    })
  );
beforeEach(() => vi.resetAllMocks());
it('rejects arbitrary token types and cross-origin form submission', async () => {
  expect((await confirm('invite')).status).toBe(400);
  expect((await confirm('signup', 'https://example.net')).status).toBe(403);
  expect(auth.verifyOtp).not.toHaveBeenCalled();
});
it('never forwards invalid codes or upstream messages', async () => {
  auth.exchangeCodeForSession.mockRejectedValue(Error('sensitive'));
  const r = await finishAuth(req());
  expect(r.headers.get('location')).toBe(origin + '/login?notice=expired');
  expect(r.headers.get('cache-control')).toContain('no-store');
  expect(r.cookies.get('vt-reset')?.value).toBe('');
});
it('only accepts an actual recovery verifier for the PKCE reset route', async () => {
  auth.exchangeCodeForSession.mockResolvedValue({
    data: { user: { id: 'test' }, redirectType: null },
  });
  expect((await finishAuth(req(), true)).headers.get('location')).toBe(
    origin + '/login?notice=expired'
  );
  expect((await finishAuth(req())).headers.get('location')).toBe(origin + '/account?tab=me');
  auth.exchangeCodeForSession.mockResolvedValue({
    data: { user: { id: 'test' }, redirectType: 'recovery' },
  });
  expect((await finishAuth(req(), true)).headers.get('location')).toBe(origin + '/reset-password');
});
it('routes recovery through MFA and limits the reset marker', async () => {
  auth.verifyOtp.mockResolvedValue({
    data: { user: { id: 'test', factors: [{ status: 'verified', factor_type: 'totp' }] } },
  });
  const r = await confirm('recovery');
  expect(r.headers.get('location')).toBe(origin + '/account?verify=1&next=%2Freset-password');
  expect(r.cookies.get('vt-reset')).toMatchObject({
    value: 'test',
    httpOnly: true,
    path: '/reset-password',
    maxAge: 600,
    secure: true,
  });
});
it('confirms a signup and does not enable password reset', async () => {
  auth.verifyOtp.mockResolvedValue({ data: { user: { id: 'athlete' } } });
  const r = await confirm('signup');
  expect(r.headers.get('location')).toBe(origin + '/account');
  expect(r.cookies.get('vt-reset')?.value).toBe('');
});
