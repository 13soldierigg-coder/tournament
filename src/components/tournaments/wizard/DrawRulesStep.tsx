'use client';

import React from 'react';
import { Shield } from 'lucide-react';
import { useLanguage } from '@/i18n';
import { EventFormState } from './types';
import s from './wizard.module.css';

interface DrawRulesStepProps {
  events: EventFormState[];
  updateEvent: (id: string, updates: Partial<EventFormState>) => void;
}

export function DrawRulesStep({ events, updateEvent }: DrawRulesStepProps) {
  const { t } = useLanguage();
  const cT = t.adminCreator;

  return (
    <section className={s.sheet}>
      <div className={s.sheetHead}>
        <h2>
          <Shield />
          <span>
            {cT.step4Title}: {cT.step4Desc}
          </span>
        </h2>
      </div>

      <div className={s.eventList}>
        {events.map((ev, index) => (
          <div key={ev.id} className={s.eventCard}>
            <div className={s.eventHead}>
              <h3>
                <span>
                  #{index + 1}: {ev.name}
                </span>
              </h3>
              <span className={s.eventMetaPill}>{ev.eventType}</span>
            </div>

            {ev.format === 'group_knockout' && (
              <div className={s.subPanel}>
                <div className={s.field}>
                  <label htmlFor={`ko-map-${ev.id}`} className={s.label}>
                    {t.draw.knockoutMappingLabel}
                  </label>
                  <select
                    id={`ko-map-${ev.id}`}
                    value={ev.knockoutMapping}
                    onChange={(e) =>
                      updateEvent(ev.id, {
                        knockoutMapping: e.target.value as EventFormState['knockoutMapping'],
                      })
                    }
                    className={s.select}
                  >
                    <option value="cross_p1">{t.draw.mappingPattern1}</option>
                    <option value="cross_p2">{t.draw.mappingPattern2}</option>
                    <option value="cross_p3">{t.draw.mappingPattern3}</option>
                    <option value="random">{t.draw.mappingRandom}</option>
                  </select>
                  <span className={s.hint}>{t.draw.mappingNotice}</span>
                </div>
              </div>
            )}

            <div>
              <label className={s.checkRow}>
                <input
                  type="checkbox"
                  checked={ev.separateClubsR1}
                  onChange={(e) => updateEvent(ev.id, { separateClubsR1: e.target.checked })}
                  className={s.checkbox}
                />
                <span>{cT.separateClubsR1Label}</span>
              </label>

              {ev.format === 'group_knockout' && (
                <label className={s.checkRow}>
                  <input
                    type="checkbox"
                    checked={ev.separateClubsGroups}
                    onChange={(e) => updateEvent(ev.id, { separateClubsGroups: e.target.checked })}
                    className={s.checkbox}
                  />
                  <span>{cT.separateClubsGroupsLabel}</span>
                </label>
              )}

              <label className={s.checkRow}>
                <input
                  type="checkbox"
                  checked={ev.bwfSeeding}
                  onChange={(e) => updateEvent(ev.id, { bwfSeeding: e.target.checked })}
                  className={s.checkbox}
                />
                <span>{cT.bwfSeedingLabel}</span>
              </label>
            </div>
          </div>
        ))}
      </div>
    </section>
  );
}
