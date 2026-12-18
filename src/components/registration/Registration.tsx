'use client';
import { useEffect, useState, useRef } from 'react';
import Link from 'next/link';
import { useParams, useRouter } from 'next/navigation';
import {
  ArrowLeft,
  ArrowRight,
  Check,
  CheckCircle2,
  Clock3,
  Copy,
  CalendarDays,
  MapPin,
  UploadCloud,
  UsersRound,
  UserRound,
  ShieldCheck,
  ScanLine,
  ChevronLeft,
} from 'lucide-react';
import { QRCodeSVG } from 'qrcode.react';
import { useAuth } from '@/lib/context/AuthContext';
import { useLanguage } from '@/i18n';
import { PublicLayout } from '@/components/home/PublicLayout';
import { dates, cover, detailUrl } from '@/components/home/tournaments';
import { isLocal, previewDetails, type Details } from '@/components/tournaments/public/details';
import { getTournamentBySlug } from '@/lib/services/tournamentService';
import { buildVietQRUrl } from '@/lib/services/registrationService';
import { registrationOpen } from '@/lib/registrationWindow';
import { createClient } from '@/lib/supabase/client';
import {
  checkout,
  doubles,
  requiresPartner,
  tieredPairing,
  upload,
  validBank,
  validPlayer,
  validReceipt,
  type Order,
  type Player,
} from './checkout';
import base from '@/components/home/home.module.css';
import s from './registration.module.css';

