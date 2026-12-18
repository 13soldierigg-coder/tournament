import { useEffect, useState } from 'react';
import { registrationOpen } from '@/lib/registrationWindow';
import { getTournaments } from '@/lib/services/tournamentService';
import { getClubRankings } from '@/lib/services/rankingService';
import { subscribeToTournamentMatches } from '@/lib/services/scoringService';
import type { MockClubRanking } from '@/data/mockTournaments';
import { Court, Tournament, loadCourts, samples, sampleCourt } from './tournaments';

export function useHomeFeed() {
  const [tournaments, setTournaments] = useState<Tournament[]>([]);
  const [clubs, setClubs] = useState<MockClubRanking[]>([]);
  const [courts, setCourts] = useState<Court[]>([]);
  const [state, setState] = useState<'loading' | 'ready' | 'error'>('loading');
  const [retry, setRetry] = useState(0);
  const [scoreError, setScoreError] = useState(false);

  useEffect(() => {
    let current = true;
    let request = 0;
    const refresh = async () => {
      const id = ++request;
      try {
        const list = await getTournaments({ publicOnly: true });
        if (!current || id !== request) return;
        setTournaments(
          list
            .filter((t) => t.slug && t.nameVi)
            .map((t) =>
              t.status === 'registration_open' && !registrationOpen(t)
                ? { ...t, status: 'registration_closed' as const }
                : t
            )
        );
        setState('ready');
      } catch {
        if (current && id === request) setState('error');
      }
    };
    setState('loading');
    refresh();
    getClubRankings().then((data) => {
      if (current) setClubs(data.slice(0, 3));
    });
    const timer = setInterval(refresh, 60000);
    window.addEventListener('focus', refresh);
    window.addEventListener('storage', refresh);
    return () => {
      current = false;
      clearInterval(timer);
      window.removeEventListener('focus', refresh);
      window.removeEventListener('storage', refresh);
    };
  }, [retry]);

  const active = tournaments.filter((t) => t.status === 'in_progress');
  const activeIds = active
    .map((t) => t.id)
    .filter((id) => !id.startsWith('tour-'))
    .sort()
    .join(',');
  useEffect(() => {
    const ids = activeIds ? activeIds.split(',') : [];
    let request = 0;
    const refresh = async () => {
      const id = ++request;
      try {
        const data = await loadCourts(ids);
        if (request !== id) return;
        setCourts(data);
        setScoreError(false);
      } catch {
        if (request !== id) return;
        setCourts([]);
        setScoreError(true);
      }
    };
    const unsubscribe = ids.map((id) => subscribeToTournamentMatches(id, refresh));
    refresh();
    const timer = ids.length ? setInterval(refresh, 30000) : undefined;
    return () => {
      request++;
      clearInterval(timer);
      unsubscribe.forEach((stop) => stop());
    };
  }, [activeIds, retry]);

  const preview =
    process.env.NODE_ENV === 'development' && state === 'ready' && !tournaments.length;
  return {
    tournaments: preview ? samples : tournaments,
    courts: preview
      ? [sampleCourt]
      : courts.filter((c) => active.some((t) => t.id === c.tournamentId)),
    state,
    clubs,
    preview,
    scoreError,
    reload: () => setRetry((prev) => prev + 1),
  };
}
