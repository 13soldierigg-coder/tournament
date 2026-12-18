import { cookies } from 'next/headers';
import { createClient } from '@/lib/supabase/server';
import { AuthFlow } from '@/components/auth/AuthFlow';
import { redirect } from 'next/navigation';
export default async function Page() {
  const marker = (await cookies()).get('vt-reset')?.value;
  if (!marker) redirect('/forgot-password');
  const db = await createClient();
  const { data } = await db.auth.getUser();
  if (data.user?.id !== marker) redirect('/login?notice=expired');
  const level = await db.auth.mfa.getAuthenticatorAssuranceLevel();
  if (level.error) redirect('/login?notice=expired');
  if (level.data.nextLevel === 'aal2' && level.data.currentLevel !== 'aal2')
    redirect('/account?verify=1&next=/reset-password');
  return <AuthFlow mode="reset" />;
}
