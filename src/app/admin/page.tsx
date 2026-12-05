import type { Metadata } from 'next';
import { PlatformAdminDashboard } from '@/components/admin/PlatformAdminDashboard';

export const metadata: Metadata = {
  title: 'Platform admin | SoroCart',
  robots: { index: false, follow: false },
};

export default function PlatformAdminPage() {
  return <PlatformAdminDashboard />;
}
