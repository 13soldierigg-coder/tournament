import React, { useState } from 'react';
import { fireEvent, render, screen, within } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { vi as viDict } from '@/i18n/dictionaries/vi';
import { ScoringRulesStep } from './ScoringRulesStep';
import type { EventFormState } from './types';

vi.mock('@/i18n', () => ({
  useLanguage: () => ({ t: viDict, locale: 'vi', setLocale: vi.fn() }),
}));

function buildInitialEvent(): EventFormState {
  return {
    id: 'ev-1',
    name: 'Đôi Nam - Nữ',
    eventType: 'xd',
    format: 'group_knockout',
    groupCount: 2,
    advancingPerGroup: 2,
    advancementRule: 'best_runner_ups',
    knockoutMapping: 'cross_p1',
    scoringPreset: 'bwf_standard_21_30',
    groupScoringPreset: 'sudden_death_31',
    groupGamesPerMatch: 1,
    groupPointsPerGame: 31,
    groupMaxCapPoints: 31,
    groupIsSuddenDeath: true,
    gamesPerMatch: 3,
    pointsPerGame: 21,
    maxCapPoints: 30,
    isSuddenDeath: false,
    separateClubsR1: true,
    separateClubsGroups: true,
    bwfSeeding: true,
    entryFee: 200000,
  };
}

function Harness({ onChangeSpy }: { onChangeSpy: (ev: EventFormState) => void }) {
  const [events, setEvents] = useState<EventFormState[]>([buildInitialEvent()]);
  const updateEvent = (id: string, updates: Partial<EventFormState>) => {
    setEvents((prev) =>
      prev.map((ev) => {
        if (ev.id !== id) return ev;
        const next = { ...ev, ...updates };
        onChangeSpy(next);
        return next;
      })
    );
  };
  return <ScoringRulesStep events={events} updateEvent={updateEvent} />;
}

describe('ScoringRulesStep', () => {
  it('supports independent Tự Tùy Chỉnh (Custom) rules for both Vòng Bảng and Vòng Knockout', () => {
    let latest = buildInitialEvent();
    render(
      <Harness
        onChangeSpy={(next) => {
          latest = next;
        }}
      />
    );

    const groupSection = screen.getByText('Tính điểm Vòng Bảng:').closest('div')!;
    const koSection = screen.getByText('Tính điểm Vòng Knockout:').closest('div')!;

    const groupSelect = within(groupSection).getByLabelText('Gói Luật Tính Điểm Nhanh');
    const koSelect = within(koSection).getByLabelText('Gói Luật Tính Điểm Nhanh');

    expect(
      within(groupSelect).getByRole('option', { name: 'Tự Tùy Chỉnh (Custom)' })
    ).toBeInTheDocument();
    expect(
      within(koSelect).getByRole('option', { name: 'Tự Tùy Chỉnh (Custom)' })
    ).toBeInTheDocument();

    // Switch Group Stage to Custom and configure 1 game to 25 Sudden Death without affecting KO
    fireEvent.change(groupSelect, { target: { value: 'custom' } });

    const groupPtsInput = within(groupSection).getByLabelText('Điểm Chuẩn Mỗi Hiệp');
    fireEvent.change(groupPtsInput, { target: { value: '' } });
    fireEvent.change(groupPtsInput, { target: { value: '25' } });
    fireEvent.blur(groupPtsInput);

    expect(latest.groupScoringPreset).toBe('custom');
    expect(latest.groupGamesPerMatch).toBe(1);
    expect(latest.groupPointsPerGame).toBe(25);
    expect(latest.groupMaxCapPoints).toBe(25);
    expect(latest.groupIsSuddenDeath).toBe(true);
    expect(latest.scoringPreset).toBe('bwf_standard_21_30');
    expect(latest.pointsPerGame).toBe(21);

    // Toggle Group Sudden Death OFF -> unlocks cap input and sets valid cap > pointsPerGame
    const groupSdCheckbox = within(groupSection).getByLabelText(/Luật Chạm Thắng Luôn/i);
    fireEvent.click(groupSdCheckbox);
    expect(latest.groupIsSuddenDeath).toBe(false);
    expect(latest.groupMaxCapPoints).toBe(34);
    expect(within(groupSection).getByLabelText('Điểm Chạm Trần (Max Cap)')).not.toBeDisabled();

    // Switch Knockout Stage to Custom independently
    fireEvent.change(koSelect, { target: { value: 'custom' } });
    const koPtsInput = within(koSection).getByLabelText('Điểm Chuẩn Mỗi Hiệp');
    fireEvent.change(koPtsInput, { target: { value: '15' } });
    fireEvent.blur(koPtsInput);

    expect(latest.scoringPreset).toBe('custom');
    expect(latest.pointsPerGame).toBe(15);
    expect(latest.groupPointsPerGame).toBe(25);
  });
});
