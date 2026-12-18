'use client';

import React from 'react';
import { Layers, Plus, Trash2, Trophy } from 'lucide-react';
import { useLanguage } from '@/i18n';
import { isDoublesEvent } from '@/components/organizer/manualEntries';
import {
  getPresetsForEventType,
  normalizePresetForEventType,
} from '@/components/organizer/tieredPairing';
import { EventFormState } from './types';
import s from './wizard.module.css';

interface EventsConfigStepProps {
  events: EventFormState[];
  addEvent: () => void;
  removeEvent: (id: string) => void;
  updateEvent: (id: string, updates: Partial<EventFormState>) => void;
}

export function EventsConfigStep({
  events,
  addEvent,
  removeEvent,
  updateEvent,
}: EventsConfigStepProps) {
  const { t } = useLanguage();
  const cT = t.adminCreator;

  return (
    <section className={s.sheet}>
      <div className={s.sheetHead}>
        <h2>
          <Layers />
          <span>
            {cT.step2Title}: {cT.step2Desc}
          </span>
        </h2>
        <button type="button" onClick={addEvent} className={s.addEventBtn}>
          <Plus size={16} />
          {cT.addEventButton}
        </button>
      </div>

      <div className={s.eventList}>
        {events.map((ev, index) => (
          <div key={ev.id} className={s.eventCard}>
            <div className={s.eventHead}>
              <h3>Nội dung #{index + 1}</h3>
              {events.length > 1 && (
                <button
                  type="button"
                  onClick={() => removeEvent(ev.id)}
                  className={s.removeBtn}
                  title="Xóa nội dung"
                  aria-label={`Xóa nội dung #${index + 1}`}
                >
                  <Trash2 size={17} />
                </button>
              )}
            </div>

            <div className={s.grid4}>
              <div className={s.field}>
                <label htmlFor={`ev-name-${ev.id}`} className={s.label}>
                  {cT.eventNameLabel}
                </label>
                <input
                  id={`ev-name-${ev.id}`}
                  type="text"
                  value={ev.name}
                  onChange={(e) => updateEvent(ev.id, { name: e.target.value })}
                  className={s.input}
                />
              </div>

              <div className={s.field}>
                <label htmlFor={`ev-type-${ev.id}`} className={s.label}>
                  {cT.eventTypeLabel}
                </label>
                <select
                  id={`ev-type-${ev.id}`}
                  value={ev.eventType}
                  onChange={(e) => {
                    const nextType = e.target.value as EventFormState['eventType'];
                    const isDoubles = isDoublesEvent(nextType);
                    updateEvent(ev.id, {
                      eventType: nextType,
                      pairingMode: isDoubles ? ev.pairingMode || 'fixed_pair' : 'fixed_pair',
                      pairingPreset: isDoubles
                        ? normalizePresetForEventType(nextType, ev.pairingPreset)
                        : undefined,
                    });
                  }}
                  className={s.select}
                >
                  <option value="md">Đôi Nam (MD)</option>
                  <option value="ms">Đơn Nam (MS)</option>
                  <option value="wd">Đôi Nữ (WD)</option>
                  <option value="ws">Đơn Nữ (WS)</option>
                  <option value="xd">Đôi Nam Nữ (XD)</option>
                </select>
              </div>

              <div className={s.field}>
                <label htmlFor={`ev-format-${ev.id}`} className={s.label}>
                  {cT.formatLabel}
                </label>
                <select
                  id={`ev-format-${ev.id}`}
                  value={ev.format}
                  onChange={(e) =>
                    updateEvent(ev.id, {
                      format: e.target.value as EventFormState['format'],
                    })
                  }
                  className={s.select}
                >
                  <option value="group_knockout">{cT.formatGroupKnockout}</option>
                  <option value="knockout">{cT.formatKnockout}</option>
                  <option value="round_robin">{cT.formatRoundRobin}</option>
                </select>
              </div>

              <div className={s.field}>
                <label htmlFor={`ev-fee-${ev.id}`} className={s.label}>
                  {cT.entryFeeLabel}
                </label>
                <input
                  id={`ev-fee-${ev.id}`}
                  type="number"
                  step={50000}
                  min={0}
                  value={ev.entryFee}
                  onChange={(e) =>
                    updateEvent(ev.id, { entryFee: parseInt(e.target.value, 10) || 0 })
                  }
                  className={`${s.input} ${s.tabularInput}`}
                />
              </div>
            </div>

            {isDoublesEvent(ev.eventType) && (
              <div className={s.subPanel}>
                <div className={s.grid2}>
                  <div className={s.field}>
                    <label htmlFor={`ev-pair-mode-${ev.id}`} className={s.label}>
                      Hình thức lập đôi
                    </label>
                    <select
                      id={`ev-pair-mode-${ev.id}`}
                      value={ev.pairingMode || 'fixed_pair'}
                      onChange={(e) => {
                        const nextMode = e.target.value as 'fixed_pair' | 'draw_tiered';
                        updateEvent(ev.id, {
                          pairingMode: nextMode,
                          pairingPreset:
                            nextMode === 'draw_tiered'
                              ? normalizePresetForEventType(ev.eventType, ev.pairingPreset)
                              : ev.pairingPreset,
                        });
                      }}
                      className={s.select}
                    >
                      <option value="fixed_pair">Đăng ký theo đôi cố định (1 đơn = 1 cặp)</option>
                      <option value="draw_tiered">
                        Chia trình – Bốc thăm ghép cặp (Đăng ký cá nhân)
                      </option>
                    </select>
                    <span className={s.hint}>
                      {ev.pairingMode === 'draw_tiered'
                        ? 'Mỗi VĐV tự đăng ký lẻ và đóng lệ phí cá nhân; BTC chia giỏ A/B/C/D rồi bốc thăm ghép đôi.'
                        : 'Một VĐV đại diện đăng ký sẵn đồng đội và thanh toán cho cả đôi.'}
                    </span>
                  </div>

                  {ev.pairingMode === 'draw_tiered' && (
                    <div className={s.field}>
                      <label htmlFor={`ev-pair-preset-${ev.id}`} className={s.label}>
                        Quy tắc chia bậc ghép cặp
                      </label>
                      <select
                        id={`ev-pair-preset-${ev.id}`}
                        value={normalizePresetForEventType(ev.eventType, ev.pairingPreset)}
                        onChange={(e) => updateEvent(ev.id, { pairingPreset: e.target.value })}
                        className={s.select}
                      >
                        {getPresetsForEventType(ev.eventType).map((preset) => (
                          <option key={preset.id} value={preset.id}>
                            {preset.nameVi}
                          </option>
                        ))}
                      </select>
                      <span className={s.hint}>
                        BTC có thể chuyển bậc VĐV và hoán đổi cặp trước khi chốt sang bốc thăm bảng.
                      </span>
                    </div>
                  )}
                </div>
              </div>
            )}

            {ev.format === 'group_knockout' && (
              <div className={s.subPanel}>
                <div className={s.grid2}>
                  <div className={s.field}>
                    <label htmlFor={`ev-groups-${ev.id}`} className={s.label}>
                      {cT.groupCountLabel}
                    </label>
                    <select
                      id={`ev-groups-${ev.id}`}
                      value={ev.groupCount}
                      onChange={(e) =>
                        updateEvent(ev.id, { groupCount: parseInt(e.target.value, 10) })
                      }
                      className={s.select}
                    >
                      <option value={2}>2 Bảng (A, B)</option>
                      <option value={3}>3 Bảng (A, B, C)</option>
                      <option value={4}>4 Bảng (A, B, C, D)</option>
                      <option value={5}>5 Bảng (A → E)</option>
                      <option value={6}>6 Bảng (A → F)</option>
                      <option value={7}>7 Bảng (A → G)</option>
                      <option value={8}>8 Bảng (A → H)</option>
                    </select>
                  </div>

                  <div className={s.field}>
                    <label htmlFor={`ev-adv-${ev.id}`} className={s.label}>
                      {cT.advancingCountLabel}
                    </label>
                    <select
                      id={`ev-adv-${ev.id}`}
                      value={ev.advancingPerGroup}
                      onChange={(e) =>
                        updateEvent(ev.id, {
                          advancingPerGroup: parseInt(e.target.value, 10),
                        })
                      }
                      className={s.select}
                    >
                      <option value={2}>2 Đội (Nhất &amp; Nhì bảng)</option>
                      <option value={1}>1 Đội (Chỉ Nhất bảng)</option>
                    </select>
                  </div>
                </div>

                <div className={s.field}>
                  <label htmlFor={`ev-rule-${ev.id}`} className={s.label}>
                    {cT.advancementRuleLabel}
                  </label>
                  <select
                    id={`ev-rule-${ev.id}`}
                    value={ev.advancementRule || 'best_runner_ups'}
                    onChange={(e) =>
                      updateEvent(ev.id, {
                        advancementRule: e.target.value as EventFormState['advancementRule'],
                      })
                    }
                    className={s.select}
                  >
                    <option value="best_runner_ups">{cT.ruleBestRunnerUps}</option>
                    <option value="all_top_two">{cT.ruleAllTopTwo}</option>
                    <option value="winners_only">{cT.ruleWinnersOnly}</option>
                  </select>
                </div>
              </div>
            )}

            <div className={s.checkToggleRow}>
              <label className={s.checkRow}>
                <input
                  type="checkbox"
                  checked={ev.hasCustomPrizes || false}
                  onChange={(e) => updateEvent(ev.id, { hasCustomPrizes: e.target.checked })}
                  className={s.checkbox}
                />
                <span>Cơ cấu giải thưởng riêng cho nội dung này</span>
              </label>
              <span className={s.inheritState}>
                {ev.hasCustomPrizes ? (
                  <>
                    <Trophy
                      size={13}
                      style={{ display: 'inline', verticalAlign: '-2px', marginRight: 5 }}
                    />
                    Đang dùng cơ cấu riêng
                  </>
                ) : (
                  'Kế thừa giải thưởng chung'
                )}
              </span>
            </div>

            {ev.hasCustomPrizes && (
              <div className={`${s.prizeBox} ${s.grid3}`}>
                <div className={s.field}>
                  <label htmlFor={`ev-p1-${ev.id}`} className={s.label}>
                    Giải Nhất
                  </label>
                  <input
                    id={`ev-p1-${ev.id}`}
                    type="text"
                    value={ev.prizeFirst || ''}
                    onChange={(e) => updateEvent(ev.id, { prizeFirst: e.target.value })}
                    placeholder="VD: Cúp + 5.000.000 VNĐ"
                    className={s.input}
                  />
                </div>
                <div className={s.field}>
                  <label htmlFor={`ev-p2-${ev.id}`} className={s.label}>
                    Giải Nhì
                  </label>
                  <input
                    id={`ev-p2-${ev.id}`}
                    type="text"
                    value={ev.prizeSecond || ''}
                    onChange={(e) => updateEvent(ev.id, { prizeSecond: e.target.value })}
                    placeholder="VD: HCB + 3.000.000 VNĐ"
                    className={s.input}
                  />
                </div>
                <div className={s.field}>
                  <label htmlFor={`ev-p3-${ev.id}`} className={s.label}>
                    Đồng Giải Ba
                  </label>
                  <input
                    id={`ev-p3-${ev.id}`}
                    type="text"
                    value={ev.prizeThird || ''}
                    onChange={(e) => updateEvent(ev.id, { prizeThird: e.target.value })}
                    placeholder="VD: HCĐ + 1.500.000 VNĐ"
                    className={s.input}
                  />
                </div>
              </div>
            )}
          </div>
        ))}
      </div>
    </section>
  );
}
