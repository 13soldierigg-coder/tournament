import { NextRequest, NextResponse } from 'next/server';
import { finishAuth } from '@/lib/supabase/callback';
export async function POST(request: NextRequest) {
  if (
    request.headers.get('origin') !== request.nextUrl.origin ||
    !request.headers.get('content-type')?.startsWith('application/x-www-form-urlencoded')
  )
    return new NextResponse(null, { status: 403 });
  const body = await request.formData();
  const type = body.get('type'),
    token_hash = body.get('token_hash');
  if (
    (type !== 'recovery' && type !== 'signup') ||
    typeof token_hash !== 'string' ||
    !/^[A-Za-z0-9_-]{32,256}$/.test(token_hash)
  )
    return new NextResponse(null, { status: 400 });
  return finishAuth(request, type === 'recovery', { token_hash, type });
}
