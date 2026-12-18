'use client';

import { useState } from 'react';
import Link from 'next/link';
import { ArrowDown, ArrowRight } from 'lucide-react';
import { useLanguage } from '@/i18n';
import { useAuth } from '@/lib/context/AuthContext';
import { PublicLayout } from '@/components/home/PublicLayout';
import { useHomeFeed } from '@/components/home/useHomeFeed';
import { blank, Discovery, SearchBar } from '@/components/home/Discovery';
import { LiveMatches, useCourtPanel } from '@/components/home/LiveMatches';
import s from '@/components/home/home.module.css';

const createUrl = '/admin/tournaments/create';

export default function HomePage() {
  const { locale } = useLanguage();
  const { user, isOrganizer, isAdmin, isLoading } = useAuth();
  const showCreate = isOrganizer || isAdmin || (!isLoading && !user);
  const en = locale === 'en';
  const feed = useHomeFeed();
  const panel = useCourtPanel();
  const [values, setValues] = useState(blank);
  const [applied, setApplied] = useState(blank);
  const [searchId, setSearchId] = useState(0);
  const ranking = en ? 'Rankings' : 'Bảng xếp hạng';
  const explore = en ? 'Explore tournaments' : 'Khám phá giải đấu';
  function search() {
    setApplied(values);
    setSearchId((id) => id + 1);
    document.getElementById('tournament-hub')?.scrollIntoView({ block: 'start' });
  }

  return (
    <PublicLayout
      home
      onLive={() => panel.open()}
      hasLive={feed.courts.length > 0}
      onLanguageChange={() => {
        setValues({ ...values, area: '' });
        setApplied({ ...applied, area: '' });
      }}
    >
      <main>
        <section className={s.hero}>
          <div className={s.wrap}>
            <h1>
              {en ? 'Run badminton tournaments' : 'Tổ chức giải cầu\u00a0lông'}{' '}
              <span>{en ? 'with ease.' : 'dễ dàng hơn.'}</span>
            </h1>
            <p>
              {en
                ? 'From registration and draws to live scoring.'
                : 'Từ đăng ký, bốc thăm đến chấm điểm trực tiếp.'}
            </p>
            <div>
              {showCreate && (
                <Link className={s.primary} href={createUrl}>
                  {en ? 'Create tournament' : 'Tạo giải đấu'} <ArrowRight />
                </Link>
              )}
              <a className={s.outline} href="#tournament-hub">
                {explore}
                <ArrowDown />
              </a>
            </div>
          </div>
        </section>
        <div className={s.wrap}>
          <SearchBar
            tournaments={feed.tournaments}
            values={values}
            change={setValues}
            submit={search}
          />
          <LiveMatches {...feed} panel={panel} />
          <Discovery
            key={searchId}
            {...feed}
            applied={applied}
            showScores={panel.open}
            clear={() => {
              setApplied(blank);
              setValues(blank);
            }}
          />
          {feed.clubs.length > 0 && (
            <section className={s.clubs}>
              <h2>{en ? 'Top clubs' : 'Bảng xếp hạng CLB'}</h2>
              {feed.clubs.map((club) => (
                <div key={club.rank}>
                  <b>{club.rank}</b>
                  <strong>{en ? club.nameEn : club.nameVi}</strong>
                  <span>
                    {club.totalPoints} {en ? 'pts' : 'điểm'}
                  </span>
                </div>
              ))}
              <Link className={s.action} href="/rankings">
                {en ? 'Full rankings' : 'Xem bảng xếp hạng'} <ArrowRight />
              </Link>
            </section>
          )}
        </div>
      </main>
    </PublicLayout>
  );
}
