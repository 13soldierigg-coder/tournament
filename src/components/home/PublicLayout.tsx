'use client';

import { useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import { Globe, Menu, Plus, X } from 'lucide-react';
import '@fontsource/be-vietnam-pro/400.css';
import '@fontsource/be-vietnam-pro/600.css';
import '@fontsource/be-vietnam-pro/700.css';
import '@fontsource/be-vietnam-pro/800.css';
import { useLanguage } from '@/i18n';
import { useAuth } from '@/lib/context/AuthContext';
import s from '@/components/home/home.module.css';

const createUrl = '/admin/tournaments/create';
export function PublicLayout({
  children,
  home = false,
  activeNav,
  onLanguageChange,
  onLive,
  hasLive = false,
}: {
  children: React.ReactNode;
  home?: boolean;
  activeNav?: 'home' | 'tournaments' | 'rankings' | 'none';
  onLanguageChange?: () => void;
  onLive: () => void;
  hasLive?: boolean;
}) {
  const currentNav = activeNav ?? (home ? 'home' : 'tournaments');
  const { locale, setLocale } = useLanguage();
  const { user, logout, isOrganizer, isAdmin, isReferee, isLoading } = useAuth();
  const showOrganizerActions = isOrganizer || isAdmin || (!isLoading && !user);
  const en = locale === 'en';
  const [menu, setMenu] = useState(false);
  const header = useRef<HTMLElement>(null);
  const ranking = en ? 'Rankings' : 'Bảng xếp hạng';
  const login = en ? 'Sign in' : 'Đăng nhập';
  const manage = en ? 'Manage tournaments' : 'Quản lý giải';
  const language = (
    <button
      className={s.language}
      onClick={() => {
        setLocale(en ? 'vi' : 'en');
        onLanguageChange?.();
        setMenu(false);
      }}
    >
      <Globe />
      {en ? 'Tiếng Việt' : 'English'}
    </button>
  );

  useEffect(() => {
    if (!menu) return;
    function outside(e: PointerEvent) {
      if (!header.current?.contains(e.target as Node)) setMenu(false);
    }
    function escape(e: KeyboardEvent) {
      if (e.key === 'Escape') setMenu(false);
    }
    document.addEventListener('pointerdown', outside);
    document.addEventListener('keydown', escape);
    return () => {
      document.removeEventListener('pointerdown', outside);
      document.removeEventListener('keydown', escape);
    };
  }, [menu]);

  return (
    <div className={s.home} lang={locale} id="top">
      <header ref={header} className={s.header}>
        <div className={s.wrap}>
          <Link href={home ? '#top' : '/'} className={s.logo} onClick={() => setMenu(false)}>
            <img src="/logo.png" alt="" />
            VT Badminton
          </Link>
          <nav
            id="homepage-menu"
            className={s.nav}
            data-open={menu}
            aria-label={en ? 'Main' : 'Điều hướng chính'}
            onClick={() => setMenu(false)}
          >
            <Link
              href={home ? '#top' : '/'}
              aria-current={currentNav === 'home' ? 'page' : undefined}
            >
              {en ? 'Home' : 'Trang chủ'}
            </Link>
            <Link
              href="/#tournament-hub"
              aria-current={currentNav === 'tournaments' ? 'page' : undefined}
            >
              {en ? 'Tournaments' : 'Giải đấu'}
            </Link>
            <button onClick={onLive}>
              {en ? 'Live' : 'Trực tiếp'}
              {hasLive && <i />}
            </button>
            <Link href="/rankings" aria-current={currentNav === 'rankings' ? 'page' : undefined}>
              {ranking}
            </Link>
            <div className={s.mobileMenu}>
              {user ? (
                <>
                  <Link href="/account">{en ? 'My account' : 'Tài khoản của tôi'}</Link>
                  {(isOrganizer || isAdmin) && <Link href="/admin/tournaments">{manage}</Link>}
                  {(isReferee || isAdmin || isOrganizer) && (
                    <Link href="/prototypes/umpire-scoring">
                      {en ? 'Score a match' : 'Chấm điểm'}
                    </Link>
                  )}
                  <button onClick={logout}>{en ? 'Sign out' : 'Đăng xuất'}</button>
                </>
              ) : (
                <Link href="/login">{login}</Link>
              )}
              {language}
            </div>
          </nav>
          <div className={s.actions}>
            {user ? (
              <button className={s.account} aria-expanded={menu} onClick={() => setMenu(!menu)}>
                {user.fullName || user.email}
              </button>
            ) : (
              <Link href="/login" className={s.outline}>
                {login}
              </Link>
            )}
            {showOrganizerActions && !isAdmin && (
              <Link href={createUrl} className={s.primary}>
                <Plus />
                {en ? 'Create' : 'Tạo giải'}
              </Link>
            )}
            <button
              className={s.menuButton}
              aria-controls="homepage-menu"
              aria-expanded={menu}
              aria-label={en ? 'Menu' : 'Danh mục'}
              onClick={() => setMenu(!menu)}
            >
              {menu ? <X /> : <Menu />}
            </button>
          </div>
        </div>
      </header>
      {children}
      <footer className={s.footer}>
        <div className={s.wrap}>
          <a className={s.logo} href={home ? '#top' : '/'}>
            <img src="/logo.png" alt="" />
            VT Badminton
          </a>
          {showOrganizerActions && <Link href="/admin/tournaments">{manage}</Link>}
          <Link href="/scoreboard">{en ? 'TV scoreboard' : 'Bảng điểm TV'}</Link>
          <Link href="/rankings">{ranking}</Link>
          {language}
        </div>
      </footer>
    </div>
  );
}
