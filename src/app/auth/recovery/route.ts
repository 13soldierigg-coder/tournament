import { NextRequest } from 'next/server';
import { finishAuth } from '@/lib/supabase/callback';
export function GET(request: NextRequest) {
  return finishAuth(request, true);
}
