import { notFound } from 'next/navigation';
import RegistrationsPage from '@/components/organizer/RegistrationsPage';

export default function PreviewRegistrationsPage() {
  if (process.env.NODE_ENV !== 'development') notFound();
  return <RegistrationsPage preview />;
}
