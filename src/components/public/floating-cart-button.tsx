"use client";

import Link from "next/link";
import { ShoppingCart } from "lucide-react";
import { useCart, cartCount, cartSubtotal } from "@/store/cart";
import { formatCOP } from "@/lib/format";
import type { PublicPromotion } from "@/lib/promotions";
import { PromoPill } from "@/components/public/promo-progress";

export function FloatingCartButton({
  promos = [],
}: {
  promos?: PublicPromotion[];
}) {
  const items = useCart((s) => s.items);
  const count = cartCount(items);

  if (count === 0) return null;

  const subtotal = cartSubtotal(items);

  return (
    // En móvil deja libre la esquina derecha para el botón de WhatsApp.
    <div className="fixed bottom-[calc(1rem+env(safe-area-inset-bottom))] left-3 right-19 z-40 flex flex-col items-stretch gap-1.5 sm:left-1/2 sm:right-auto sm:-translate-x-1/2">
      <PromoPill promos={promos} subtotal={subtotal} />
      <Link
        href="/resumen"
        aria-label={`Ver pedido: ${count} ${count === 1 ? "producto" : "productos"}, ${formatCOP(subtotal)}`}
        className="flex items-center justify-center gap-1.5 rounded-2xl bg-primary px-2 py-3.5 text-sm font-bold text-primary-foreground shadow-lg shadow-primary/30 transition-transform sm:hover:scale-105 active:scale-95 sm:gap-3 sm:px-6"
      >
        <ShoppingCart className="size-5 shrink-0 max-[374px]:hidden" />
        <span className="shrink-0">Ver pedido</span>
        <span className="rounded-full bg-primary-foreground/15 px-2 py-0.5 text-xs">
          {count}
        </span>
        <span className="min-w-0 border-l border-primary-foreground/25 pl-2 tabular-nums [overflow-wrap:anywhere] sm:pl-3">
          {formatCOP(subtotal)}
        </span>
      </Link>
    </div>
  );
}
