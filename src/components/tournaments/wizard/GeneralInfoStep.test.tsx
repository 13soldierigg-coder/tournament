import React from 'react';
import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { vi as viDict } from '@/i18n/dictionaries/vi';
import { GeneralInfoStep } from './GeneralInfoStep';
import { parseRegulationLines } from '@/hooks/useTournamentWizard';

vi.mock('@/i18n', () => ({
  useLanguage: () => ({ t: viDict, locale: 'vi', setLocale: vi.fn() }),
}));

vi.mock('@/lib/context/AuthContext', () => ({
  useAuth: () => ({ user: { id: 'u-1' }, isAdmin: false, isOrganizer: true, isLoading: false }),
}));

describe('parseRegulationLines', () => {
  it('strips numbering prefixes, bullets, and blank lines while preserving clauses', () => {
    const raw = [
      '1. Áp dụng luật cầu lông BWF.',
      '2) Có mặt trước trận đấu 20 phút.',
      '',
      '- Đôi Nam - Nữ ưu tiên ghép khác nhóm.',
      '• Quyết định của BTC là cuối cùng.',
      '   Hội tụ tinh thần fair-play.  ',
    ].join('\n');

    expect(parseRegulationLines(raw)).toEqual([
      'Áp dụng luật cầu lông BWF.',
      'Có mặt trước trận đấu 20 phút.',
      'Đôi Nam - Nữ ưu tiên ghép khác nhóm.',
      'Quyết định của BTC là cuối cùng.',
      'Hội tụ tinh thần fair-play.',
    ]);
  });
});

describe('GeneralInfoStep', () => {
  it('renders dedicated description, DD/MM/YYYY deadline, banner picker, and regulations fields', () => {
    const setRegulationsText = vi.fn();
    const setRegistrationDeadlineDate = vi.fn();
    const setRegistrationDeadlineTime = vi.fn();
    const setBannerUrl = vi.fn();
    render(
      <GeneralInfoStep
        tournamentName="Giải Cầu Lông Nội Bộ Tổng Kết Cuối Năm 2026"
        setTournamentName={vi.fn()}
        organizer="VT"
        setOrganizer={vi.fn()}
        venue="Nhà thi đấu Thịnh Cầu Bè"
        setVenue={vi.fn()}
        startDate="2026-12-27"
        setStartDate={vi.fn()}
        endDate="2026-12-27"
        setEndDate={vi.fn()}
        registrationDeadlineDate="2026-12-26"
        setRegistrationDeadlineDate={setRegistrationDeadlineDate}
        registrationDeadlineTime="23:59"
        setRegistrationDeadlineTime={setRegistrationDeadlineTime}
        courtsCount={4}
        setCourtsCount={vi.fn()}
        description="Giải đấu nội bộ 2 nhóm gắn kết tình anh em."
        setDescription={vi.fn()}
        regulationsText="Áp dụng luật BWF."
        setRegulationsText={setRegulationsText}
        bannerUrl=""
        setBannerUrl={setBannerUrl}
        totalPrizePool={0}
        setTotalPrizePool={vi.fn()}
        contactPhone="0935004810"
        setContactPhone={vi.fn()}
        contactEmail="ad.thanhvn@gmail.com"
        setContactEmail={vi.fn()}
        prizeFirst="Huy chương Vàng"
        setPrizeFirst={vi.fn()}
        prizeSecond="Huy chương Bạc"
        setPrizeSecond={vi.fn()}
        prizeThird="Huy chương Đồng"
        setPrizeThird={vi.fn()}
        bankId="ACB"
        setBankId={vi.fn()}
        accountNumber="267411"
        setAccountNumber={vi.fn()}
        accountHolder="VO HONG THANH"
        setAccountHolder={vi.fn()}
        branch=""
        setBranch={vi.fn()}
      />
    );

    expect(screen.getByLabelText(/Ngày Bắt Đầu/i)).toHaveValue('27/12/2026');
    const deadlineDateInput = screen.getByLabelText(/Hạn Chốt Đăng Ký/i);
    expect(deadlineDateInput).toHaveValue('26/12/2026');
    fireEvent.change(deadlineDateInput, { target: { value: '25/12/2026' } });
    expect(setRegistrationDeadlineDate).toHaveBeenCalledWith('2026-12-25');

    const deadlineTimeInput = screen.getByLabelText(/Giờ Khóa Đăng Ký/i);
    expect(deadlineTimeInput).toHaveValue('23:59');
    fireEvent.change(deadlineTimeInput, { target: { value: '20:00' } });
    expect(setRegistrationDeadlineTime).toHaveBeenCalledWith('20:00');

    expect(screen.getByLabelText('Mô tả ngắn giới thiệu giải')).toBeInTheDocument();
    const regsBox = screen.getByLabelText('Điều lệ giải (hiển thị tại tab Điều lệ & bản in PDF)');
    expect(regsBox).toHaveValue('Áp dụng luật BWF.');

    fireEvent.change(regsBox, {
      target: { value: '1. Điểm danh trước 20 phút.\n2. Mang giày đế sạch.' },
    });
    expect(setRegulationsText).toHaveBeenCalledWith(
      '1. Điểm danh trước 20 phút.\n2. Mang giày đế sạch.'
    );

    fireEvent.click(screen.getByRole('button', { name: 'Đấu đôi thực tế' }));
    expect(setBannerUrl).toHaveBeenCalledWith('/home/doubles.webp');
  });
});
