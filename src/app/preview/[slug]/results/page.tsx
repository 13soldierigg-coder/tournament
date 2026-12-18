import Competition from '@/components/competition/Competition';
import { notFound } from 'next/navigation';
export default function Page() {
  if (process.env.NODE_ENV !== 'development') notFound();
  return <Competition preview viewer />;
}
