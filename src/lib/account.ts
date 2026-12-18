export type AccessRequest = {
  club: string;
  status: 'pending' | 'rejected' | 'approved';
  reason: string | null;
};
export type RequestRow = {
  id: string;
  email: string;
  name: string | null;
  club: string;
  created: string;
};
export type AccountData = {
  admin: boolean;
  eligible: boolean;
  request: AccessRequest | null;
  queue: RequestRow[];
  history: {
    id: string;
    event: string;
    team: string;
    status: string;
    payment: string;
    title: string;
    day: string;
    slug: string | null;
  }[];
};

export function safeNext(target: string | null, fallback = '/account') {
  if (
    !target ||
    !target.startsWith('/') ||
    /[\\\x00-\x1F\x7F]/.test(target) ||
    target.startsWith('//')
  )
    return fallback;
  try {
    const parsed = new URL(target, 'https://internal.invalid');
    if (
      parsed.origin !== 'https://internal.invalid' ||
      parsed.pathname.startsWith('//') ||
      /^\/(?:auth|login|reset-password)(\/|$)/.test(parsed.pathname)
    )
      return fallback;
    return parsed.pathname + parsed.search + parsed.hash;
  } catch {
    return fallback;
  }
}
export function validatePassword(value: string, repeat: string, en = false) {
  if (value.length < 12)
    return en ? 'Use at least 12 characters.' : 'Mật khẩu cần ít nhất 12 ký tự.';
  if (value !== repeat) return en ? 'Passwords do not match.' : 'Hai mật khẩu chưa trùng khớp.';
  return '';
}
export function authMessage(error: unknown, en = false) {
  const code = typeof error === 'object' && error && 'code' in error ? String(error.code) : '';
  const messages: Record<string, [string, string]> = {
    email_address_not_authorized: [
      'Chưa cấu hình gửi email cho người dùng ngoài nhóm. Vui lòng liên hệ quản trị viên.',
      'Email delivery is not available yet. Contact the administrator.',
    ],
    email_not_confirmed: [
      'Kiểm tra email xác nhận hoặc yêu cầu gửi lại bên dưới.',
      'Check your email or resend confirmation below.',
    ],
    over_email_send_rate_limit: [
      'Bạn vừa yêu cầu gửi thư. Hãy thử lại sau ít phút.',
      'Too many messages. Please try again later.',
    ],
    over_request_rate_limit: ['Vui lòng thử lại sau ít phút.', 'Please try again later.'],
    otp_expired: [
      'Mã đã hết hạn hoặc không đúng. Hãy yêu cầu mã mới.',
      'Invalid or expired code. Request another one.',
    ],
    same_password: ['Hãy chọn mật khẩu khác mật khẩu cũ.', 'Choose a different password.'],
    weak_password: ['Hãy chọn mật khẩu mạnh hơn.', 'Choose a stronger password.'],
    invalid_current_password: ['Mật khẩu hiện tại chưa đúng.', 'Incorrect current password.'],
    invalid_credentials: ['Email hoặc mật khẩu không đúng.', 'Incorrect email or password.'],
    mfa_verification_failed: [
      'Mã xác thực không đúng hoặc đã hết hạn.',
      'Invalid or expired authenticator code.',
    ],
    reauthentication_needed: [
      'Đăng nhập lại trước khi đổi mật khẩu.',
      'Please sign in again to change your password.',
    ],
  };
  return (
    messages[code]?.[en ? 1 : 0] ||
    (en
      ? 'Could not complete this request. Please try again.'
      : 'Chưa thực hiện được. Vui lòng kiểm tra thông tin và thử lại.')
  );
}
export async function authSettings() {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
  if (!url || !key) return null;
  const res = await fetch(url + '/auth/v1/settings', {
    headers: { apikey: key },
    cache: 'no-store',
    signal: AbortSignal.timeout(8000),
  });
  if (!res.ok) return null;
  const settings = await res.json();
  return {
    google: settings.external?.google === true,
    confirm: settings.mailer_autoconfirm === false,
  };
}

export function profileFields(meta?: Record<string, unknown>): Record<string, string> {
  return Object.fromEntries(
    Object.entries(meta ?? {}).filter(
      (entry): entry is [string, string] => typeof entry[1] === 'string'
    )
  );
}
