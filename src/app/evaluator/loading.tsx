import { LoadingSpinner } from "@/components/ui/StatusBanner";

export default function EvaluatorLoading() {
  return (
    <div className="mx-auto max-w-5xl px-4 py-12 sm:px-6">
      <LoadingSpinner label="Loading judging slots..." />
    </div>
  );
}
