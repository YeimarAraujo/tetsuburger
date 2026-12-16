import { CircleCheck, CircleAlert, CircleMinus, TrendingDown } from "lucide-react";
import type { BusinessStatus } from "@/features/finance/business-status";
import { ContextHelp } from "./context-help";

const variants = {
  positive: [CircleCheck,"border-emerald-500/25 bg-emerald-500/5 text-emerald-800 dark:text-emerald-300"],
  attention: [CircleAlert,"border-amber-500/30 bg-amber-500/5 text-amber-900 dark:text-amber-300"],
  loss: [TrendingDown,"border-red-500/25 bg-red-500/5 text-red-800 dark:text-red-300"],
  neutral: [CircleMinus,"border-border bg-muted/50 text-foreground"],
} as const;

export function BusinessStatusBadge({ status }: { status: BusinessStatus }) {
  const [Icon, colors] = variants[status.tone];
  const progress = status.progress === undefined ? "" : " · " +
    status.progress.toLocaleString("es-CO", {maximumFractionDigits: 1}) + "%";
  return (
    <ContextHelp
      label={status.label + progress}
      badge={
        <span className={"inline-flex cursor-pointer items-center gap-1.5 rounded-full border px-2.5 py-1 text-xs font-semibold leading-tight " + colors}>
          <Icon aria-hidden className="size-3.5 shrink-0" />
          {status.label + progress}
        </span>
      }
      explanationTitle="¿Qué revisar?"
      explanation={status.action}
    >
      {status.title + ". " + status.detail}
    </ContextHelp>
  );
}
