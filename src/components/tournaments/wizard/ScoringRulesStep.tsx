'use client';

import React, { useEffect, useState } from 'react';
import { Sparkles } from 'lucide-react';
import { useLanguage } from '@/i18n';
import { EventFormState } from './types';
import s from './wizard.module.css';

interface ScoringRulesStepProps {
  events: EventFormState[];
  updateEvent: (id: string, updates: Partial<EventFormState>) => void;
}

interface CustomScoringFieldsProps {
  idPrefix: string;
  compact?: boolean;
  gamesPerMatch: 1 | 3 | 5;
  pointsPerGame: number;
  maxCapPoints: number;
  isSuddenDeath: boolean;
  en: boolean;
  labels: {
    gamesPerMatchLabel: string;
    pointsPerGameLabel: string;
    maxCapLabel: string;
    suddenDeathLabel: string;
  };
  onChange: (patch: {
    gamesPerMatch?: 1 | 3 | 5;
    pointsPerGame?: number;
    maxCapPoints?: number;
    isSuddenDeath?: boolean;
  }) => void;
}

function CustomScoringFields({
  idPrefix,
  compact = false,
  gamesPerMatch,
  pointsPerGame,
  maxCapPoints,
  isSuddenDeath,
  en,
  labels,
  onChange,
}: CustomScoringFieldsProps) {
  const [pointsDraft, setPointsDraft] = useState(String(pointsPerGame));
  const [capDraft, setCapDraft] = useState(String(isSuddenDeath ? pointsPerGame : maxCapPoints));

  useEffect(() => {
    setPointsDraft(String(pointsPerGame));
  }, [pointsPerGame]);

  useEffect(() => {
    setCapDraft(String(isSuddenDeath ? pointsPerGame : maxCapPoints));
  }, [maxCapPoints, pointsPerGame, isSuddenDeath]);

  const computeDefaultCap = (pts: number) => (pts === 15 ? 21 : Math.min(99, pts + 9));
  const setsToWin = Math.floor(gamesPerMatch / 2) + 1;

  const summaryText = isSuddenDeath
    ? en
      ? gamesPerMatch === 1
        ? `1 game · first to ${pointsPerGame} points wins immediately`
        : `Best of ${gamesPerMatch} (first to ${setsToWin}) · ${pointsPerGame} pts Sudden Death`
      : gamesPerMatch === 1
        ? `1 ván · chạm ${pointsPerGame} điểm thắng luôn`
        : `${gamesPerMatch} ván (thắng ${setsToWin}) · chạm ${pointsPerGame} điểm thắng luôn`
    : en
      ? gamesPerMatch === 1
        ? `1 game · ${pointsPerGame} pts (win by 2, cap ${maxCapPoints})`
        : `Best of ${gamesPerMatch} (first to ${setsToWin}) · ${pointsPerGame} pts (win by 2, cap ${maxCapPoints})`
      : gamesPerMatch === 1
        ? `1 ván · ${pointsPerGame} điểm (cách 2, trần ${maxCapPoints})`
        : `${gamesPerMatch} ván (thắng ${setsToWin}) · ${pointsPerGame} điểm (cách 2, trần ${maxCapPoints})`;

  return (
    <div className={compact ? `${s.customRulesBox} ${s.customRulesCompact}` : s.customRulesBox}>
      <div className={s.field}>
        <label htmlFor={`${idPrefix}-games`} className={s.label}>
          {labels.gamesPerMatchLabel}
        </label>
        <select
          id={`${idPrefix}-games`}
          value={gamesPerMatch}
          onChange={(e) =>
            onChange({
              gamesPerMatch: parseInt(e.target.value, 10) as 1 | 3 | 5,
            })
          }
          className={s.select}
        >
          <option value={1}>{en ? '1 Game' : '1 Ván (Set)'}</option>
          <option value={3}>{en ? 'Best of 3' : '3 Ván (Thắng 2)'}</option>
          <option value={5}>{en ? 'Best of 5' : '5 Ván (Thắng 3)'}</option>
        </select>
      </div>

      <div className={s.field}>
        <label htmlFor={`${idPrefix}-pts`} className={s.label}>
          {labels.pointsPerGameLabel}
        </label>
        <input
          id={`${idPrefix}-pts`}
          type="number"
          min={1}
          max={99}
          value={pointsDraft}
          onChange={(e) => {
            const raw = e.target.value;
            setPointsDraft(raw);
            const parsed = parseInt(raw, 10);
            if (!Number.isNaN(parsed) && parsed >= 1 && parsed <= 99) {
              const patch: { pointsPerGame: number; maxCapPoints?: number } = {
                pointsPerGame: parsed,
              };
              if (isSuddenDeath) {
                patch.maxCapPoints = parsed;
              } else if (maxCapPoints <= parsed) {
                patch.maxCapPoints = computeDefaultCap(parsed);
              }
              onChange(patch);
            }
          }}
          onBlur={() => {
            const parsed = parseInt(pointsDraft, 10);
            const safe = Number.isNaN(parsed)
              ? Math.min(99, Math.max(1, pointsPerGame || 21))
              : Math.min(99, Math.max(1, parsed));
            setPointsDraft(String(safe));
            const patch: { pointsPerGame: number; maxCapPoints?: number } = {
              pointsPerGame: safe,
            };
            if (isSuddenDeath) {
              patch.maxCapPoints = safe;
            } else if (maxCapPoints <= safe) {
              patch.maxCapPoints = computeDefaultCap(safe);
            }
            onChange(patch);
          }}
          className={`${s.input} ${s.tabularInput}`}
        />
      </div>

      <div className={s.field}>
        <label htmlFor={`${idPrefix}-cap`} className={s.label}>
          {labels.maxCapLabel}
        </label>
        <input
          id={`${idPrefix}-cap`}
          type="number"
          min={Math.min(99, pointsPerGame + 1)}
          max={99}
          disabled={isSuddenDeath}
          value={isSuddenDeath ? String(pointsPerGame) : capDraft}
          onChange={(e) => {
            const raw = e.target.value;
            setCapDraft(raw);
            const parsed = parseInt(raw, 10);
            if (!Number.isNaN(parsed) && parsed > pointsPerGame && parsed <= 99) {
              onChange({ maxCapPoints: parsed });
            }
          }}
          onBlur={() => {
            if (isSuddenDeath) return;
            const minAllowed = Math.min(99, pointsPerGame + 1);
            const parsed = parseInt(capDraft, 10);
            const safe = Number.isNaN(parsed)
              ? Math.max(minAllowed, maxCapPoints)
              : Math.min(99, Math.max(minAllowed, parsed));
            setCapDraft(String(safe));
            onChange({ maxCapPoints: safe });
          }}
          className={`${s.input} ${s.tabularInput}`}
        />
      </div>

      <label
        className={compact ? `${s.checkRow} ${s.customCheckFull}` : s.checkRow}
        htmlFor={`${idPrefix}-sd`}
      >
        <input
          type="checkbox"
          id={`${idPrefix}-sd`}
          checked={isSuddenDeath}
          onChange={(e) => {
            const checked = e.target.checked;
            onChange({
              isSuddenDeath: checked,
              maxCapPoints: checked
                ? pointsPerGame
                : maxCapPoints > pointsPerGame
                  ? maxCapPoints
                  : computeDefaultCap(pointsPerGame),
            });
          }}
          className={s.checkbox}
        />
        <span>{labels.suddenDeathLabel}</span>
      </label>

      <p className={s.ruleSummaryHint}>{summaryText}</p>
    </div>
  );
}

