'use client';

import { FormEvent, ReactNode, useEffect, useState } from 'react';
import { Check, Trash2 } from 'lucide-react';
import type { GameScore, StageConfig } from '@/engine';
import type { Match } from './engine';
import {
  buildInitialDraftGames,
  formatRuleHint,
  parseAndValidateDirectScore,
  type DraftGameInput,
} from './directScore';
import ds from './directScore.module.css';

interface DirectScoreEditorProps {
  match: Pick<Match, 'id' | 'version' | 'games' | 'pa' | 'pb' | 'status' | 'winner'>;
  teamAName: string;
  teamBName: string;
  config: StageConfig;
  busy: boolean;
  en: boolean;
  dark?: boolean;
  allowClear?: boolean;
  onCancel?: () => void;
  onSave: (games: GameScore[]) => Promise<void> | void;
  extraActions?: ReactNode;
}

export default function DirectScoreEditor({
  match,
  teamAName,
  teamBName,
  config,
  busy,
  en,
  dark = false,
  allowClear = false,
  onCancel,
  onSave,
  extraActions,
}: DirectScoreEditorProps) {
  const tr = (vi: string, eng: string) => (en ? eng : vi);
  const gamesCount = Math.max(1, config.gamesPerMatch || 1);

  const [drafts, setDrafts] = useState<DraftGameInput[]>(() =>
    buildInitialDraftGames(match, gamesCount)
  );
  const [validationErr, setValidationErr] = useState('');
  const [confirmClear, setConfirmClear] = useState(false);

  useEffect(() => {
    setDrafts(buildInitialDraftGames(match, gamesCount));
    setValidationErr('');
    setConfirmClear(false);
    // Intentionally sync drafts only when match identity, server version, or game count changes
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [match.id, match.version, gamesCount]);

  function updateCell(idx: number, side: 'a' | 'b', raw: string) {
    const clean = raw.replace(/\D+/g, '').slice(0, 2);
    setDrafts((prev) =>
      prev.map((row, rowIdx) => (rowIdx === idx ? { ...row, [side]: clean } : row))
    );
    if (validationErr) setValidationErr('');
    if (confirmClear) setConfirmClear(false);
  }

  async function handleSubmit(ev: FormEvent) {
    ev.preventDefault();
    if (busy) return;
    const parsed = parseAndValidateDirectScore(drafts, config, en);
    if (!parsed.ok) {
      setValidationErr(parsed.error);
      return;
    }
    setValidationErr('');
    await onSave(parsed.games);
  }

  async function handleClear() {
    if (busy) return;
    setValidationErr('');
    setConfirmClear(false);
    await onSave([]);
  }

  return (
    <form className={ds.editor} data-dark={dark ? 'true' : undefined} onSubmit={handleSubmit}>
      {gamesCount > 1 && (
        <div className={ds.colHeadRow} aria-hidden="true">
          <span className={ds.colSpacer} />
          <div className={ds.inputsCluster}>
            {Array.from({ length: gamesCount }, (_, idx) => (
              <span key={idx} className={ds.colTag}>
                V{idx + 1}
              </span>
            ))}
          </div>
        </div>
      )}

      {[
        {
          side: 'a' as const,
          name: teamAName,
          win:
            Boolean(match.winner) &&
            match.status === 'completed' &&
            match.games.filter((g) => g.scoreA > g.scoreB).length >
              match.games.filter((g) => g.scoreB > g.scoreA).length,
        },
        {
          side: 'b' as const,
          name: teamBName,
          win:
            Boolean(match.winner) &&
            match.status === 'completed' &&
            match.games.filter((g) => g.scoreB > g.scoreA).length >
              match.games.filter((g) => g.scoreA > g.scoreB).length,
        },
      ].map((row) => (
        <div key={row.side} className={ds.teamRow} data-win={row.win ? 'true' : undefined}>
          <span className={ds.teamName}>{row.name}</span>
          <div className={ds.inputsCluster}>
            {Array.from({ length: gamesCount }, (_, idx) => (
              <input
                key={idx}
                type="text"
                inputMode="numeric"
                pattern="[0-9]*"
                maxLength={2}
                value={drafts[idx]?.[row.side] ?? ''}
                placeholder="0"
                disabled={busy}
                aria-label={
                  gamesCount > 1
                    ? tr(`Điểm ${row.name} Ván ${idx + 1}`, `${row.name} Game ${idx + 1} score`)
                    : tr(`Điểm ${row.name}`, `${row.name} score`)
                }
                onChange={(e) => updateCell(idx, row.side, e.target.value)}
                className={ds.scoreInput}
              />
            ))}
          </div>
        </div>
      ))}

      {validationErr && (
        <p role="alert" className={ds.errorText}>
          {validationErr}
        </p>
      )}

      <div className={ds.footerBar}>
        <span className={ds.ruleHint}>{formatRuleHint(config, en)}</span>

        <div className={ds.actionGroup}>
          {extraActions}

          {allowClear && !confirmClear && (
            <button
              type="button"
              className={ds.clearBtn}
              disabled={busy}
              onClick={() => setConfirmClear(true)}
            >
              <Trash2 />
              {tr('Xóa tỷ số', 'Clear score')}
            </button>
          )}

          {allowClear && confirmClear && (
            <>
              <button
                type="button"
                className={ds.dangerConfirmBtn}
                disabled={busy}
                onClick={() => void handleClear()}
              >
                {tr('Xác nhận xóa', 'Confirm clear')}
              </button>
              <button
                type="button"
                className={ds.neutralBtn}
                disabled={busy}
                onClick={() => setConfirmClear(false)}
              >
                {tr('Hủy', 'Cancel')}
              </button>
            </>
          )}

          {onCancel && (
            <button type="button" className={ds.neutralBtn} disabled={busy} onClick={onCancel}>
              {tr('Đóng', 'Close')}
            </button>
          )}

          <button type="submit" className={ds.saveBtn} disabled={busy}>
            <Check />
            {tr('Lưu tỷ số', 'Save score')}
          </button>
        </div>
      </div>
    </form>
  );
}
