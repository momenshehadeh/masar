import { RepShell } from '@/components/rep-shell';

export default function RepLayout({ children }: { children: React.ReactNode }) {
  return <RepShell>{children}</RepShell>;
}
