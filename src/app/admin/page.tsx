import { requireAdmin } from "@/lib/auth/session";
import { EventManager } from "@/components/admin/EventManager";

export default async function AdminHomePage() {
  const session = await requireAdmin();

  return (
    <div className="mx-auto max-w-6xl px-4 py-8 sm:px-6">
      <EventManager adminUserId={session.userId} />
    </div>
  );
}
