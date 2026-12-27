'use client';

import { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import { Check, Copy, ExternalLink, KeyRound, Mail, Radio, Sparkles, Trash2 } from 'lucide-react';
import type { Details } from '@/components/tournaments/public/details';
import { isLocal } from '@/components/tournaments/public/details';
import type { CourtPinSlotInfo } from '@/lib/courtPinSession';
import { createClient } from '@/lib/supabase/client';
import { fetchTournamentCourtPins, saveTournamentCourtPin } from './store';
import s from './competition.module.css';

interface Props {
  tour: Details;
  activeEventId: string;
  preview?: boolean;
  en: boolean;
}

function generateFourDigitPin(): string {
  return String(Math.floor(1000 + Math.random() * 9000));
}

export default function CourtRefereePanel({ tour, activeEventId, preview = false, en }: Props) {
  const tr = (vi: string, eng: string) => (en ? eng : vi);
  const courtsCount = Math.max(1, tour.courtsCount || 4);
  const isLocalOnly = preview || Boolean(tour.sample) || isLocal(tour);
  const courtBasePath = isLocalOnly
    ? `/preview/${encodeURIComponent(tour.slug)}/court`
    : `/tournaments/${encodeURIComponent(tour.slug)}/court`;

  const [slots, setSlots] = useState<CourtPinSlotInfo[]>(() =>
    Array.from({ length: courtsCount }, (_, i) => ({
      courtNumber: i + 1,
      hasPin: false,
      refereeName: null,
      updatedAt: null,
      assignedEmail: null,
    }))
  );
  const [pinInputs, setPinInputs] = useState<Record<number, string>>({});
  const [nameInputs, setNameInputs] = useState<Record<number, string>>({});
  const [recentPins, setRecentPins] = useState<Record<number, string>>({});
  const [busyCourt, setBusyCourt] = useState<number | 'all' | 'email' | null>(null);
  const [statusMsg, setStatusMsg] = useState('');
  const [errorMsg, setErrorMsg] = useState('');
  const [copiedKey, setCopiedKey] = useState<string | null>(null);

  const loadPins = useCallback(async () => {
    try {
      const list = await fetchTournamentCourtPins(tour);
      if (list.length > 0) {
        setSlots(list);
        setNameInputs((prev) => {
          const next = { ...prev };
          for (const item of list) {
            if (next[item.courtNumber] === undefined) {
              next[item.courtNumber] = item.refereeName || '';
            }
          }
          return next;
        });
      }
    } catch {
      // Keep default empty slots cleanly if DB query fails
    }
  }, [tour]);

  useEffect(() => {
    void loadPins();
  }, [loadPins]);

  const pinCount = slots.filter((x) => x.hasPin).length;

  function resolvePinError(ex: unknown): string {
    const code = ex instanceof Error ? ex.message : '';
    if (code === 'INVALID_PIN_FORMAT') {
      return tr('Mã PIN phải gồm từ 4 đến 6 chữ số.', 'PIN must be 4 to 6 digits.');
    }
    if (code === 'FORBIDDEN') {
      return tr(
        'Bạn không có quyền cập nhật PIN cho giải đấu này.',
        'You do not have permission to manage court PINs.'
      );
    }
    if (code === 'LOCKED') {
      return tr(
        'Giải đấu đã kết thúc nên không thể đổi PIN.',
        'Completed tournaments cannot change court PINs.'
      );
    }
    if (code === 'REFEREE_NOT_FOUND') {
      return tr(
        'Không tìm thấy tài khoản email đã xác minh.',
        'No verified account matches this email.'
      );
    }
    return tr(
      'Không thể lưu cấu hình sân. Vui lòng thử lại.',
      'Unable to save court settings. Please try again.'
    );
  }

  async function handleSaveCourtPin(courtNumber: number) {
    const pin = (pinInputs[courtNumber] || '').trim();
    if (!/^[0-9]{4,6}$/.test(pin)) {
      setErrorMsg(
        tr(
          `Sân ${courtNumber}: nhập mã PIN từ 4 đến 6 chữ số.`,
          `Court ${courtNumber}: enter a 4 to 6 digit numeric PIN.`
        )
      );
      return;
    }
    setBusyCourt(courtNumber);
    setErrorMsg('');
    setStatusMsg('');
    try {
      const refName = (nameInputs[courtNumber] || '').trim();
      await saveTournamentCourtPin(tour, courtNumber, pin, refName || null);
      setRecentPins((prev) => ({ ...prev, [courtNumber]: pin }));
      setPinInputs((prev) => ({ ...prev, [courtNumber]: '' }));
      await loadPins();
      setStatusMsg(
        tr(
          `Đã lưu mã PIN ${pin} cho Sân ${courtNumber}.`,
          `Saved PIN ${pin} for Court ${courtNumber}.`
        )
      );
    } catch (ex) {
      setErrorMsg(resolvePinError(ex));
    } finally {
      setBusyCourt(null);
    }
  }

  async function handleRemoveCourtPin(courtNumber: number) {
    setBusyCourt(courtNumber);
    setErrorMsg('');
    setStatusMsg('');
    try {
      await saveTournamentCourtPin(tour, courtNumber, '', nameInputs[courtNumber] || null);
      setRecentPins((prev) => {
        const next = { ...prev };
        delete next[courtNumber];
        return next;
      });
      await loadPins();
      setStatusMsg(
        tr(`Đã gỡ mã PIN của Sân ${courtNumber}.`, `Removed PIN for Court ${courtNumber}.`)
      );
    } catch (ex) {
      setErrorMsg(resolvePinError(ex));
    } finally {
      setBusyCourt(null);
    }
  }

  async function handleGenerateAllPins() {
    setBusyCourt('all');
    setErrorMsg('');
    setStatusMsg('');
    try {
      const generated: Record<number, string> = {};
      for (const slot of slots) {
        const pin = generateFourDigitPin();
        generated[slot.courtNumber] = pin;
        await saveTournamentCourtPin(
          tour,
          slot.courtNumber,
          pin,
          (nameInputs[slot.courtNumber] || slot.refereeName || '').trim() || null
        );
      }
      setRecentPins((prev) => ({ ...prev, ...generated }));
      setPinInputs({});
      await loadPins();
      setStatusMsg(
        tr(
          `Đã tạo và lưu mã PIN ngẫu nhiên cho cả ${slots.length} sân. Bấm "Sao chép tin nhắn gửi Zalo" để gửi ngay cho tổ trọng tài.`,
          `Generated and saved random PINs for all ${slots.length} courts.`
        )
      );
    } catch (ex) {
      setErrorMsg(resolvePinError(ex));
    } finally {
      setBusyCourt(null);
    }
  }

  async function copyText(key: string, text: string) {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedKey(key);
      window.setTimeout(() => setCopiedKey((cur) => (cur === key ? null : cur)), 2000);
    } catch {
      setErrorMsg(
        tr(
          'Trình duyệt không cho phép tự sao chép. Hãy mở trang sân và copy đường dẫn trên thanh địa chỉ.',
          'Clipboard copy was blocked by the browser.'
        )
      );
    }
  }

  function buildZaloBriefing(): string {
    const origin = typeof window !== 'undefined' ? window.location.origin : '';
    const tourName = en ? tour.nameEn : tour.nameVi;
    const loginUrl = isLocalOnly
      ? `${origin}${courtBasePath}/1`
      : `${origin}/login?tab=referee&slug=${encodeURIComponent(tour.slug)}`;
    const lines = [
      `PHÂN CÔNG CHẤM ĐIỂM TRỌNG TÀI — ${tourName}`,
      isLocalOnly
        ? `Mở link từng sân bên dưới và nhập mã PIN để chấm điểm:`
        : `Trọng tài mở link: ${loginUrl} (chọn Giải, chọn Sân và nhập PIN)`,
      '',
    ];
    for (const slot of slots) {
      const pin = recentPins[slot.courtNumber];
      const refLabel = (nameInputs[slot.courtNumber] || slot.refereeName || '').trim();
      const pinLabel = pin
        ? `PIN: ${pin}`
        : slot.hasPin
          ? 'Đã có PIN (dùng PIN BTC đã cấp)'
          : 'Chưa đặt PIN';
      const refSuffix = refLabel ? ` · Trọng tài: ${refLabel}` : '';
      lines.push(
        `Sân ${slot.courtNumber}: ${pinLabel}${refSuffix} — Link: ${origin}${courtBasePath}/${slot.courtNumber}`
      );
    }
    return lines.join('\n');
  }

  return (
    <details className={s.panel} open={pinCount === 0}>
      <summary className={s.refPanelSummary}>
        <span className={s.refSummaryTitle}>
          <Radio />
          {tr('Phân công trọng tài & Mã PIN sân', 'Court referee assignment & PINs')}
        </span>
        <span className={s.refSummaryCount} data-ready={pinCount > 0 ? 'true' : undefined}>
          {tr(`Đã đặt PIN ${pinCount}/${slots.length} sân`, `${pinCount}/${slots.length} PINs set`)}
        </span>
      </summary>

      <div className={s.refPanelBody}>
        <div className={s.refIntroRow}>
          <p className={s.refLead}>
            {tr(
              'Tạo mã PIN 4–6 số cho từng sân để trọng tài vào thẳng bảng chấm điểm trên điện thoại mà không cần tài khoản email.',
              'Issue a 4–6 digit PIN per court so referees can score matches from their phone without needing an account.'
            )}
          </p>
          <div className={s.refTopActions}>
            <button
              type="button"
              className={s.green}
              disabled={busyCourt !== null}
              onClick={() => void handleGenerateAllPins()}
            >
              <Sparkles />
              {busyCourt === 'all'
                ? tr('Đang tạo PIN…', 'Generating…')
                : tr('Tạo nhanh PIN cho tất cả sân', 'Generate PINs for all courts')}
            </button>
            <button
              type="button"
              disabled={busyCourt !== null}
              onClick={() => void copyText('zalo-briefing', buildZaloBriefing())}
            >
              {copiedKey === 'zalo-briefing' ? <Check /> : <Copy />}
              {copiedKey === 'zalo-briefing'
                ? tr('Đã chép tin nhắn Zalo', 'Copied briefing')
                : tr('Sao chép tin nhắn gửi Zalo', 'Copy Zalo briefing')}
            </button>
          </div>
        </div>

        {statusMsg && (
          <p role="status" className={s.noticeBar}>
            {statusMsg}
          </p>
        )}
        {errorMsg && (
          <p role="alert" className={s.warning}>
            {errorMsg}
          </p>
        )}

        <div className={s.courtPinGrid}>
          {slots.map((slot) => {
            const cNum = slot.courtNumber;
            const justSavedPin = recentPins[cNum];
            const courtHref = `${courtBasePath}/${cNum}`;
            const isSavingThis = busyCourt === cNum;

            return (
              <div key={cNum} className={s.courtPinCard}>
                <div className={s.courtPinCardHead}>
                  <strong>
                    {tr('Sân ', 'Court ')}
                    {cNum}
                  </strong>
                  <div className={s.courtPinBadges}>
                    {justSavedPin && (
                      <span className={s.pinVisibleBadge}>
                        PIN: <b>{justSavedPin}</b>
                      </span>
                    )}
                    <span
                      className={s.pinStatusBadge}
                      data-active={slot.hasPin ? 'true' : undefined}
                    >
                      {slot.hasPin
                        ? tr('Đã có PIN', 'PIN active')
                        : tr('Chưa đặt PIN', 'No PIN yet')}
                    </span>
                  </div>
                </div>

                {slot.assignedEmail && (
                  <p className={s.courtEmailMeta}>
                    <Mail />
                    {tr('Email phụ trách:', 'Assigned email:')} {slot.assignedEmail}
                  </p>
                )}

                <div className={s.courtPinFields}>
                  <label className={s.courtPinField}>
                    <span>
                      <KeyRound />
                      {tr('Mã PIN (4–6 số)', 'Court PIN (4–6 digits)')}
                    </span>
                    <input
                      type="text"
                      inputMode="numeric"
                      pattern="[0-9]*"
                      maxLength={6}
                      value={pinInputs[cNum] ?? ''}
                      placeholder={
                        slot.hasPin
                          ? tr('Nhập PIN mới nếu đổi', 'New PIN to rotate')
                          : tr('VD: 1234', 'e.g. 1234')
                      }
                      onChange={(e) =>
                        setPinInputs((prev) => ({
                          ...prev,
                          [cNum]: e.target.value.replace(/\D+/g, ''),
                        }))
                      }
                    />
                  </label>
                  <label className={s.courtPinField}>
                    <span>{tr('Tên trọng tài (tùy chọn)', 'Referee name (optional)')}</span>
                    <input
                      type="text"
                      maxLength={80}
                      value={nameInputs[cNum] ?? ''}
                      placeholder={tr(`Trọng tài Sân ${cNum}`, `Court ${cNum} referee`)}
                      onChange={(e) =>
                        setNameInputs((prev) => ({
                          ...prev,
                          [cNum]: e.target.value,
                        }))
                      }
                    />
                  </label>
                </div>

                <div className={s.courtPinActions}>
                  <button
                    type="button"
                    className={s.green}
                    disabled={busyCourt !== null}
                    onClick={() => void handleSaveCourtPin(cNum)}
                  >
                    {isSavingThis ? tr('Đang lưu…', 'Saving…') : tr('Lưu PIN', 'Save PIN')}
                  </button>
                  <Link href={courtHref} className={s.courtLinkBtn}>
                    <ExternalLink />
                    {tr('Mở bảng sân', 'Open court')}
                  </Link>
                  <button
                    type="button"
                    disabled={busyCourt !== null}
                    onClick={() =>
                      void copyText(
                        `link-${cNum}`,
                        `${typeof window !== 'undefined' ? window.location.origin : ''}${courtHref}`
                      )
                    }
                  >
                    {copiedKey === `link-${cNum}` ? <Check /> : <Copy />}
                    {copiedKey === `link-${cNum}`
                      ? tr('Đã copy', 'Copied')
                      : tr('Copy link sân', 'Copy link')}
                  </button>
                  {slot.hasPin && (
                    <button
                      type="button"
                      className={s.dangerGhostBtn}
                      disabled={busyCourt !== null}
                      onClick={() => void handleRemoveCourtPin(cNum)}
                    >
                      <Trash2 />
                      {tr('Xóa PIN', 'Remove')}
                    </button>
                  )}
                </div>
              </div>
            );
          })}
        </div>

        {!isLocalOnly && (
          <details className={s.emailFallbackBox}>
            <summary>
              {tr(
                'Gán thêm bằng tài khoản Email đã xác minh (tùy chọn)',
                'Assign by verified account email (optional)'
              )}
            </summary>
            <p className={s.refLead}>
              {tr(
                'Nếu trọng tài đã có tài khoản email trên hệ thống, BTC có thể gán thêm quyền tại đây và gửi đường dẫn điều hành.',
                'If the referee already has a verified email account, assign it here and share the control link.'
              )}
            </p>
            <form
              className={s.schedule}
              onSubmit={async (ev) => {
                ev.preventDefault();
                const form = new FormData(ev.currentTarget);
                const courtVal = Number(form.get('court'));
                const emailVal = String(form.get('email') || '').trim();
                setBusyCourt('email');
                setErrorMsg('');
                setStatusMsg('');
                try {
                  const { error } = await createClient().rpc('vt_compete', {
                    p_event: activeEventId,
                    p_action: 'referee',
                    p_data: { court: courtVal, email: emailVal },
                  });
                  if (error) throw Error(error.message);
                  await loadPins();
                  setStatusMsg(
                    emailVal
                      ? tr(
                          `Đã gán email ${emailVal} phụ trách Sân ${courtVal}.`,
                          `Assigned ${emailVal} to Court ${courtVal}.`
                        )
                      : tr(
                          `Đã gỡ gán email ở Sân ${courtVal}.`,
                          `Removed email assignment for Court ${courtVal}.`
                        )
                  );
                } catch (ex) {
                  setErrorMsg(resolvePinError(ex));
                } finally {
                  setBusyCourt(null);
                }
              }}
            >
              <label>
                {tr('Sân', 'Court')}
                <input
                  name="court"
                  type="number"
                  min={1}
                  max={courtsCount}
                  defaultValue={1}
                  required
                />
              </label>
              <label>
                Email
                <input type="email" name="email" placeholder="trongtai@gmail.com" />
              </label>
              <button disabled={busyCourt !== null}>{tr('Lưu gán email', 'Save email')}</button>
              <Link href={`/admin/tournaments/${encodeURIComponent(tour.slug)}/dispatch`}>
                {tr('Đường dẫn điều hành BTC', 'Organizer dispatch')}
              </Link>
            </form>
          </details>
        )}
      </div>
    </details>
  );
}
