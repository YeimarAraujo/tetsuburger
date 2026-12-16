import { MessageCircleMore } from "lucide-react";
import { cn } from "@/lib/utils";
import { whatsappContactUrl } from "@/lib/whatsapp";

export function WhatsappFab({ floating = false }: { floating?: boolean }) {
  return (
    <a
      href={whatsappContactUrl("Hola TETSU BURGER, quiero hacer un pedido.")}
      target="_blank"
      rel="noopener noreferrer"
      aria-label="Hacer un pedido por WhatsApp"
      className={cn(
        "grid size-10 place-items-center rounded-full bg-emerald-600 text-white transition-transform hover:scale-105 active:scale-95 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-600 focus-visible:ring-offset-2",
        floating && "fixed right-[1.125rem] bottom-[calc(1.375rem+env(safe-area-inset-bottom))] z-40 sm:right-[1.625rem]",
      )}
    >
      <MessageCircleMore aria-hidden="true" className="size-6" />
    </a>
  );
}
