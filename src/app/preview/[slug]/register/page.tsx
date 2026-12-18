import { notFound } from 'next/navigation';
import Registration from '@/components/registration/Registration';
export default function PreviewRegistration() {
  if (process.env.NODE_ENV !== 'development') notFound();
  return <Registration preview />;
}