export default function Registration({ preview = false }: { preview?: boolean }) {
  const { slug } = useParams<{ slug: string }>();
  const router = useRouter();
  const { user, isLoading } = useAuth();
  const en = useLanguage().locale === 'en';
  const [tour, setTour] = useState<Details | null>();
  useEffect(() => {
    let current = true;
    const req = preview
      ? Promise.resolve(previewDetails(slug))
      : getTournamentBySlug(slug, { publicOnly: true });
    req
      .then((t) => {
        if (current) setTour(t ?? null);
      })
      .catch(() => {
        if (current) setTour(null);
      });
    return () => {
      current = false;
    };
  }, [slug, preview]);
  const loading = tour === undefined || isLoading;
  const unavailable =
    !tour ||
    tour.slug !== slug ||
    !tour.events.length ||
    (!registrationOpen(tour) && (!user || tour.sample || isLocal(tour)));
  const login = tour && !tour.sample && !isLocal(tour) && !user;
  return (
    <PublicLayout onLive={() => router.push('/scoreboard')}>
      {loading || unavailable || login ? (
        <main className={s.blank}>
          {loading ? (
            en ? (
              'Loading…'
            ) : (
              'Đang tải giải đấu…'
            )
          ) : (
            <>
              <h1>
                {unavailable
                  ? en
                    ? 'Registration unavailable'
                    : 'Hiện chưa thể đăng ký giải này'
                  : en
                    ? 'Sign in as an athlete'
                    : 'Đăng nhập để đăng ký thi đấu'}
              </h1>
              {!unavailable && login && (
                <Link
                  className={base.primary}
                  href={
                    typeof window !== 'undefined'
                      ? '/login?redirect=' +
                        encodeURIComponent(window.location.pathname + window.location.search)
                      : '/login'
                  }
                >
                  {en ? 'Sign in' : 'Đăng nhập'}
                  <ArrowRight />
                </Link>
              )}
              <Link className={base.action} href={tour ? detailUrl(tour) : '/#tournament-hub'}>
                <ArrowLeft />
                {en ? 'Back to tournaments' : 'Quay lại xem giải'}
              </Link>
            </>
          )}
        </main>
      ) : (
        <Form t={tour} key={tour.id + (user?.id ?? '')} en={en} />
      )}
    </PublicLayout>
  );
}
function Form({ t, en }: { t: Details; en: boolean }) {
  const { user } = useAuth();
  const tr = (vi: string, eng: string) => (en ? eng : vi);
  const [eventId, select] = useState(() =>
    typeof window !== 'undefined' ? new URLSearchParams(window.location.search).get('event') : null
  );
  const event = t.events.find((e) => e.id === eventId) ?? t.events[0];
  const pair = requiresPartner(event);
  const tiered = tieredPairing(event);
  const [player, setPlayer] = useState<Player>({
    name: t.sample ? '' : user?.fullName || '',
    phone: t.sample ? '' : user?.phoneNumber || '',
    club: t.sample ? '' : user?.clubName || '',
    partner: '',
  });
  const [agreed, agree] = useState(false);
  const [step, setStep] = useState(0);
  const [existing, setExisting] = useState<Order[]>([]);
  useEffect(() => {
    if (!user || t.sample || isLocal(t)) return;
    let active = true;
    const db = createClient();
    void (async () => {
      const { data: profile } = await db
        .from('athletes')
        .select('id')
        .eq('user_id', user!.id)
        .maybeSingle();
      if (!profile || !active) return;
      const { data } = await db
        .from('tournament_registrations')
        .select(
          'id,event_id,status,payment_status,payment_ref,payment_amount,team_name,admin_notes,waitlist_expires_at'
        )
        .eq('athlete_id', profile.id)
        .eq('tournament_id', t.id)
        .order('registered_at', { ascending: false });
      if (!active || !data) return;
      setExisting(
        data
          .filter((r) => r.payment_ref && r.status !== 'withdrawn' && r.status !== 'waitlisted')
          .map((r) => ({
            id: r.id,
            eventId: r.event_id,
            ref: r.payment_ref!,
            team: r.team_name,
            fee: Number(r.payment_amount),
            state:
              r.status === 'rejected'
                ? 'rejected'
                : r.status === 'approved'
                  ? r.payment_status === 'paid'
                    ? 'paid'
                    : 'approved'
                  : r.waitlist_expires_at
                    ? 'pending'
                    : 'submitted',
            reason: r.admin_notes || undefined,
            bank: t.bankAccount,
            expires: r.waitlist_expires_at || undefined,
          }))
      );
    })();
    return () => {
      active = false;
    };
  }, [user?.id, t]);
  const [order, setOrder] = useState<Order>();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [file, setFile] = useState<File>();
  const [now, tick] = useState(Date.now);
  const [qrFailed, setQrFailed] = useState(false);
  const [copied, copyLabel] = useState('');
  const head = useRef<HTMLHeadingElement>(null);
  const fee = event.entryFee;
  const price = (v: number) => (v ? v.toLocaleString('vi-VN') + ' đ' : tr('Miễn phí', 'Free'));
  const back = detailUrl(t);
  const blocked = !t.sample && fee > 0 && (isLocal(t) || !validBank(t.bankAccount));
  const remaining = order?.expires
    ? Math.max(0, Math.ceil((Date.parse(order.expires) - now) / 1000))
    : 0;
  const bank = order?.bank;
  useEffect(() => {
    if (!order || t.sample || isLocal(t) || ['approved', 'paid'].includes(order.state)) return;
    let active = true;
    async function checkPayment(id: string) {
      const { data } = await createClient()
        .from('tournament_registrations')
        .select('payment_status,status,admin_notes,waitlist_expires_at')
        .eq('id', id)
        .returns<
          {
            payment_status: string;
            status: string;
            admin_notes: string | null;
            waitlist_expires_at: string | null;
          }[]
        >()
        .maybeSingle();
      if (!active || !data) return;
      const state =
        data.status === 'approved'
          ? data.payment_status === 'paid'
            ? 'paid'
            : 'approved'
          : data.status === 'rejected'
            ? 'rejected'
            : data.status === 'pending' && !data.waitlist_expires_at
              ? 'submitted'
              : undefined;
      if (state && state !== order?.state) {
        setOrder(
          (previous) => previous && { ...previous, state, reason: data.admin_notes ?? undefined }
        );
        setFile(undefined);
        setStep(3);
        setError('');
      }
    }
    const refresh = () => {
      void checkPayment(order.id);
    };
    refresh();
    window.addEventListener('focus', refresh);
    const timer = setInterval(refresh, 20000);
    return () => {
      active = false;
      window.removeEventListener('focus', refresh);
      clearInterval(timer);
    };
  }, [order, t]);
  const payable = !!order && order.fee === fee && remaining > 0 && (t.sample || validBank(bank));
  const steps = [
    tr('Nội dung', 'Event'),
    tr('Vận động viên', 'Players'),
    tr('Thanh toán', 'Payment'),
    tr('Hoàn tất', 'Finish'),
  ];
  const titles = [
    tr('Chọn nội dung thi đấu', 'Choose an event'),
    tr('Thông tin vận động viên', 'Player information'),
    tr('Thanh toán lệ phí', 'Pay the entry fee'),
    order?.state === 'rejected'
      ? tr('Hồ sơ bị từ chối', 'Entry rejected')
      : order?.state === 'approved'
        ? tr('Đã duyệt đăng ký', 'Entry approved')
        : order?.state === 'paid'
          ? tr('Đã thanh toán', 'Payment confirmed')
          : tr('Đã gửi đăng ký', 'Registration submitted'),
  ];
  useEffect(() => {
    if (step !== 2) return;
    const timer = setInterval(() => tick(Date.now()), 1000);
    return () => clearInterval(timer);
  }, [step]);
  useEffect(() => {
    if (!copied) return;
    const timer = setTimeout(() => copyLabel(''), 1800);
    return () => clearTimeout(timer);
  }, [copied]);
  function move(next: number) {
    setStep(next);
    setError('');
    head.current?.focus({ preventScroll: true });
    window.scrollTo(0, 0);
  }
  async function proceed() {
    if (busy) return;
    setError('');
    if (!step) {
      if (!registrationOpen(t)) return;
      move(1);
      return;
    }
    setBusy(true);
    try {
      if (step === 1) {
        if (!validPlayer(player, event) || !agreed || blocked) return;
        if (!registrationOpen(t)) throw Error('REGISTRATION_CLOSED');
        const result = await checkout(t, event, player);
        setOrder(result);
        tick(Date.now());
        move(result.state === 'pending' ? 2 : 3);
      } else if (
        order &&
        ((step === 2 && payable) || (step === 3 && order.state === 'rejected' && fee > 0))
      ) {
        if (!t.sample) {
          if (!file || !user) return;
          await upload(order, user.id, file);
        }
        setOrder((previous) =>
          previous?.state === 'paid' ? previous : { ...order, state: 'submitted' }
        );
        move(3);
      }
    } catch (e) {
      const msg = e instanceof Error ? e.message : '';
      setError(
        step >= 2
          ? tr(
              'Chưa gửi được biên lai. Hãy thử lại hoặc liên hệ ban tổ chức kèm mã đăng ký. Không chuyển tiền lần nữa.',
              'Receipt not submitted. Retry or contact the organizer with your reference. Do not pay again.'
            )
          : msg.includes('PROFILE_REQUIRED')
            ? tr(
                'Tài khoản chưa có hồ sơ vận động viên. Vui lòng liên hệ ban tổ chức.',
                'An athlete profile is required. Contact the organizer.'
              )
            : /EXPIRED|EXISTING|ALREADY_REGISTERED/.test(msg)
              ? tr(
                  'Đã có hồ sơ cho nội dung này. Liên hệ ban tổ chức để kiểm tra trước khi chuyển tiền.',
                  'An entry already exists. Contact the organizer before paying.'
                )
              : /QUOTA|FULL/.test(msg)
                ? tr('Nội dung đã đủ số lượng đăng ký.', 'This event is full.')
                : /CLOSED|DEADLINE|EVENT_CHANGED/.test(msg)
                  ? tr(
                      'Thông tin giải đã thay đổi hoặc đã hết hạn. Hãy tải lại trang.',
                      'Registration closed or details changed. Reload this page.'
                    )
                  : tr(
                      'Chưa xác nhận được chỗ thi đấu. Hãy thử lại hoặc liên hệ ban tổ chức.',
                      'Unable to confirm your place. Retry or contact the organizer.'
                    )
      );
    } finally {
      setBusy(false);
    }
  }
  function field(key: keyof Player, label: string, placeholder: string, required = true) {
    return (
      <label className={s.field}>
        {label}
        {required && <span> *</span>}
        <input
          required={required}
          disabled={busy}
          name={key}
          maxLength={key === 'phone' ? 18 : 90}
          type={key === 'phone' ? 'tel' : 'text'}
          autoComplete={
            t.sample
              ? 'off'
              : { name: 'name', phone: 'tel', club: 'organization', partner: 'off' }[key]
          }
          placeholder={placeholder}
          value={player[key]}
          onChange={(e) => setPlayer({ ...player, [key]: e.target.value })}
        />
      </label>
    );
  }
  function datum(label: string, value: string, copy = false) {
    return (
      <div className={s.datum}>
        <span>{label}</span>
        <strong>{value}</strong>
        {copy && (
          <button
            type="button"
            aria-label={tr('Sao chép ', 'Copy ') + label}
            onClick={async () => {
              try {
                await navigator.clipboard.writeText(value);
                copyLabel(label);
              } catch {
                setError(
                  tr('Hãy chọn và sao chép thủ công.', 'Select the text and copy manually.')
                );
              }
            }}
          >
            {copied === label ? <Check /> : <Copy />}
          </button>
        )}
      </div>
    );
  }
  const rules = en ? t.regulationsEn : t.regulationsVi;
  return (
    <main className={s.page}>
      <div className={s.bar}>
        <Link href={back}>
          <ArrowLeft />
          {tr('Chi tiết giải', 'Tournament details')}
        </Link>
        {t.sample && (
          <span>{tr('Bản thử · Không chuyển tiền', 'Demo · Do not transfer funds')}</span>
        )}
      </div>
      <h1 tabIndex={-1} ref={head}>
        {tr('Đăng ký thi đấu', 'Tournament registration')}
      </h1>
      <ol className={s.steps}>
        {steps.map((label, i) => (
          <li key={i} aria-current={step === i ? 'step' : undefined} data-done={step > i}>
            <b>{step > i ? <Check /> : i + 1}</b>
            {label}
          </li>
        ))}
      </ol>
      <div className={s.layout}>
        <form
          onSubmit={(e) => {
            e.preventDefault();
            void proceed();
          }}
          className={s.form}
        >
          {step === 3 && order?.state !== 'rejected' && <CheckCircle2 className={s.success} />}
          <h2>{titles[step]}</h2>
          {step === 0 && (
            <>
              <p>
                {tr(
                  'Chọn một nội dung cho lần đăng ký này. Nội dung chia trình bốc thăm ghép cặp thu lệ phí theo từng VĐV; đôi cố định thu theo cả cặp.',
                  'Choose one event. Tiered pairing events charge per player; fixed doubles charge per pair.'
                )}
              </p>
              {existing.map((r) => (
                <button
                  type="button"
                  key={r.id}
                  className={base.outline}
                  onClick={() => {
                    select(r.eventId!);
                    setOrder(r);
                    tick(Date.now());
                    move(r.state === 'pending' ? 2 : 3);
                  }}
                >
                  {tr('Hồ sơ của tôi', 'My entry')} ·{' '}
                  {t.events.find((x) => x.id === r.eventId)?.nameVi} ·{' '}
                  {r.state === 'rejected' ? tr('Bị từ chối', 'Rejected') : r.ref}
                </button>
              ))}
              {!registrationOpen(t) && <p>{tr('Đã đóng đăng ký mới.', 'Registration closed.')}</p>}
              <div className={s.events}>
                {t.events.map((e) => {
                  const Icon = doubles(e) ? UsersRound : UserRound;
                  return (
                    <label key={e.id} data-picked={event.id === e.id}>
                      <input
                        type="radio"
                        name="event"
                        checked={event.id === e.id}
                        onChange={() => {
                          select(e.id);
                          agree(false);
                          setError('');
                        }}
                      />
                      <i>
                        <Icon />
                      </i>
                      <div>
                        <strong>{en ? e.nameEn : e.nameVi}</strong>
                        <small>
                          {tieredPairing(e)
                            ? tr(
                                `Tối đa ${e.maxEntries * 2} VĐV · Ghép ${e.maxEntries} đôi`,
                                `Up to ${e.maxEntries * 2} players · ${e.maxEntries} drawn pairs`
                              )
                            : `${tr('Tối đa', 'Up to')} ${e.maxEntries} ${doubles(e) ? tr('đôi', 'pairs') : tr('VĐV', 'players')}`}
                        </small>
                      </div>
                      <b>{price(e.entryFee)}</b>
                    </label>
                  );
                })}
              </div>
            </>
          )}
          {step === 1 && (
            <>
              <p>
                {tiered
                  ? tr(
                      'Nội dung chia trình bốc thăm ghép cặp: mỗi VĐV đăng ký cá nhân và thanh toán lệ phí riêng; ban tổ chức phân trình và bốc thăm ghép đôi sau.',
                      'Tiered pairing draw: register as an individual player and pay your own entry fee; the organizer assigns skill tiers and draws pairs.'
                    )
                  : pair
                    ? tr(
                        'Một người đại diện đăng ký và thanh toán cho cả đôi.',
                        'One player registers and pays for the pair.'
                      )
                    : tr(
                        'Nhập thông tin liên hệ để ban tổ chức xác nhận đăng ký.',
                        'Provide your contact details for the organizer.'
                      )}
              </p>
              {t.sample && (
                <button
                  type="button"
                  className={base.action}
                  onClick={() =>
                    setPlayer({
                      name: 'Nguyễn Minh',
                      phone: '0900000000',
                      club: 'CLB Sao Mai',
                      partner: 'Trần Hoàng',
                    })
                  }
                >
                  {tr('Điền dữ liệu mẫu', 'Use sample details')}
                  <ArrowRight />
                </button>
              )}
              <div className={s.fields}>
                {field(
                  'name',
                  pair ? tr('VĐV đại diện', 'Lead player') : tr('Họ và tên', 'Full name'),
                  tr('Nhập họ và tên', 'Enter full name')
                )}
                {field('phone', tr('Số điện thoại', 'Phone number'), '09xx xxx xxx')}
                {pair &&
                  field(
                    'partner',
                    tr('Họ tên đồng đội', 'Partner name'),
                    tr('Nhập họ tên đồng đội', 'Enter partner name')
                  )}
                {field('club', tr('Câu lạc bộ', 'Club'), tr('Tự do', 'Independent'), false)}
              </div>
              {player.phone && !/^(0|\+84)\d{9}$/.test(player.phone.replace(/[ .()-]/g, '')) && (
                <p className={s.alert}>
                  {tr(
                    'Nhập 10 chữ số bắt đầu bằng 0 hoặc dùng mã +84.',
                    'Enter a Vietnamese phone number starting with 0 or +84.'
                  )}
                </p>
              )}
              {rules.length > 0 && (
                <details>
                  <summary>{tr('Điều lệ giải đấu', 'Tournament rules')}</summary>
                  {rules.map((rule) => (
                    <p key={rule}>{rule}</p>
                  ))}
                </details>
              )}
              <label className={s.agree}>
                <input
                  type="checkbox"
                  required
                  checked={agreed}
                  onChange={(e) => agree(e.target.checked)}
                />
                {rules.length
                  ? tr(
                      'Tôi xác nhận thông tin chính xác và đồng ý với điều lệ giải.',
                      'My details are correct and I accept the tournament rules.'
                    )
                  : tr(
                      'Tôi xác nhận thông tin đăng ký chính xác.',
                      'I confirm my details are correct.'
                    )}
              </label>
            </>
          )}
          {step === 2 && order && (
            <>
              {payable ? (
                <>
                  <div className={s.timer}>
                    <Clock3 />
                    {tr('Thời gian giữ chỗ', 'Time remaining')}{' '}
                    <b>
                      {String(Math.floor(remaining / 60)).padStart(2, '0')}:
                      {String(remaining % 60).padStart(2, '0')}
                    </b>
                  </div>
                  <p>
                    {t.sample
                      ? tr(
                          'Mã QR minh họa không dùng để thanh toán. Không nhập dữ liệu thật.',
                          'Demo only. Do not pay or provide personal data.'
                        )
                      : tr(
                          'Quét VietQR hoặc chuyển khoản đúng số tiền và nội dung bên dưới. Kiểm tra người nhận trước khi xác nhận.',
                          'Scan VietQR or use the exact amount and reference below. Verify the recipient before paying.'
                        )}
                  </p>
                  <div className={s.transfer}>
                    <div className={s.qr}>
                      {t.sample ? (
                        <>
                          <QRCodeSVG
                            value="VT BADMINTON DEMO - NOT A PAYMENT"
                            size={162}
                            level="H"
                          />
                          <b>DEMO</b>
                        </>
                      ) : bank && !qrFailed ? (
                        <img
                          alt="VietQR"
                          referrerPolicy="no-referrer"
                          onError={() => setQrFailed(true)}
                          src={buildVietQRUrl({
                            ...bank,
                            amount: fee,
                            reconciliationCode: order.ref,
                          })}
                        />
                      ) : (
                        <span>
                          {tr(
                            'Dùng thông tin chuyển khoản bên cạnh.',
                            'Use the bank details provided.'
                          )}
                        </span>
                      )}
                    </div>
                    <div>
                      {datum(tr('Ngân hàng', 'Bank'), bank?.bankName || bank?.bankId || 'VT Demo')}
                      {datum(tr('Chủ tài khoản', 'Beneficiary'), bank?.accountHolder || 'CLB MẪU')}
                      {datum(
                        tr('Số tài khoản', 'Account number'),
                        bank?.accountNumber || '•••• ••••',
                        !t.sample
                      )}
                      {datum(tr('Số tiền', 'Amount'), price(fee))}
                      {datum(tr('Nội dung chuyển khoản', 'Transfer reference'), order.ref, true)}
                    </div>
                  </div>
                  {t.sample ? (
                    <p className={s.demo}>
                      <ScanLine />
                      {tr(
                        'Bản thử sẽ dùng biên lai mô phỏng.',
                        'This demo uses a simulated receipt.'
                      )}
                    </p>
                  ) : (
                    <label className={s.file}>
                      <UploadCloud />
                      {file?.name || tr('Chọn ảnh biên lai', 'Select a receipt')}
                      <small>JPG, PNG, WebP · 5 MB</small>
                      <input
                        type="file"
                        accept="image/png,image/jpeg,image/webp"
                        onChange={(e) => {
                          const f = e.target.files?.[0];
                          setFile(f && validReceipt(f) ? f : undefined);
                          setError(
                            f && !validReceipt(f)
                              ? tr(
                                  'Ảnh không hợp lệ hoặc vượt quá 5 MB.',
                                  'Invalid image or larger than 5 MB.'
                                )
                              : ''
                          );
                        }}
                      />
                    </label>
                  )}
                </>
              ) : (
                <p className={s.alert}>
                  {tr(
                    'Không thể tiếp tục thanh toán. Liên hệ ban tổ chức với mã bên dưới nếu bạn đã chuyển tiền. Không chuyển thêm.',
                    'Payment unavailable. Contact the organizer with your reference if you have paid. Do not pay again.'
                  )}
                </p>
              )}
            </>
          )}
          {step === 3 && order && (
            <>
              <p role="status">
                {t.sample
                  ? tr(
                      'Bạn đã hoàn thành bản thử. Không có đơn đăng ký hoặc giao dịch thật.',
                      'Preview complete. No registration or payment was made.'
                    )
                  : order.state === 'rejected'
                    ? order.reason ||
                      tr('Liên hệ ban tổ chức để kiểm tra hồ sơ.', 'Contact the organizer.')
                    : order.state === 'approved'
                      ? tr('Đã có tên trong danh sách thi đấu.', 'Your entry is confirmed.')
                      : order.state === 'paid'
                        ? tr('Ban tổ chức đã xác nhận thanh toán.', 'Payment has been confirmed.')
                        : fee
                          ? tr(
                              'Đã nhận biên lai. Đơn đang chờ ban tổ chức đối soát và duyệt. Không cần chuyển khoản thêm.',
                              'Receipt received. Awaiting verification and approval. Do not pay again.'
                            )
                          : tr(
                              'Nội dung miễn phí. Đăng ký đang chờ duyệt.',
                              'Free event. Your entry is pending approval.'
                            )}
              </p>
              {order.state === 'rejected' &&
                fee > 0 &&
                ['registration_open', 'registration_closed'].includes(t.status) && (
                  <>
                    <p>
                      {tr(
                        'Nếu đã chuyển tiền, hãy gửi lại ảnh rõ nét với mã cũ. Không chuyển khoản lần nữa.',
                        'If you have paid, upload a clearer receipt using the same code. Do not pay again.'
                      )}
                    </p>
                    <label className={s.file}>
                      <UploadCloud />
                      {file?.name || tr('Chọn biên lai mới', 'Select new receipt')}
                      <input
                        type="file"
                        accept="image/png,image/jpeg,image/webp"
                        onChange={(e) => {
                          const f = e.target.files?.[0];
                          setFile(f && validReceipt(f) ? f : undefined);
                          setError(
                            f && !validReceipt(f)
                              ? tr(
                                  'Chọn JPG, PNG hoặc WebP tối đa 5 MB.',
                                  'Select JPG, PNG or WebP up to 5 MB.'
                                )
                              : ''
                          );
                        }}
                      />
                    </label>
                    <button type="submit" className={base.primary} disabled={busy || !file}>
                      {tr('Gửi lại biên lai', 'Resubmit receipt')}
                    </button>
                  </>
                )}
              {datum(tr('Mã đăng ký', 'Reference'), order.ref, true)}
              <Link href={back} className={base.primary}>
                {tr('Về trang giải đấu', 'Back to tournament')}
                <ArrowRight />
              </Link>
            </>
          )}
          {blocked && (
            <p className={s.alert} role="alert">
              {tr(
                'Chưa thể nhận thanh toán cho giải này. Vui lòng liên hệ ban tổ chức.',
                'Payment unavailable. Contact the organizer.'
              )}
            </p>
          )}
          {error && (
            <p role="alert" className={s.alert}>
              {error}
            </p>
          )}
          {step < 3 && (
            <div className={s.buttons}>
              {step === 1 && (
                <button type="button" disabled={busy} onClick={() => move(0)}>
                  <ChevronLeft />
                  {tr('Quay lại', 'Back')}
                </button>
              )}
              <button
                className={base.primary}
                disabled={
                  busy ||
                  (step < 2 && (blocked || !registrationOpen(t))) ||
                  (step === 1 && (!validPlayer(player, event) || !agreed)) ||
                  (step === 2 && (!payable || (!t.sample && !file)))
                }
              >
                {busy
                  ? tr('Đang xử lý…', 'Processing…')
                  : step === 0
                    ? tr('Tiếp tục', 'Continue')
                    : step === 1
                      ? fee
                        ? tr('Giữ chỗ và thanh toán', 'Reserve and pay')
                        : tr('Gửi đăng ký', 'Submit entry')
                      : t.sample
                        ? tr('Gửi biên lai mẫu', 'Simulate receipt')
                        : tr('Gửi biên lai', 'Submit receipt')}
                <ArrowRight />
              </button>
            </div>
          )}
        </form>
        <aside className={s.side}>
          <div className={s.photo}>
            <img src={cover(t)} alt="" />
            <h2>{en ? t.nameEn : t.nameVi}</h2>
          </div>
          <div className={s.summary}>
            <p>
              <CalendarDays />
              {dates(t)}
            </p>
            <p>
              <MapPin />
              {en ? t.venueEn : t.venueVi}
            </p>
            <hr />
            {datum(tr('Nội dung', 'Event'), en ? event.nameEn : event.nameVi)}
            {(order?.team || player.name) &&
              datum(
                tr('Vận động viên', 'Players'),
                order?.team || [player.name, pair && player.partner].filter(Boolean).join(' / ')
              )}
            {step === 2 && order && datum(tr('Mã đăng ký', 'Reference'), order.ref)}
            <div className={s.total}>
              {tr('Tổng lệ phí', 'Total fee')}
              <b>{price(fee)}</b>
            </div>
            <p className={s.info}>
              <ShieldCheck />
              {t.sample
                ? tr('Bản thử không lưu hồ sơ.', 'No data saved in this preview.')
                : fee
                  ? tr(
                      'Biên lai được ban tổ chức đối soát.',
                      'The organizer verifies your receipt.'
                    )
                  : tr('Không cần chuyển khoản.', 'No transfer required.')}
            </p>
            {t.contactPhone && (
              <a className={base.action} href={'tel:' + t.contactPhone}>
                {tr('Liên hệ', 'Contact')} · {t.contactPhone}
              </a>
            )}
          </div>
        </aside>
      </div>
    </main>
  );
}
