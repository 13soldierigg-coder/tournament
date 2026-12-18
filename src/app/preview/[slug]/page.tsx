import { notFound } from 'next/navigation';
import TournamentView from '@/components/tournaments/public/TournamentView';
export default function Preview() {
  if (process.env.NODE_ENV !== 'development') notFound();
  return <TournamentView preview />;
}
