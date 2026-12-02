import Link from "next/link";
import { CalendarClock, ClipboardCheck, Mic, ShieldCheck, Trophy, Users } from "lucide-react";

const highlights = [
  {
    icon: CalendarClock,
    title: "Multi-Event Scheduling",
    description: "Run up to 3 events at once with automatic back-to-back evaluator time slots.",
  },
  {
    icon: ClipboardCheck,
    title: "Custom Criteria & Autosave",
    description: "Score teams on custom 0–10 decimal criteria with instant automatic totals.",
  },
  {
    icon: Mic,
    title: "Voice-to-Text Feedback",
    description: "Dictate feedback in English hands-free or type directly on mobile and desktop.",
  },
  {
    icon: Trophy,
    title: "Live Leaderboard & CSV",
    description: "Track rankings in real time and export complete scores and feedback to CSV.",
  },
];

export default function HomePage() {
  return (
    <div className="mx-auto max-w-6xl px-4 py-10 sm:px-6 sm:py-16">
      <section className="mx-auto max-w-3xl text-center">
        <span className="inline-flex items-center gap-2 rounded-full border border-indigo-200 bg-indigo-50 px-3.5 py-1 text-xs font-semibold text-indigo-700 dark:border-indigo-900 dark:bg-indigo-950/60 dark:text-indigo-300">
          Hackathon Judging Made Simple
        </span>
        <h1 className="mt-4 text-3xl font-extrabold tracking-tight text-slate-900 sm:text-5xl dark:text-white">
          Welcome to <span className="text-indigo-600 dark:text-indigo-400">HackEval</span>
        </h1>
        <p className="mt-4 text-base text-slate-600 sm:text-lg dark:text-slate-300">
          Organize hackathon events, assign participant teams to evaluators in scheduled time
          slots, and collect structured scores and voice feedback effortlessly.
        </p>
      </section>

      <section className="mx-auto mt-10 grid max-w-3xl gap-5 sm:grid-cols-2">
        <Link
          href="/login/admin"
          className="group flex flex-col justify-between rounded-2xl border border-slate-200 bg-white p-6 shadow-sm transition hover:border-indigo-400 hover:shadow-md dark:border-slate-800 dark:bg-slate-900 dark:hover:border-indigo-500"
        >
          <div>
            <div className="flex h-12 w-12 items-center justify-center rounded-xl bg-indigo-600 text-white">
              <ShieldCheck className="h-6 w-6" />
            </div>
            <h2 className="mt-4 text-xl font-bold text-slate-900 dark:text-white">
              Admin Portal
            </h2>
            <p className="mt-2 text-sm text-slate-600 dark:text-slate-300">
              Create up to 3 events, upload participant lists, manage evaluators, auto-generate
              slots, and view results.
            </p>
          </div>
          <span className="mt-6 inline-flex items-center text-sm font-semibold text-indigo-600 group-hover:underline dark:text-indigo-400">
            Sign in as Admin →
          </span>
        </Link>

        <Link
          href="/login/evaluator"
          className="group flex flex-col justify-between rounded-2xl border border-slate-200 bg-white p-6 shadow-sm transition hover:border-emerald-400 hover:shadow-md dark:border-slate-800 dark:bg-slate-900 dark:hover:border-emerald-500"
        >
          <div>
            <div className="flex h-12 w-12 items-center justify-center rounded-xl bg-emerald-600 text-white">
              <Users className="h-6 w-6" />
            </div>
            <h2 className="mt-4 text-xl font-bold text-slate-900 dark:text-white">
              Evaluator Portal
            </h2>
            <p className="mt-2 text-sm text-slate-600 dark:text-slate-300">
              View your assigned judging slots, join the online meeting, score teams, and dictate
              feedback.
            </p>
          </div>
          <span className="mt-6 inline-flex items-center text-sm font-semibold text-emerald-600 group-hover:underline dark:text-emerald-400">
            Sign in as Evaluator →
          </span>
        </Link>
      </section>

      <section className="mt-14 grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        {highlights.map((item) => {
          const Icon = item.icon;
          return (
            <div
              key={item.title}
              className="rounded-2xl border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-slate-900"
            >
              <Icon className="h-5 w-5 text-indigo-600 dark:text-indigo-400" />
              <h3 className="mt-3 text-sm font-semibold text-slate-900 dark:text-white">
                {item.title}
              </h3>
              <p className="mt-1.5 text-xs leading-relaxed text-slate-600 dark:text-slate-400">
                {item.description}
              </p>
            </div>
          );
        })}
      </section>
    </div>
  );
}
