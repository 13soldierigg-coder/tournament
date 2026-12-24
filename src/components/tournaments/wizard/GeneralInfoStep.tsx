'use client';

import React from 'react';
import {
  Trophy,
  MapPin,
  Calendar,
  Clock3,
  Award,
  PhoneCall,
  CreditCard,
  QrCode,
  ImagePlus,
  LoaderCircle,
} from 'lucide-react';
import { QRCodeSVG } from 'qrcode.react';
import { useLanguage } from '@/i18n';
import { useAuth } from '@/lib/context/AuthContext';
import { SUPPORTED_BANKS } from '@/data/mockTournaments';
import { uploadTournamentBanner } from '@/lib/services/tournamentService';
import { ddMmYyyyToIso, isoToDdMmYyyy } from '@/lib/vnDateTime';
import { TournamentWizardState } from './types';
import s from './wizard.module.css';

function VnDateField({
  id,
  value,
  onChange,
  className,
}: {
  id: string;
  value: string;
  onChange: (isoDate: string) => void;
  className: string;
}) {
  const [draft, setDraft] = React.useState(() => isoToDdMmYyyy(value));

  React.useEffect(() => {
    setDraft(isoToDdMmYyyy(value));
  }, [value]);

  const handleChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    let next = e.target.value;
    if (/^\d{8}$/.test(next)) {
      next = `${next.slice(0, 2)}/${next.slice(2, 4)}/${next.slice(4, 8)}`;
    }
    setDraft(next);
    const parsed = ddMmYyyyToIso(next);
    if (parsed) {
      onChange(parsed);
    }
  };

  const handleBlur = () => {
    const parsed = ddMmYyyyToIso(draft);
    if (parsed) {
      onChange(parsed);
      setDraft(isoToDdMmYyyy(parsed));
    } else {
      setDraft(isoToDdMmYyyy(value));
    }
  };

  return (
    <input
      id={id}
      type="text"
      inputMode="numeric"
      placeholder="DD/MM/YYYY"
      value={draft}
      onChange={handleChange}
      onBlur={handleBlur}
      className={className}
    />
  );
}

type GeneralInfoStepProps = Pick<
  TournamentWizardState,
  | 'tournamentName'
  | 'setTournamentName'
  | 'organizer'
  | 'setOrganizer'
  | 'venue'
  | 'setVenue'
  | 'startDate'
  | 'setStartDate'
  | 'endDate'
  | 'setEndDate'
  | 'registrationDeadlineDate'
  | 'setRegistrationDeadlineDate'
  | 'registrationDeadlineTime'
  | 'setRegistrationDeadlineTime'
  | 'courtsCount'
  | 'setCourtsCount'
  | 'description'
  | 'setDescription'
  | 'regulationsText'
  | 'setRegulationsText'
  | 'bannerUrl'
  | 'setBannerUrl'
  | 'totalPrizePool'
  | 'setTotalPrizePool'
  | 'contactPhone'
  | 'setContactPhone'
  | 'contactEmail'
  | 'setContactEmail'
  | 'prizeFirst'
  | 'setPrizeFirst'
  | 'prizeSecond'
  | 'setPrizeSecond'
  | 'prizeThird'
  | 'setPrizeThird'
  | 'bankId'
  | 'setBankId'
  | 'accountNumber'
  | 'setAccountNumber'
  | 'accountHolder'
  | 'setAccountHolder'
  | 'branch'
  | 'setBranch'
>;

const REAL_BANNER_PRESETS: { label: string; value: string }[] = [
  { label: 'Tự động theo giải', value: '' },
  { label: 'Đấu đôi thực tế', value: '/home/doubles.webp' },
  { label: 'Trận đấu đôi nam', value: '/home/shuttle.webp' },
  { label: 'Toàn cảnh nhà thi đấu', value: '/home/arena.webp' },
];

