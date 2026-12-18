"use client";

import { useEffect, useState, type ReactNode } from "react";
import { ArrowUpRight, type LucideIcon } from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";

export function CashDialog({
  title,
  icon: Icon,
  anchor,
  children,
}: {
  title: string;
  icon: LucideIcon;
  anchor?: string;
  children: ReactNode;
}) {
  const [open, setOpen] = useState(false);

  useEffect(() => {
    if (!anchor) return;
    const sync = () => setOpen(window.location.hash === "#" + anchor);
    const timer = window.setTimeout(sync, 0);
    window.addEventListener("hashchange", sync);
    return () => {
      window.clearTimeout(timer);
      window.removeEventListener("hashchange", sync);
    };
  }, [anchor]);

  function change(next: boolean) {
    setOpen(next);
    if (!next && anchor && window.location.hash === "#" + anchor) {
      window.history.replaceState(null, "", window.location.pathname + window.location.search);
    }
  }

  return (
    <Dialog open={open} onOpenChange={change}>
      <DialogTrigger asChild>
        <Button
          type="button"
          id={anchor}
          className="h-auto min-h-12 w-full min-w-0 justify-start gap-3 rounded-xl bg-primary px-4 py-3 text-left whitespace-normal text-white shadow-sm hover:bg-primary/90"
        >
          <Icon aria-hidden className="size-5 shrink-0" />
          <span>{title}</span>
          <ArrowUpRight aria-hidden className="ml-auto shrink-0" />
        </Button>
      </DialogTrigger>
      <DialogContent
        aria-describedby={undefined}
        className="min-w-0 grid-cols-[minmax(0,1fr)] sm:max-w-[min(60rem,calc(100vw-3rem))]"
        bodyClassName="min-w-0 p-0 [&_[data-slot=card-header]]:pr-14"
        closeButtonClassName="bg-background shadow-sm"
      >
        <DialogTitle className="sr-only">{title}</DialogTitle>
        {children}
      </DialogContent>
    </Dialog>
  );
}
