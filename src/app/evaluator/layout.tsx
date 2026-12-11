import { AuthSessionGuard } from "@/components/auth/AuthSessionGuard";

export default function EvaluatorLayout({ children }: { children: React.ReactNode }) {
  return (
    <>
      <AuthSessionGuard role="evaluator" />
      {children}
    </>
  );
}
