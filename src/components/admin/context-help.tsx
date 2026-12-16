"use client";

import { CircleHelp, Lightbulb } from "lucide-react";
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from "@/components/ui/popover";
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from "@/components/ui/tooltip";

export function ContextHelp({
  label,
  advice = false,
  explanation,
  badge,
  explanationTitle = "¿Cómo se obtiene?",
  children,
}: {
  label: string;
  badge?: React.ReactNode;
  advice?: boolean;
  explanation?: string;
  explanationTitle?: string;
  children: string;
}) {
  const content = explanation ? (
    <span className="block space-y-2 text-xs leading-relaxed">
      <span className="block">
        <strong className="block">¿Qué significa?</strong>
        {children}
      </span>
      <span className="block border-t border-current/20 pt-2">
        <strong className="block">{explanationTitle}</strong>
        {explanation}
      </span>
    </span>
  ) : children;
  return (
    <Popover>
      <Tooltip delayDuration={350}>
        <TooltipTrigger asChild>
          <PopoverTrigger
            type="button"
            aria-label={label}
            className={
              badge ? "rounded-full focus-visible:ring-2 focus-visible:ring-primary" : advice
                ? "inline-flex size-8 shrink-0 items-center justify-center rounded-full bg-primary/15 text-orange-800 hover:bg-primary/25 focus-visible:ring-2 focus-visible:ring-primary dark:text-orange-300"
                : "inline-flex size-8 shrink-0 items-center justify-center rounded-full bg-muted text-muted-foreground transition-colors hover:bg-primary/15 hover:text-foreground focus-visible:ring-2 focus-visible:ring-primary"
            }
          >
            {badge ?? (advice ? (
              <Lightbulb className="size-4" aria-hidden />
            ) : (
              <CircleHelp className="size-4" aria-hidden />
            ))}
          </PopoverTrigger>
        </TooltipTrigger>
        <TooltipContent className="max-w-[min(20rem,85vw)] p-3 leading-relaxed">
          {content}
        </TooltipContent>
      </Tooltip>
      <PopoverContent
        aria-label={label}
        className="max-w-[85vw] rounded-2xl p-4 leading-relaxed"
      >
        {content}
      </PopoverContent>
    </Popover>
  );
}
