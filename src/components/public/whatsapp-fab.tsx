import { MessageCircleMore } from "lucide-react";
import { whatsappContactUrl } from "@/lib/whatsapp";

export function WhatsappFab() {
  return (
    <a
      href={whatsappContactUrl("Hola TETSU BURGER, quiero hacer un pedido.")}
      target="_blank"
      rel="noopener noreferrer"
      aria-label="Hacer un pedido por WhatsApp"
      className="grid size-10 place-items-center rounded-full bg-emerald-600 text-white transition-transform hover:scale-105 active:scale-95 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-600 focus-visible:ring-offset-2"
    >
      <MessageCircleMore aria-hidden="true" className="size-6" />
    </a>
  );
}
