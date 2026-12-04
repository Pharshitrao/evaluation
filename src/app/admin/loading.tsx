import { LoadingSpinner } from "@/components/ui/StatusBanner";

export default function AdminLoading() {
  return (
    <div className="mx-auto max-w-6xl px-4 py-12 sm:px-6">
      <LoadingSpinner label="Loading workspace..." />
    </div>
  );
}
