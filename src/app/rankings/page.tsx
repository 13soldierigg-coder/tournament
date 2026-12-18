'use client';

import React, { useState, useEffect } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { Trophy, Medal, ArrowLeft, Award, Users, Shield, CheckCircle2 } from 'lucide-react';
import { useLanguage } from '@/i18n';
import { PublicLayout } from '@/components/home/PublicLayout';
import base from '@/components/home/home.module.css';
import s from '@/components/rankings/rankings.module.css';
import {
  MOCK_CLUB_RANKINGS,
  MOCK_ATHLETE_RANKINGS,
  MockClubRanking,
  MockAthleteRanking,
} from '@/data/mockTournaments';
import { getClubRankings, getAthleteRankings } from '@/lib/services/rankingService';

export default function RankingsPage() {
  const router = useRouter();
  const { t, locale } = useLanguage();
  const rankT = t.rankings;
  const isEn = locale === 'en';

  const [activeTab, setActiveTab] = useState<'clubs' | 'athletes'>('clubs');
  const [clubRankings, setClubRankings] = useState<MockClubRanking[]>(MOCK_CLUB_RANKINGS);
  const [athleteRankings, setAthleteRankings] =
    useState<MockAthleteRanking[]>(MOCK_ATHLETE_RANKINGS);

  useEffect(() => {
    getClubRankings().then((data) => {
      if (data && data.length > 0) {
        setClubRankings(data);
      }
    });
    getAthleteRankings().then((data) => {
      if (data && data.length > 0) {
        setAthleteRankings(data);
      }
    });
  }, []);

  const topClub = clubRankings[0] || MOCK_CLUB_RANKINGS[0];
  const topAthlete = athleteRankings[0] || MOCK_ATHLETE_RANKINGS[0];

  const renderRankBadge = (rank: number) => {
    const tier = rank === 1 ? '1' : rank === 2 ? '2' : rank === 3 ? '3' : 'other';
    return (
      <span className={s.rankBadge} data-rank={tier}>
        {rank}
      </span>
    );
  };

  return (
    <PublicLayout activeNav="rankings" onLive={() => router.push('/scoreboard')}>
      <main className={s.page}>
        <div className={base.wrap}>
          <div className={s.backRow}>
            <Link href="/" className={s.backLink}>
              <ArrowLeft />
              {isEn ? 'Back to Home' : 'Quay lại Trang chủ'}
            </Link>
          </div>

          <section className={s.hero}>
            <div className={s.heroTop}>
              <div className={s.heroMain}>
                <h1>{rankT.title}</h1>
                <p>{rankT.desc}</p>
              </div>
              <div className={s.seasonPill}>
                <Trophy />
                <span>
                  {isEn ? 'Published tournament results' : 'Thành tích các giải đã công bố'}
                </span>
              </div>
            </div>

            <div className={s.spotlights}>
              {topClub && (
                <div className={s.spotlightCard}>
                  <div className={s.spotlightIcon}>
                    <Trophy />
                  </div>
                  <div className={s.spotlightBody}>
                    <div className={s.spotlightValue}>{isEn ? topClub.nameEn : topClub.nameVi}</div>
                    <div className={s.spotlightMeta}>
                      <span>{isEn ? 'Top Club' : 'CLB dẫn đầu'}</span>
                      <span className={s.spotlightMetric}>
                        {topClub.totalPoints} {isEn ? 'pts' : 'điểm'} · {topClub.goldMedals}{' '}
                        {rankT.gold}
                      </span>
                    </div>
                  </div>
                </div>
              )}

              {topAthlete && (
                <div className={s.spotlightCard}>
                  <div className={s.spotlightIcon}>
                    <Medal />
                  </div>
                  <div className={s.spotlightBody}>
                    <div className={s.spotlightValue}>{topAthlete.name}</div>
                    <div className={s.spotlightMeta}>
                      <span>{isEn ? 'Top Athlete' : 'VĐV nổi bật'}</span>
                      <span className={s.spotlightMetric}>
                        {topAthlete.winRate}% {isEn ? 'win rate' : 'tỷ lệ thắng'} ·{' '}
                        {topAthlete.goldMedals} {rankT.gold}
                      </span>
                    </div>
                  </div>
                </div>
              )}
            </div>

            <div className={s.formulaBar}>
              <span className={s.formulaTitle}>
                <Award />
                {isEn ? 'Scoring standard' : 'Quy chuẩn tính điểm toàn đoàn'}
              </span>
              <span className={s.formulaPoints}>
                {isEn
                  ? 'Gold 10 pts · Silver 6 pts · Bronze 3 pts'
                  : 'Huy chương Vàng 10đ · Bạc 6đ · Đồng 3đ'}
              </span>
            </div>
          </section>

          <div className={s.controls}>
            <div className={s.tabBar} role="tablist">
              <button
                type="button"
                role="tab"
                aria-selected={activeTab === 'clubs'}
                onClick={() => setActiveTab('clubs')}
                className={s.tabBtn}
              >
                <Shield />
                <span>{rankT.tabClubs}</span>
              </button>

              <button
                type="button"
                role="tab"
                aria-selected={activeTab === 'athletes'}
                onClick={() => setActiveTab('athletes')}
                className={s.tabBtn}
              >
                <Users />
                <span>{rankT.tabAthletes}</span>
              </button>
            </div>

            <div className={s.updateNote}>
              <CheckCircle2 />
              <span>{isEn ? 'Updated Season 2026' : 'Cập nhật mùa giải 2026'}</span>
            </div>
          </div>

          {activeTab === 'clubs' && (
            <section className={s.tableCard} aria-label={rankT.tabClubs}>
              <div className={s.tableHead}>
                <div>
                  <h2>
                    <Trophy />
                    {rankT.tabClubs}
                  </h2>
                  <p>
                    {isEn
                      ? 'Standings calculated across all official tournaments in current & past seasons.'
                      : 'Bảng tổng sắp xếp hạng theo điểm thành tích tích lũy của các CLB tham dự giải.'}
                  </p>
                </div>
                <span className={s.tableCount}>
                  {clubRankings.length} {isEn ? 'clubs' : 'CLB'}
                </span>
              </div>

              <div className={s.tableWrap}>
                <table className={s.table}>
                  <thead>
                    <tr>
                      <th className={s.colCenter}>#</th>
                      <th>{rankT.clubColumn}</th>
                      <th className={s.colCenter}>{rankT.tournamentsPlayed}</th>
                      <th className={s.colCenter}>{rankT.gold}</th>
                      <th className={s.colCenter}>{rankT.silver}</th>
                      <th className={s.colCenter}>{rankT.bronze}</th>
                      <th className={s.colRight}>{rankT.totalPoints}</th>
                    </tr>
                  </thead>
                  <tbody>
                    {clubRankings.map((club) => (
                      <tr key={club.rank} data-top={club.rank === 1 ? '1' : undefined}>
                        <td className={s.colCenter}>{renderRankBadge(club.rank)}</td>
                        <td>
                          <div className={s.nameCell}>
                            <span>{isEn ? club.nameEn : club.nameVi}</span>
                            {club.rank === 1 && (
                              <span className={s.champTag}>
                                {isEn ? 'Defending Champ' : 'Đương kim vô địch'}
                              </span>
                            )}
                          </div>
                        </td>
                        <td className={`${s.colCenter} ${s.mutedCell}`}>{club.tournamentsCount}</td>
                        <td className={`${s.colCenter} ${s.goldText}`}>{club.goldMedals}</td>
                        <td className={`${s.colCenter} ${s.silverText}`}>{club.silverMedals}</td>
                        <td className={`${s.colCenter} ${s.bronzeText}`}>{club.bronzeMedals}</td>
                        <td className={s.colRight}>
                          <span className={s.pointsCell}>{club.totalPoints}</span>
                          <span className={s.pointsUnit}>{isEn ? 'pts' : 'đ'}</span>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </section>
          )}

          {activeTab === 'athletes' && (
            <section className={s.tableCard} aria-label={rankT.tabAthletes}>
              <div className={s.tableHead}>
                <div>
                  <h2>
                    <Award />
                    {rankT.tabAthletes}
                  </h2>
                  <p>
                    {isEn
                      ? 'Individual player statistics, win percentages, and medal achievements.'
                      : 'Hồ sơ cá nhân VĐV, tỷ lệ thắng trận và tổng số huy chương đạt được qua các giải đấu.'}
                  </p>
                </div>
                <span className={s.tableCount}>
                  {athleteRankings.length} {isEn ? 'athletes' : 'VĐV'}
                </span>
              </div>

              <div className={s.tableWrap}>
                <table className={s.table}>
                  <thead>
                    <tr>
                      <th className={s.colCenter}>#</th>
                      <th>{rankT.athleteColumn}</th>
                      <th>{rankT.clubColumn}</th>
                      <th className={s.colCenter}>{rankT.tournamentsPlayed}</th>
                      <th className={s.colCenter}>{rankT.matchesRecord}</th>
                      <th className={s.colCenter}>{rankT.winRate}</th>
                      <th className={s.colRight}>{rankT.medalsColumn}</th>
                    </tr>
                  </thead>
                  <tbody>
                    {athleteRankings.map((ath) => (
                      <tr key={ath.rank} data-top={ath.rank === 1 ? '1' : undefined}>
                        <td className={s.colCenter}>{renderRankBadge(ath.rank)}</td>
                        <td>
                          <div className={s.nameCell}>
                            <span>{ath.name}</span>
                            {ath.rank === 1 && <span className={s.champTag}>MVP</span>}
                          </div>
                        </td>
                        <td className={s.mutedCell}>{isEn ? ath.clubEn : ath.clubVi}</td>
                        <td className={`${s.colCenter} ${s.mutedCell}`}>{ath.tournamentsCount}</td>
                        <td className={s.colCenter}>
                          <strong>{ath.matchesWon}</strong>{' '}
                          <span className={s.mutedCell}>/ {ath.matchesPlayed}</span>
                        </td>
                        <td className={s.colCenter}>
                          <div className={s.rateCell}>
                            <div className={s.rateTrack} aria-hidden="true">
                              <div
                                className={s.rateFill}
                                style={{ width: `${Math.min(100, Math.max(0, ath.winRate))}%` }}
                              />
                            </div>
                            <span className={s.rateValue}>{ath.winRate}%</span>
                          </div>
                        </td>
                        <td className={s.colRight}>
                          <div className={s.medalGroup}>
                            <span className={s.medalChip} data-medal="gold">
                              {ath.goldMedals} {isEn ? 'G' : 'V'}
                            </span>
                            <span className={s.medalChip} data-medal="silver">
                              {ath.silverMedals} {isEn ? 'S' : 'B'}
                            </span>
                            <span className={s.medalChip} data-medal="bronze">
                              {ath.bronzeMedals} {isEn ? 'B' : 'Đ'}
                            </span>
                          </div>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </section>
          )}
        </div>
      </main>
    </PublicLayout>
  );
}
