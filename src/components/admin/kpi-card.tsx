import type { LucideIcon } from "lucide-react";
import { Card, CardContent } from "@/components/ui/card";
import { ContextHelp } from "./context-help";
import type { InfoTipContent } from "@/components/ui/info-tip";
import { cn } from "@/lib/utils";

export function KpiCard({
  icon: Icon,
  tileClassName,
  iconClassName,
  label,
  value,
  valueClassName,
  status,
  caption,
  ratio,
  advice,
  help,
}: {
  icon: LucideIcon;
  tileClassName?: string;
  iconClassName?: string;
  label: string;
  value: React.ReactNode;
  valueClassName?: string;
  ratio?: string;
  advice?: string;
  status?: React.ReactNode;
  caption?: React.ReactNode;
  help?: InfoTipContent;
}) {
  const tip = advice || help?.suggestion;
  const definition = [help?.title, help?.what]
    .filter(Boolean)
    .join(" · ");
  return (
    <Card>
      <CardContent className="py-1">
        <div className="flex flex-wrap items-center gap-2">
          <div
            className={cn(
              "flex size-8 shrink-0 items-center justify-center rounded-xl bg-primary/10",
              tileClassName,
            )}
          >
            <Icon className={cn("size-4 text-primary", iconClassName)} />
          </div>
          <p className="min-w-20 flex-1 text-xs font-medium text-muted-foreground">
            {label}
          </p>
        </div>
        <div className="mt-2 flex items-start justify-between gap-1">
          <div className="min-w-0 flex-1">
            <p
              className={cn("text-xl font-bold leading-tight", valueClassName)}
            >
              {value}
            </p>
            {ratio && (
              <p className="mt-1 text-xs font-medium tabular-nums">{ratio}</p>
            )}
            {caption ? (
              <div className="mt-0.5 text-[10px] text-muted-foreground">
                {caption}
              </div>
            ) : null}
          </div>
          <div className="flex shrink-0 flex-col gap-1">
            {(definition || help?.formula) && (
              <ContextHelp label={"Información de " + label} explanation={definition ? help?.formula : undefined}>
                {definition || help?.formula || ""}
              </ContextHelp>
            )}
            {tip && (
              <ContextHelp advice label={"Consejo para " + label}>
                {tip}
              </ContextHelp>
            )}
          </div>
        </div>
        {status && <div className="mt-2">{status}</div>}
      </CardContent>
    </Card>
  );
}
