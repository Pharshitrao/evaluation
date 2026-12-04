import { LoadingSpinner } from "@/components/ui/StatusBanner";

export default function EventWorkspaceLoading() {
  return (
    <div className="mx-auto max-w-6xl space-y-6 px-4 py-8 sm:px-6">
      <div className="h-16 animate-pulse rounded-2xl bg-slate-200/70 dark:bg-slate-800/70" />
      <LoadingSpinner label="Opening section..." />
    </div>
  );
}
