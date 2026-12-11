"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import {
  ArrowLeft,
  CalendarClock,
  LayoutDashboard,
  ListChecks,
  Trophy,
  UserCheck,
  Users,
} from "lucide-react";

interface EventSubNavProps {
  eventId: string;
  eventName: string;
}

/**
 * Navigation tabs for switching between tasks inside a single hackathon event.
 */
export function EventSubNav({ eventId, eventName }: EventSubNavProps) {
  const pathname = usePathname();
  const base = `/admin/events/${eventId}`;

  const tabs = [
    { href: base, label: "Overview", icon: LayoutDashboard, exact: true },
    { href: `${base}/criteria`, label: "Criteria", icon: ListChecks, exact: false },
    { href: `${base}/participants`, label: "Participants", icon: Users, exact: false },
    { href: `${base}/evaluators`, label: "Evaluators", icon: UserCheck, exact: false },
    { href: `${base}/schedule`, label: "Schedule", icon: CalendarClock, exact: false },
    { href: `${base}/results`, label: "Results", icon: Trophy, exact: false },
  ];

  return (
    <div className="mb-6 border-b border-slate-200 pb-4 dark:border-slate-800">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <Link
            href="/admin"
            className="inline-flex items-center gap-1.5 text-xs font-medium text-indigo-600 hover:underline dark:text-indigo-400"
          >
            <ArrowLeft className="h-3.5 w-3.5" />
            All Events
          </Link>
          <h1 className="mt-1 text-2xl font-bold text-slate-900 dark:text-white">
            {eventName}
          </h1>
        </div>
      </div>

      <div className="mt-4 flex gap-2 overflow-x-auto pb-1">
        {tabs.map((tab) => {
          const Icon = tab.icon;
          const active = tab.exact
            ? pathname === tab.href
            : pathname.startsWith(tab.href);

          return (
            <Link
              key={tab.href}
              href={tab.href}
              prefetch={false}
              className={`inline-flex shrink-0 items-center gap-1.5 rounded-xl px-3.5 py-2 text-xs font-semibold transition sm:text-sm ${
                active
                  ? "bg-indigo-600 text-white shadow-sm"
                  : "border border-slate-200 bg-white text-slate-700 hover:bg-slate-100 dark:border-slate-800 dark:bg-slate-900 dark:text-slate-300 dark:hover:bg-slate-800"
              }`}
            >
              <Icon className="h-4 w-4" />
              {tab.label}
            </Link>
          );
        })}
      </div>
    </div>
  );
}