export function GeneralInfoStep(props: GeneralInfoStepProps) {
  const { t } = useLanguage();
  const cT = t.adminCreator;
  const { user } = useAuth();
  const fileInputRef = React.useRef<HTMLInputElement>(null);
  const [uploadingBanner, setUploadingBanner] = React.useState(false);
  const [bannerError, setBannerError] = React.useState('');

  const handleBannerUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    if (!['image/jpeg', 'image/png', 'image/webp'].includes(file.type)) {
      setBannerError('Chỉ hỗ trợ ảnh JPG, PNG hoặc WebP.');
      return;
    }
    if (file.size <= 0 || file.size > 5242880) {
      setBannerError('Dung lượng ảnh tối đa 5 MB.');
      return;
    }
    setBannerError('');
    setUploadingBanner(true);
    try {
      const publicUrl = await uploadTournamentBanner(file, user?.id || '');
      props.setBannerUrl(publicUrl);
    } catch {
      setBannerError(
        'Chưa tải lên được ảnh. Kiểm tra quyền ban tổ chức hoặc dùng link ảnh trực tiếp bên dưới.'
      );
    } finally {
      setUploadingBanner(false);
    }
  };

  const previewBannerSrc = props.bannerUrl.trim() || '/home/doubles.webp';

  return (
    <section className={s.sheet}>
      <div className={s.sheetHead}>
        <h2>
          <Trophy />
          <span>
            {cT.step1Title}: {cT.step1Desc}
          </span>
        </h2>
      </div>

      <div className={s.grid2}>
        <div className={s.field}>
          <label htmlFor="tour-name" className={s.label}>
            {cT.tournamentNameLabel} <span className={s.req}>*</span>
          </label>
          <input
            id="tour-name"
            type="text"
            value={props.tournamentName}
            onChange={(e) => props.setTournamentName(e.target.value)}
            placeholder={cT.tournamentNamePlaceholder}
            className={s.input}
          />
        </div>

        <div className={s.field}>
          <label htmlFor="tour-organizer" className={s.label}>
            Đơn vị tổ chức
          </label>
          <input
            id="tour-organizer"
            type="text"
            value={props.organizer}
            onChange={(e) => props.setOrganizer(e.target.value)}
            className={s.input}
          />
        </div>

        <div className={s.field}>
          <label htmlFor="tour-venue" className={s.label}>
            {cT.venueLabel} <span className={s.req}>*</span>
          </label>
          <div className={s.inputWrap}>
            <MapPin className={s.inputIcon} />
            <input
              id="tour-venue"
              type="text"
              value={props.venue}
              onChange={(e) => props.setVenue(e.target.value)}
              placeholder={cT.venuePlaceholder}
              className={`${s.input} ${s.inputWithIcon}`}
            />
          </div>
        </div>

        <div className={s.field}>
          <label htmlFor="tour-courts" className={s.label}>
            {cT.courtsCountLabel}
          </label>
          <input
            id="tour-courts"
            type="number"
            min={1}
            max={24}
            value={props.courtsCount}
            onChange={(e) => props.setCourtsCount(Math.max(1, parseInt(e.target.value, 10) || 1))}
            className={`${s.input} ${s.tabularInput}`}
          />
        </div>

        <div className={s.field}>
          <label htmlFor="tour-start" className={s.label}>
            {cT.startDateLabel} <span className={s.req}>*</span>
          </label>
          <div className={s.inputWrap}>
            <Calendar className={s.inputIcon} />
            <VnDateField
              id="tour-start"
              value={props.startDate}
              onChange={props.setStartDate}
              className={`${s.input} ${s.inputWithIcon} ${s.tabularInput}`}
            />
          </div>
        </div>

        <div className={s.field}>
          <label htmlFor="tour-end" className={s.label}>
            {cT.endDateLabel} <span className={s.req}>*</span>
          </label>
          <div className={s.inputWrap}>
            <Calendar className={s.inputIcon} />
            <VnDateField
              id="tour-end"
              value={props.endDate}
              onChange={props.setEndDate}
              className={`${s.input} ${s.inputWithIcon} ${s.tabularInput}`}
            />
          </div>
        </div>

        <div className={s.field}>
          <label htmlFor="tour-reg-deadline-date" className={s.label}>
            Hạn Chốt Đăng Ký (DD/MM/YYYY) <span className={s.req}>*</span>
          </label>
          <div className={s.inputWrap}>
            <Calendar className={s.inputIcon} />
            <VnDateField
              id="tour-reg-deadline-date"
              value={props.registrationDeadlineDate}
              onChange={props.setRegistrationDeadlineDate}
              className={`${s.input} ${s.inputWithIcon} ${s.tabularInput}`}
            />
          </div>
          <span className={s.hint}>
            Mặc định 23:59 trước ngày khai mạc 1 ngày (giờ Việt Nam UTC+7).
          </span>
        </div>

        <div className={s.field}>
          <label htmlFor="tour-reg-deadline-time" className={s.label}>
            Giờ Khóa Đăng Ký (24h) <span className={s.req}>*</span>
          </label>
          <div className={s.inputWrap}>
            <Clock3 className={s.inputIcon} />
            <input
              id="tour-reg-deadline-time"
              type="text"
              inputMode="numeric"
              placeholder="23:59"
              value={props.registrationDeadlineTime}
              onChange={(e) => props.setRegistrationDeadlineTime(e.target.value)}
              onBlur={(e) => {
                const match = e.target.value.trim().match(/^(\d):([0-5]\d)$/);
                if (match) props.setRegistrationDeadlineTime(`0${match[1]}:${match[2]}`);
              }}
              className={`${s.input} ${s.inputWithIcon} ${s.tabularInput}`}
            />
          </div>
          <span className={s.hint}>Ví dụ 23:59 hoặc 18:00 (định dạng 24 giờ).</span>
        </div>
      </div>

      <div className={s.field}>
        <label htmlFor="tour-desc" className={s.label}>
          Mô tả ngắn giới thiệu giải
        </label>
        <textarea
          id="tour-desc"
          rows={2}
          value={props.description}
          onChange={(e) => props.setDescription(e.target.value)}
          className={s.textarea}
        />
      </div>

      <div className={s.field}>
        <label htmlFor="tour-regulations" className={s.label}>
          Điều lệ giải (hiển thị tại tab Điều lệ &amp; bản in PDF)
        </label>
        <textarea
          id="tour-regulations"
          rows={7}
          value={props.regulationsText}
          onChange={(e) => props.setRegulationsText(e.target.value)}
          placeholder="Mỗi dòng tương ứng 1 điều khoản (hệ thống tự đánh số 1, 2, 3... ở tab Điều lệ)."
          className={s.textarea}
        />
        <span className={s.hint}>
          Mỗi dòng 1 mục; hệ thống tự động đánh số thứ tự ở tab Điều lệ và khi bấm In / Lưu PDF.
        </span>
      </div>

      <div className={s.field}>
        <label htmlFor="tour-banner-url" className={s.label}>
          Ảnh bìa giải đấu (ảnh thật)
        </label>
        <div className={s.bannerEditor}>
          <div className={s.bannerThumb}>
            <img
              src={previewBannerSrc}
              alt="Xem trước ảnh bìa giải đấu"
              onError={(e) => {
                e.currentTarget.src = '/home/arena.webp';
              }}
            />
          </div>
          <div className={s.bannerControls}>
            <div className={s.bannerPresets} role="group" aria-label="Chọn mẫu ảnh thật có sẵn">
              {REAL_BANNER_PRESETS.map((preset) => (
                <button
                  key={preset.label}
                  type="button"
                  aria-pressed={props.bannerUrl.trim() === preset.value}
                  className={s.bannerPresetBtn}
                  onClick={() => {
                    setBannerError('');
                    props.setBannerUrl(preset.value);
                  }}
                >
                  {preset.label}
                </button>
              ))}
              <button
                type="button"
                disabled={uploadingBanner}
                className={s.bannerUploadBtn}
                onClick={() => fileInputRef.current?.click()}
              >
                {uploadingBanner ? <LoaderCircle className={s.spin} /> : <ImagePlus />}
                <span>{uploadingBanner ? 'Đang tải ảnh…' : 'Tải ảnh thật từ máy'}</span>
              </button>
              <input
                ref={fileInputRef}
                type="file"
                accept="image/png,image/jpeg,image/webp"
                className={s.hiddenFile}
                aria-label="Tải ảnh bìa từ máy"
                onChange={handleBannerUpload}
              />
            </div>
            <input
              id="tour-banner-url"
              type="text"
              value={props.bannerUrl}
              onChange={(e) => props.setBannerUrl(e.target.value)}
              placeholder="Để trống để tự chọn ảnh chụp giải đấu thực tế, hoặc dán đường dẫn ảnh"
              className={s.input}
            />
            {bannerError ? (
              <span role="alert" className={s.bannerError}>
                {bannerError}
              </span>
            ) : (
              <span className={s.hint}>
                Khuyên dùng ảnh ngang (tỷ lệ 2:1 hoặc 16:9, JPG/PNG/WebP tối đa 5 MB).
              </span>
            )}
          </div>
        </div>
      </div>

      <div className={s.sectionDivider}>
        <div className={s.sectionHead}>
          <div>
            <h3>
              <Award />
              <span>Giải Thưởng &amp; Thông Tin Liên Hệ Ban Tổ Chức</span>
            </h3>
            <p>Tự do thiết lập tổng quỹ tiền thưởng và hotline chính thức của giải đấu</p>
          </div>
        </div>

        <div className={s.grid3}>
          <div className={s.field}>
            <label htmlFor="tour-prize-pool" className={s.label}>
              Tổng giá trị giải thưởng (VNĐ)
            </label>
            <input
              id="tour-prize-pool"
              type="number"
              min={0}
              step={500000}
              value={props.totalPrizePool}
              onChange={(e) =>
                props.setTotalPrizePool(Math.max(0, parseInt(e.target.value, 10) || 0))
              }
              placeholder="0 nếu chỉ trao cúp/huy chương"
              className={`${s.input} ${s.tabularInput}`}
            />
            <span className={s.hint}>Nhập 0 nếu giải phong trào không có tiền mặt.</span>
          </div>

          <div className={s.field}>
            <label htmlFor="tour-phone" className={s.label}>
              Hotline liên hệ BTC <span className={s.req}>*</span>
            </label>
            <div className={s.inputWrap}>
              <PhoneCall className={s.inputIcon} />
              <input
                id="tour-phone"
                type="text"
                value={props.contactPhone}
                onChange={(e) => props.setContactPhone(e.target.value)}
                placeholder="VD: 0988 123 456"
                className={`${s.input} ${s.inputWithIcon} ${s.tabularInput}`}
              />
            </div>
            <span className={s.hint}>Hiển thị ở mục hỗ trợ VĐV &amp; điểm danh.</span>
          </div>

          <div className={s.field}>
            <label htmlFor="tour-email" className={s.label}>
              Email liên hệ (Tùy chọn)
            </label>
            <input
              id="tour-email"
              type="email"
              value={props.contactEmail}
              onChange={(e) => props.setContactEmail(e.target.value)}
              placeholder="VD: btc.caulong@gmail.com"
              className={s.input}
            />
            <span className={s.hint}>Tiếp nhận khiếu nại &amp; văn bản.</span>
          </div>
        </div>

        <div className={s.grid3}>
          <div className={s.field}>
            <label htmlFor="prize-1" className={s.label}>
              Phần thưởng Giải Nhất
            </label>
            <input
              id="prize-1"
              type="text"
              value={props.prizeFirst}
              onChange={(e) => props.setPrizeFirst(e.target.value)}
              placeholder="VD: Cúp + Huy chương Vàng + 5.000.000đ"
              className={s.input}
            />
          </div>
          <div className={s.field}>
            <label htmlFor="prize-2" className={s.label}>
              Phần thưởng Giải Nhì
            </label>
            <input
              id="prize-2"
              type="text"
              value={props.prizeSecond}
              onChange={(e) => props.setPrizeSecond(e.target.value)}
              placeholder="VD: Huy chương Bạc + 3.000.000đ"
              className={s.input}
            />
          </div>
          <div className={s.field}>
            <label htmlFor="prize-3" className={s.label}>
              Phần thưởng Đồng Giải Ba
            </label>
            <input
              id="prize-3"
              type="text"
              value={props.prizeThird}
              onChange={(e) => props.setPrizeThird(e.target.value)}
              placeholder="VD: Huy chương Đồng + 1.500.000đ"
              className={s.input}
            />
          </div>
        </div>
      </div>

      <div className={s.sectionDivider}>
        <div className={s.sectionHead}>
          <div>
            <h3>
              <CreditCard />
              <span>{cT.bankAccountSectionTitle}</span>
            </h3>
            <p>{cT.bankAccountSectionDesc}</p>
          </div>
          <span className={s.tagBadge}>Napas247 / VietQR</span>
        </div>

        <div className={s.grid3}>
          <div className={s.field}>
            <label htmlFor="bank-id" className={s.label}>
              {cT.selectBankLabel} <span className={s.req}>*</span>
            </label>
            <select
              id="bank-id"
              value={props.bankId}
              onChange={(e) => props.setBankId(e.target.value)}
              className={s.select}
            >
              {SUPPORTED_BANKS.map((b) => (
                <option key={b.id} value={b.id}>
                  {b.name}
                </option>
              ))}
            </select>
          </div>

          <div className={s.field}>
            <label htmlFor="bank-acc" className={s.label}>
              {cT.accountNumberLabel} <span className={s.req}>*</span>
            </label>
            <input
              id="bank-acc"
              type="text"
              value={props.accountNumber}
              onChange={(e) => props.setAccountNumber(e.target.value.replace(/\s+/g, ''))}
              placeholder="0988889999"
              className={`${s.input} ${s.tabularInput}`}
            />
          </div>

          <div className={s.field}>
            <label htmlFor="bank-holder" className={s.label}>
              {cT.accountHolderLabel} <span className={s.req}>*</span>
            </label>
            <input
              id="bank-holder"
              type="text"
              value={props.accountHolder}
              onChange={(e) => props.setAccountHolder(e.target.value.toUpperCase())}
              placeholder="BAN TO CHUC GIAI CAU LONG"
              className={`${s.input} ${s.upperInput}`}
            />
          </div>
        </div>

        <div className={s.qrPreview}>
          <div className={s.qrFrame}>
            <QRCodeSVG
              value={`https://img.vietqr.io/image/${props.bankId}-${props.accountNumber}-compact2.png?amount=500000&addInfo=DK%20DEMO%201234&accountName=${encodeURIComponent(
                props.accountHolder
              )}`}
              size={90}
            />
          </div>
          <div className={s.qrInfo}>
            <div className={s.qrTitle}>
              <QrCode size={16} />
              <span>{cT.vietQrPreviewTitle}</span>
            </div>
            <p>
              {SUPPORTED_BANKS.find((b) => b.id === props.bankId)?.shortName} · STK:{' '}
              <strong>{props.accountNumber || '---'}</strong>
            </p>
            <p>
              Chủ tài khoản: <strong>{props.accountHolder || '---'}</strong>
            </p>
            <p>
              Nội dung chuyển khoản sẽ được tự động sinh theo mã đối soát (Ví dụ:{' '}
              <code className={s.qrCode}>DK HN26 5678 8B2F</code>) khi VĐV đăng ký.
            </p>
          </div>
        </div>
      </div>
    </section>
  );
}
