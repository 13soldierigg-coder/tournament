import React from 'react';
import { fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import CourtScoringConsole from './CourtScoringConsole';
import { setPreviewCourtPin } from '@/lib/courtPinSession';

vi.mock('next/navigation', () => ({
  useParams: () => ({ slug: 'demo-sai-gon-cup-2027', courtNumber: '1' }),
  useRouter: () => ({ push: vi.fn() }),
}));

vi.mock('@/i18n', () => ({
  useLanguage: () => ({ locale: 'vi', setLocale: vi.fn() }),
}));

vi.mock('@/components/home/PublicLayout', () => ({
  PublicLayout: ({ children }: { children: React.ReactNode }) => <div>{children}</div>,
}));

describe('CourtScoringConsole preview workflow', () => {
  beforeEach(() => {
    localStorage.clear();
    vi.stubEnv('NODE_ENV', 'development');
    setPreviewCourtPin('demo-sai-gon-cup-2027', 1, '4821', 'Trọng tài Hùng');
    localStorage.setItem(
      'vt-board:shuttle:demo-sai-gon-cup-2027',
      JSON.stringify({
        published: false,
        teams: [
          {
            id: 'team-1',
            event: 'md',
            name: 'Hùng / Thanh',
            club: 'CLB VT',
            members: ['a1', 'a2'],
          },
          {
            id: 'team-2',
            event: 'md',
            name: 'Cường / Danh',
            club: 'CLB Sao Mai',
            members: ['a3', 'a4'],
          },
        ],
        matches: [
          {
            id: 'm-1',
            event: 'md',
            stage: 'group',
            round: 1,
            position: 0,
            number: 1,
            group: 'A',
            label: 'Bảng A · Vòng 1',
            a: 'team-1',
            b: 'team-2',
            games: [],
            pa: 0,
            pb: 0,
            version: 1,
            status: 'ready',
            bye: false,
            court: 1,
            time: '2027-01-09T14:00:00+07:00',
            minutes: 15,
          },
        ],
      })
    );
  });

  afterEach(() => {
    vi.unstubAllEnvs();
    localStorage.clear();
  });

  it('unlocks court with valid PIN, starts match, scores +1, undoes -1, and reverts start', async () => {
    render(<CourtScoringConsole preview />);

    expect(await screen.findByText('Mở Bảng Chấm Điểm Sân 1')).toBeInTheDocument();

    const pinInput = screen.getByLabelText('Mã PIN Sân 1');
    fireEvent.change(pinInput, { target: { value: '9999' } });
    fireEvent.click(screen.getByRole('button', { name: 'Vào Sân 1' }));

    expect(
      await screen.findByText('Mã PIN sân không chính xác. Vui lòng nhập lại.')
    ).toBeInTheDocument();

    fireEvent.change(pinInput, { target: { value: '4821' } });
    fireEvent.click(screen.getByRole('button', { name: 'Vào Sân 1' }));

    expect(await screen.findByText('Sài Gòn Cup 2027')).toBeInTheDocument();
    expect(screen.getByText('Trọng tài Hùng')).toBeInTheDocument();
    expect(screen.getByText('09/01/2027 14:00')).toBeInTheDocument();
    expect(screen.getByText('Hùng / Thanh')).toBeInTheDocument();
    expect(screen.getByText('Cường / Danh')).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Bắt đầu trận' }));

    const plusBtn = await screen.findByRole('button', { name: 'Cộng 1 điểm Hùng / Thanh' });
    fireEvent.click(plusBtn);

    const minusBtn = await screen.findByRole('button', { name: 'Trừ 1 điểm Hùng / Thanh' });
    expect(minusBtn).not.toBeDisabled();
    expect(await screen.findByText('1')).toBeInTheDocument();

    fireEvent.click(minusBtn);
    const revertBtn = await screen.findByRole('button', {
      name: 'Thu hồi Bắt đầu (trả về chờ đấu)',
    });
    expect(revertBtn).toBeInTheDocument();

    fireEvent.click(revertBtn);
    expect(await screen.findByRole('button', { name: 'Bắt đầu trận' })).toBeInTheDocument();
  });
});
