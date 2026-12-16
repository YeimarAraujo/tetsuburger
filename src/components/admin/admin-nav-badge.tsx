import { cn } from "@/lib/utils";

export function AdminNavBadge({
  count,
  active = false,
}: {
  count: number;
  active?: boolean;
}) {
  if (count <= 0) return null;

  return (
    <span
      className={cn(
        "ml-auto inline-flex h-5 min-w-5 shrink-0 items-center justify-center rounded-full px-1.5 text-xs font-bold tabular-nums",
        active
          ? "bg-orange-700 text-white dark:bg-orange-800 dark:text-white"
          : "bg-primary/15 text-orange-800 dark:text-orange-200"
      )}
    >
      {count > 99 ? "99+" : count}
    </span>
  );
}
