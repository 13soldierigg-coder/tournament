import React from 'react';
import { fireEvent, render, screen, within } from '@testing-library/react';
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

describe('CourtScoringConsole dedicated live view & BWF doubles service tracker', () => {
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

  it('switches into dedicated live view, sets server/receiver, tracks BWF service-over automatically, and supports -1 undo', async () => {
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

    // Start match -> switches to dedicated full-screen umpire mode
    fireEvent.click(screen.getByRole('button', { name: 'Bắt đầu trận' }));

    const diagram = await screen.findByLabelText('Sơ đồ vị trí đứng trên sân');
    expect(diagram).toBeInTheDocument();
    expect(screen.queryByText('Sắp thi đấu trên Sân 1')).not.toBeInTheDocument();

    // Select server Thanh (Team A) and receiver Danh (Team B)
    const picker = screen.getByLabelText('Chọn người giao cầu và nhận cầu');
    fireEvent.click(within(picker).getByRole('button', { name: 'Thanh' }));
    const danhButtons = within(picker).getAllByRole('button', { name: 'Danh' });
    fireEvent.click(danhButtons[danhButtons.length - 1]);
    fireEvent.click(within(picker).getByRole('button', { name: 'Áp dụng vị trí đứng' }));

    const scoreControls = screen.getByLabelText('Bảng ghi điểm trực tiếp');
    expect(within(scoreControls).getByText('Giao: Thanh')).toBeInTheDocument();
    expect(within(scoreControls).getByText('Nhận: Danh')).toBeInTheDocument();

    // Point for serving side (Team A: 1-0) -> Thanh swaps to Left, Cường becomes receiver
    fireEvent.click(screen.getByRole('button', { name: 'Cộng 1 điểm Hùng / Thanh' }));
    expect(await within(scoreControls).findByText('1')).toBeInTheDocument();
    expect(within(scoreControls).getByText('Giao: Thanh')).toBeInTheDocument();
    expect(within(scoreControls).getByText('Nhận: Cường')).toBeInTheDocument();

    // Point for receiving side (Team B: 1-1) -> automatic service-over to Cường without swapping boxes!
    fireEvent.click(screen.getByRole('button', { name: 'Cộng 1 điểm Cường / Danh' }));
    expect(await within(scoreControls).findByText('Giao: Cường')).toBeInTheDocument();
    expect(within(scoreControls).getByText('Nhận: Thanh')).toBeInTheDocument();

    // Undo -1 on Team B -> restores 1-0 and Thanh serving again
    fireEvent.click(screen.getByRole('button', { name: 'Trừ 1 điểm Cường / Danh' }));
    expect(await within(scoreControls).findByText('Giao: Thanh')).toBeInTheDocument();
    expect(within(scoreControls).getByText('Nhận: Cường')).toBeInTheDocument();

    // Undo -1 on Team A -> back to 0-0 and revert accidental start back to queue view
    fireEvent.click(screen.getByRole('button', { name: 'Trừ 1 điểm Hùng / Thanh' }));
    const revertBtn = await screen.findByRole('button', {
      name: 'Thu hồi Bắt đầu (trả về chờ đấu)',
    });
    fireEvent.click(revertBtn);
    expect(await screen.findByRole('button', { name: 'Bắt đầu trận' })).toBeInTheDocument();
  });

  it('allows direct match score entry from queue, editing completed score, and clearing back to ready', async () => {
    render(<CourtScoringConsole preview />);

    expect(await screen.findByText('Mở Bảng Chấm Điểm Sân 1')).toBeInTheDocument();
    fireEvent.change(screen.getByLabelText('Mã PIN Sân 1'), { target: { value: '4821' } });
    fireEvent.click(screen.getByRole('button', { name: 'Vào Sân 1' }));

    expect(await screen.findByText('Hùng / Thanh')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Nhập tỷ số nhanh' }));

    // Enter valid Bo3 2-0 score
    fireEvent.change(screen.getByLabelText('Điểm Hùng / Thanh Ván 1'), { target: { value: '21' } });
    fireEvent.change(screen.getByLabelText('Điểm Cường / Danh Ván 1'), { target: { value: '16' } });
    fireEvent.change(screen.getByLabelText('Điểm Hùng / Thanh Ván 2'), { target: { value: '21' } });
    fireEvent.change(screen.getByLabelText('Điểm Cường / Danh Ván 2'), { target: { value: '18' } });
    fireEvent.click(screen.getByRole('button', { name: 'Lưu tỷ số' }));

    // Match moves to Completed with saved scores 21-16 and 21-18
    expect(await screen.findByText('21–16')).toBeInTheDocument();
    expect(screen.getByText('21–18')).toBeInTheDocument();

    // Open Edit score and clear match back to ready
    fireEvent.click(screen.getByRole('button', { name: 'Sửa tỷ số' }));
    fireEvent.click(screen.getByRole('button', { name: 'Xóa tỷ số' }));
    fireEvent.click(screen.getByRole('button', { name: 'Xác nhận xóa' }));

    expect(await screen.findByRole('button', { name: 'Bắt đầu trận' })).toBeInTheDocument();
  });
});
