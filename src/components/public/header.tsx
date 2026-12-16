"use client";

import { useState } from "react";
import Link from "next/link";
import Image from "next/image";
import { ShoppingCart } from "lucide-react";
import { useCart, cartCount, cartSubtotal, itemUnitPrice } from "@/store/cart";
import { addonLabel } from "@/lib/addons";
import { formatCOP } from "@/lib/format";
import { Logo } from "@/components/ui/logo";
import { Button } from "@/components/ui/button";
import { WhatsappFab } from "@/components/public/whatsapp-fab";
import {
  PromoDeliveryProgress,
  PromoGiftProgress,
} from "@/components/public/promo-progress";
import { unlockedBenefits } from "@/lib/promotions";
import { usePromotions } from "@/lib/use-promotions";
import {
  Sheet,
  SheetContent,
  SheetFooter,
  SheetHeader,
  SheetTitle,
  SheetTrigger,
} from "@/components/ui/sheet";

function CartLines() {
  const { items, setQuantity, removeItem } = useCart();

  if (items.length === 0) {
    return (
      <div className="flex flex-1 flex-col items-center justify-center gap-2 py-16 text-center">
        <ShoppingCart className="size-10 text-muted-foreground/40" />
        <p className="font-medium">Tu carrito está vacío</p>
        <p className="text-sm text-muted-foreground">¡Agrega algo rico del menú!</p>
      </div>
    );
  }

  return (
    <div className="flex-1 divide-y overflow-y-auto px-4">
      {items.map((item) => (
        <div key={item.key} className="flex gap-3 py-3">
          {item.imageUrl ? (
            <div className="relative size-14 shrink-0 overflow-hidden rounded-md border">
              <Image
                src={item.imageUrl}
                alt={item.name}
                fill
                sizes="56px"
                className="object-cover"
              />
            </div>
          ) : (
            <div className="size-14 shrink-0 rounded-md border bg-muted" />
          )}

          <div className="min-w-0 flex-1">
            <p className="truncate text-sm font-medium">{item.name}</p>
            {item.addons.length > 0 ? (
              <p className="truncate text-xs text-muted-foreground">
                + {item.addons.map((a) => addonLabel(a)).join(", ")}
              </p>
            ) : null}
            <p className="mt-0.5 text-sm font-semibold text-price">
              {formatCOP(itemUnitPrice(item))}
            </p>

            <div className="mt-2 flex items-center gap-2">
              <Button
                variant="outline"
                size="icon"
                className="size-10"
                onClick={() => setQuantity(item.key, item.quantity - 1)}
                aria-label="Quitar uno"
              >
                −
              </Button>
              <span className="w-6 text-center text-sm font-medium">{item.quantity}</span>
              <Button
                variant="outline"
                size="icon"
                className="size-10"
                onClick={() => setQuantity(item.key, item.quantity + 1)}
                aria-label="Agregar uno"
              >
                +
              </Button>
              <button
                type="button"
                onClick={() => removeItem(item.key)}
                className="ml-auto text-xs font-medium text-destructive hover:underline"
              >
                Eliminar
              </button>
            </div>
          </div>
        </div>
      ))}
    </div>
  );
}

export function Header({ showWhatsApp = true }: { showWhatsApp?: boolean }) {
  const [open, setOpen] = useState(false);
  const items = useCart((s) => s.items);
  const promos = usePromotions();
  const count = cartCount(items);
  const subtotal = cartSubtotal(items);
  const freeDelivery = unlockedBenefits(promos, subtotal).freeDelivery;

  return (
    <Sheet open={open} onOpenChange={setOpen}>
      <header className="sticky top-0 z-40 border-b bg-background/95 backdrop-blur">
        <div className="mx-auto flex h-14 max-w-5xl items-center justify-between px-4">
          <Link href="/" aria-label="Ir al inicio">
            <Logo className="h-10 w-auto" />
          </Link>

          <div className="flex items-center gap-2">
            {showWhatsApp && <WhatsappFab />}
            <SheetTrigger asChild>
              <Button
                variant="outline"
                size="lg"
                className="relative h-10 gap-2 px-3"
                aria-label={
                  count > 0
                    ? `Abrir carrito, ${count} ${count === 1 ? "producto" : "productos"}`
                    : "Abrir carrito"
                }
              >
                <ShoppingCart className="size-5" />
                <span className="hidden sm:inline">Carrito</span>
                {count > 0 ? (
                  <>
                    <span className="flex size-5 items-center justify-center rounded-full bg-primary text-[11px] font-bold text-primary-foreground">
                      {count}
                    </span>
                  </>
                ) : null}
              </Button>
            </SheetTrigger>
          </div>
        </div>
      </header>

      <SheetContent side="right" className="flex w-full flex-col gap-0 sm:max-w-md">
        <SheetHeader>
          <SheetTitle>Tu pedido</SheetTitle>
        </SheetHeader>
        {items.length > 0 ? (
          <div className="px-4 pb-1">
            <PromoGiftProgress promos={promos} subtotal={subtotal} compact />
          </div>
        ) : null}
        <CartLines />
        {items.length > 0 ? (
          <SheetFooter className="border-t">
            <div className="w-full space-y-3">
              <PromoDeliveryProgress promos={promos} subtotal={subtotal} compact />
              <div className="flex justify-between text-sm">
                <span className="text-muted-foreground">Subtotal</span>
                <span className="font-semibold">{formatCOP(subtotal)}</span>
              </div>
              <p className="-mt-1 text-xs text-muted-foreground">
                {freeDelivery
                  ? "Si es a domicilio, va por nuestra cuenta."
                  : "El costo de domicilio se suma en el siguiente paso."}
              </p>
              <Button asChild className="w-full" size="lg">
                <Link href="/resumen" onClick={() => setOpen(false)}>
                  Ver pedido · {formatCOP(subtotal)}
                </Link>
              </Button>
            </div>
          </SheetFooter>
        ) : null}
      </SheetContent>
    </Sheet>
  );
}
