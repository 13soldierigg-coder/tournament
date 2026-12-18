import { NextRequest, NextResponse } from 'next/server';
import { createClient } from './server';
import { safeNext } from '@/lib/account';
export async function finishAuth(
  request: NextRequest,
  recovery = false,
  verification?: { token_hash: string; type: 'recovery' | 'signup' }
) {
  const code = request.nextUrl.searchParams.get('code');
  let path = '/login?notice=expired';
  let recoveryUser = '';
  if (code || verification) {
    const db = await createClient();
    try {
      const { data, error } = verification
        ? await db.auth.verifyOtp(verification)
        : await db.auth.exchangeCodeForSession(code!);
      if (
        !error &&
        data.user &&
        (verification || !recovery || ('redirectType' in data && data.redirectType === 'recovery'))
      ) {
        if (recovery) recoveryUser = data.user.id;
        const next = recovery
          ? '/reset-password'
          : safeNext(request.cookies.get('vt-next')?.value || null);
        const mfa =
          data.user.factors?.some((f) => f.status === 'verified' && f.factor_type === 'totp') ||
          data.user.app_metadata?.role === 'admin';
        path = mfa ? '/account?verify=1&next=' + encodeURIComponent(next) : next;
      }
    } catch {
      /* No code or token in the error page. */
    }
  }
  const response = NextResponse.redirect(new URL(path, request.nextUrl.origin), 303);
  response.headers.set('Cache-Control', 'private, no-store');
  response.headers.set('Referrer-Policy', 'no-referrer');
  response.cookies.set('vt-next', '', { maxAge: 0, path: '/auth' });
  response.cookies.set('vt-reset', recoveryUser, {
    path: '/reset-password',
    httpOnly: true,
    maxAge: recoveryUser ? 600 : 0,
    sameSite: 'lax',
    secure: request.nextUrl.protocol === 'https:',
  });
  return response;
}
