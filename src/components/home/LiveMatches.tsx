import Link from 'next/link';
import { ArrowRight, X } from 'lucide-react';
import { useRef, useState } from 'react';
import { useLanguage } from '@/i18n';
import { detailUrl, type Court, type Tournament } from './tournaments';
import s from './home.module.css';

function Score({ match, tour }: { match: Court; tour: Tournament }) {
  const en = useLanguage().locale === 'en';
  const detail =
    tour.sample && en
      ? 'Semi-final · Men’s doubles'
      : [match.round, match.event].filter(Boolean).join(' · ');
  return (
    <div className={s.score}>
      <div className={s.liveLabel}>
        <strong>{en ? 'Live' : 'Trực tiếp'}</strong>
        {match.court && (
          <span>
            {en ? 'Court' : 'Sân'} {match.court}
          </span>
        )}
        {tour.sample && <small>{en ? 'Demo' : 'Minh họa'}</small>}
      </div>
      <h2>{en ? tour.nameEn : tour.nameVi}</h2>
      <p>{detail}</p>
      <table aria-label={en ? 'Scores by game' : 'Tỷ số từng ván'}>
        <tbody>
          {match.teams.map((team, index) => (
            <tr key={index}>
              <th scope="row">{team}</th>
              {match.games.map((game, i) => (
                <td key={i}>{index === 0 ? game.scoreA : game.scoreB}</td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

type Props = { tournaments: Tournament[]; courts: Court[]; scoreError: boolean };

export function useCourtPanel() {
  const ref = useRef<HTMLDialogElement>(null);
  const [selected, setSelected] = useState<string>();
  function open(id?: string) {
    setSelected(id);
    ref.current?.showModal();
  }
  return { ref, selected, open };
}

export function LiveMatches({
  tournaments,
  courts,
  scoreError,
  panel,
}: Props & { panel: ReturnType<typeof useCourtPanel> }) {
  const en = useLanguage().locale === 'en';
  const playing = tournaments.filter((t) => t.status === 'in_progress');
  const featured = courts[0];
  const tournament = playing.find((t) => t.id === featured?.tournamentId);
  const selected = playing.find((t) => t.id === panel.selected);
  const visible = selected ? [selected] : playing;
  const all = en ? 'All courts' : 'Xem tất cả các sân';
  const waiting = scoreError
    ? en
      ? 'Could not load scores.'
      : 'Chưa tải được tỷ số.'
    : en
      ? 'No matches on court yet.'
      : 'Chưa có trận đang đấu trên sân.';
  return (
    <>
      {featured && tournament && (
        <section className={s.live} id="live">
          <Score match={featured} tour={tournament} />
          <button className={s.lime} onClick={() => panel.open()}>
            {all}
            <ArrowRight />
          </button>
        </section>
      )}
      <dialog
        ref={panel.ref}
        className={s.dialog}
        aria-labelledby="court-title"
        onClick={(e) => {
          if (e.target === e.currentTarget) panel.ref.current?.close();
        }}
      >
        <div>
          <div className={s.dialogHead}>
            <h2 id="court-title">{en ? 'Live courts' : 'Tỷ số trực tiếp'}</h2>
            <button aria-label={en ? 'Close' : 'Đóng'} onClick={() => panel.ref.current?.close()}>
              <X />
            </button>
          </div>
          {!visible.length && <p>{waiting}</p>}
          {visible.map((t) => {
            const matches = courts.filter((m) => m.tournamentId === t.id);
            return (
              <section key={t.id}>
                {matches.map((match) => (
                  <Score key={match.id} match={match} tour={t} />
                ))}
                {!matches.length && (
                  <p>
                    <b>{en ? t.nameEn : t.nameVi}</b>
                    <br />
                    {waiting}
                  </p>
                )}
                <Link href={detailUrl(t)}>
                  {en ? 'Tournament details' : 'Chi tiết giải'} <ArrowRight />
                </Link>
              </section>
            );
          })}
          {selected && playing.length > 1 && (
            <button className={s.primary} onClick={() => panel.open()}>
              {all}
            </button>
          )}
          <Link href="/scoreboard">
            {en ? 'TV scoreboard' : 'Mở bảng điểm TV'} <ArrowRight />
          </Link>
        </div>
      </dialog>
    </>
  );
}
