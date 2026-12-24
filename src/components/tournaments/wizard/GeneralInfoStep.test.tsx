import React from 'react';
import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { vi as viDict } from '@/i18n/dictionaries/vi';
import { GeneralInfoStep } from './GeneralInfoStep';
import { parseRegulationLines } from '@/hooks/useTournamentWizard';

vi.mock('@/i18n', () => ({
  useLanguage: () => ({ t: viDict, locale: 'vi', setLocale: vi.fn() }),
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
  it('renders dedicated description and regulations fields and updates regulationsText', () => {
    const setRegulationsText = vi.fn();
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
        courtsCount={4}
        setCourtsCount={vi.fn()}
        description="Giải đấu nội bộ 2 nhóm gắn kết tình anh em."
        setDescription={vi.fn()}
        regulationsText="Áp dụng luật BWF."
        setRegulationsText={setRegulationsText}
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

    expect(screen.getByLabelText('Mô tả ngắn giới thiệu giải')).toBeInTheDocument();
    const regsBox = screen.getByLabelText('Điều lệ giải (hiển thị tại tab Điều lệ & bản in PDF)');
    expect(regsBox).toHaveValue('Áp dụng luật BWF.');

    fireEvent.change(regsBox, {
      target: { value: '1. Điểm danh trước 20 phút.\n2. Mang giày đế sạch.' },
    });
    expect(setRegulationsText).toHaveBeenCalledWith(
      '1. Điểm danh trước 20 phút.\n2. Mang giày đế sạch.'
    );
  });
});
