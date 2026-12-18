'use client';

import React from 'react';
import { Sparkles } from 'lucide-react';
import { useLanguage } from '@/i18n';
import { EventFormState } from './types';
import s from './wizard.module.css';

interface ScoringRulesStepProps {
  events: EventFormState[];
  updateEvent: (id: string, updates: Partial<EventFormState>) => void;
}

export function ScoringRulesStep({ events, updateEvent }: ScoringRulesStepProps) {
  const { t } = useLanguage();
  const cT = t.adminCreator;

  return (
    <section className={s.sheet}>
      <div className={s.sheetHead}>
        <h2>
          <Sparkles />
          <span>
            {cT.step3Title}: {cT.step3Desc}
          </span>
        </h2>
      </div>

      <div className={s.eventList}>
        {events.map((ev, index) => (
          <div key={ev.id} className={s.eventCard}>
            <div className={s.eventHead}>
              <h3>
                #{index + 1}: {ev.name} ({ev.format})
              </h3>
              <span className={s.eventMetaPill}>{ev.eventType}</span>
            </div>

            {ev.format === 'group_knockout' ? (
              <div className={s.grid2}>
                <div className={s.subPanel}>
                  <h4>{cT.groupScoringLabel}</h4>
                  <div className={s.field}>
                    <label htmlFor={`grp-score-${ev.id}`} className={s.label}>
                      {cT.scoringPresetLabel}
                    </label>
                    <select
                      id={`grp-score-${ev.id}`}
                      value={ev.groupScoringPreset}
                      onChange={(e) =>
                        updateEvent(ev.id, {
                          groupScoringPreset: e.target
                            .value as EventFormState['groupScoringPreset'],
                        })
                      }
                      className={s.select}
                    >
                      <option value="sudden_death_31">{cT.presetSuddenDeath31}</option>
                      <option value="short_15_21">{cT.presetShort15}</option>
                      <option value="bwf_standard_21_30">{cT.presetBwf}</option>
                      <option value="sudden_death_21">{cT.presetSuddenDeath21}</option>
                    </select>
                  </div>
                </div>

                <div className={s.subPanel}>
                  <h4>{cT.knockoutScoringLabel}</h4>
                  <div className={s.field}>
                    <label htmlFor={`ko-score-${ev.id}`} className={s.label}>
                      {cT.scoringPresetLabel}
                    </label>
                    <select
                      id={`ko-score-${ev.id}`}
                      value={ev.scoringPreset}
                      onChange={(e) =>
                        updateEvent(ev.id, {
                          scoringPreset: e.target.value as EventFormState['scoringPreset'],
                        })
                      }
                      className={s.select}
                    >
                      <option value="bwf_standard_21_30">{cT.presetBwf}</option>
                      <option value="short_15_21">{cT.presetShort15}</option>
                      <option value="sudden_death_31">{cT.presetSuddenDeath31}</option>
                      <option value="custom">{cT.presetCustom}</option>
                    </select>
                  </div>
                </div>
              </div>
            ) : (
              <div className={s.subPanel}>
                <div className={s.field}>
                  <label htmlFor={`score-preset-${ev.id}`} className={s.label}>
                    {cT.scoringPresetLabel}
                  </label>
                  <select
                    id={`score-preset-${ev.id}`}
                    value={ev.scoringPreset}
                    onChange={(e) =>
                      updateEvent(ev.id, {
                        scoringPreset: e.target.value as EventFormState['scoringPreset'],
                      })
                    }
                    className={s.select}
                  >
                    <option value="bwf_standard_21_30">{cT.presetBwf}</option>
                    <option value="short_15_21">{cT.presetShort15}</option>
                    <option value="sudden_death_31">{cT.presetSuddenDeath31}</option>
                    <option value="sudden_death_21">{cT.presetSuddenDeath21}</option>
                    <option value="custom">{cT.presetCustom}</option>
                  </select>
                </div>

                {ev.scoringPreset === 'custom' && (
                  <div className={s.customRulesBox}>
                    <div className={s.field}>
                      <label htmlFor={`games-${ev.id}`} className={s.label}>
                        {cT.gamesPerMatchLabel}
                      </label>
                      <select
                        id={`games-${ev.id}`}
                        value={ev.gamesPerMatch}
                        onChange={(e) =>
                          updateEvent(ev.id, {
                            gamesPerMatch: parseInt(e.target.value, 10) as 1 | 3 | 5,
                          })
                        }
                        className={s.select}
                      >
                        <option value={1}>1 Set</option>
                        <option value={3}>3 Sets (Thắng 2)</option>
                        <option value={5}>5 Sets (Thắng 3)</option>
                      </select>
                    </div>

                    <div className={s.field}>
                      <label htmlFor={`pts-${ev.id}`} className={s.label}>
                        {cT.pointsPerGameLabel}
                      </label>
                      <input
                        id={`pts-${ev.id}`}
                        type="number"
                        value={ev.pointsPerGame}
                        onChange={(e) =>
                          updateEvent(ev.id, {
                            pointsPerGame: parseInt(e.target.value, 10) || 21,
                          })
                        }
                        className={`${s.input} ${s.tabularInput}`}
                      />
                    </div>

                    <div className={s.field}>
                      <label htmlFor={`cap-${ev.id}`} className={s.label}>
                        {cT.maxCapLabel}
                      </label>
                      <input
                        id={`cap-${ev.id}`}
                        type="number"
                        value={ev.maxCapPoints}
                        onChange={(e) =>
                          updateEvent(ev.id, {
                            maxCapPoints: parseInt(e.target.value, 10) || 30,
                          })
                        }
                        className={`${s.input} ${s.tabularInput}`}
                      />
                    </div>

                    <label className={s.checkRow} htmlFor={`sd-${ev.id}`}>
                      <input
                        type="checkbox"
                        id={`sd-${ev.id}`}
                        checked={ev.isSuddenDeath}
                        onChange={(e) => updateEvent(ev.id, { isSuddenDeath: e.target.checked })}
                        className={s.checkbox}
                      />
                      <span>{cT.suddenDeathLabel}</span>
                    </label>
                  </div>
                )}
              </div>
            )}
          </div>
        ))}
      </div>
    </section>
  );
}