export function ScoringRulesStep({ events, updateEvent }: ScoringRulesStepProps) {
  const { t, locale } = useLanguage();
  const cT = t.adminCreator;
  const en = locale === 'en';
  const labels = {
    gamesPerMatchLabel: cT.gamesPerMatchLabel,
    pointsPerGameLabel: cT.pointsPerGameLabel,
    maxCapLabel: cT.maxCapLabel,
    suddenDeathLabel: cT.suddenDeathLabel,
  };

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
                      <option value="sudden_death_21">{cT.presetSuddenDeath21}</option>
                      <option value="short_15_21">{cT.presetShort15}</option>
                      <option value="bwf_standard_21_30">{cT.presetBwf}</option>
                      <option value="custom">{cT.presetCustom}</option>
                    </select>
                  </div>

                  {ev.groupScoringPreset === 'custom' && (
                    <CustomScoringFields
                      idPrefix={`grp-${ev.id}`}
                      compact
                      gamesPerMatch={ev.groupGamesPerMatch}
                      pointsPerGame={ev.groupPointsPerGame}
                      maxCapPoints={ev.groupMaxCapPoints}
                      isSuddenDeath={ev.groupIsSuddenDeath}
                      en={en}
                      labels={labels}
                      onChange={(patch) => {
                        const mapped: Partial<EventFormState> = {};
                        if (patch.gamesPerMatch !== undefined)
                          mapped.groupGamesPerMatch = patch.gamesPerMatch;
                        if (patch.pointsPerGame !== undefined)
                          mapped.groupPointsPerGame = patch.pointsPerGame;
                        if (patch.maxCapPoints !== undefined)
                          mapped.groupMaxCapPoints = patch.maxCapPoints;
                        if (patch.isSuddenDeath !== undefined)
                          mapped.groupIsSuddenDeath = patch.isSuddenDeath;
                        updateEvent(ev.id, mapped);
                      }}
                    />
                  )}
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
                      <option value="sudden_death_21">{cT.presetSuddenDeath21}</option>
                      <option value="custom">{cT.presetCustom}</option>
                    </select>
                  </div>

                  {ev.scoringPreset === 'custom' && (
                    <CustomScoringFields
                      idPrefix={`ko-${ev.id}`}
                      compact
                      gamesPerMatch={ev.gamesPerMatch}
                      pointsPerGame={ev.pointsPerGame}
                      maxCapPoints={ev.maxCapPoints}
                      isSuddenDeath={ev.isSuddenDeath}
                      en={en}
                      labels={labels}
                      onChange={(patch) => updateEvent(ev.id, patch)}
                    />
                  )}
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
                  <CustomScoringFields
                    idPrefix={`single-${ev.id}`}
                    gamesPerMatch={ev.gamesPerMatch}
                    pointsPerGame={ev.pointsPerGame}
                    maxCapPoints={ev.maxCapPoints}
                    isSuddenDeath={ev.isSuddenDeath}
                    en={en}
                    labels={labels}
                    onChange={(patch) => updateEvent(ev.id, patch)}
                  />
                )}
              </div>
            )}
          </div>
        ))}
      </div>
    </section>
  );
}
