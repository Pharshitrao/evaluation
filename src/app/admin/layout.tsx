import { AuthSessionGuard } from "@/components/auth/AuthSessionGuard";

export default function AdminLayout({ children }: { children: React.ReactNode }) {
  return (
    <>
      <AuthSessionGuard role="admin" />
      {children}
    </>
  );
}
