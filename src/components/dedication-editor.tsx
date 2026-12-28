"use client";
import { useState } from "react";
import { Heart, Printer, Trash2 } from "lucide-react";
import {
  Dialog,
  DialogContent,
  DialogTitle,
  DialogDescription,
} from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import {
  blank,
  designs,
  dedicationSchema,
  dedicationLines,
  type Dedication,
} from "@/features/orders/dedication";
import { toast } from "sonner";

const ideas = [
  "Vi esto y pensé en ti. Espero que te saque una sonrisa.",
  "Gracias por estar incluso en los días difíciles.",
  "Que este nuevo año te traiga momentos deliciosos.",
  "Hoy invito yo. ¡Disfruta cada bocado!",
];
export function DedicationEditor({
  initial,
  title,
  canPrint = false,
  onClose,
  onSave,
}: {
  initial: Dedication | null;
  title: string;
  canPrint?: boolean;
  onClose: () => void;
  onSave: (value: Dedication | null, print: boolean) => Promise<boolean>;
}) {
  const [draft, set] = useState(initial ?? blank);
  const [preview, show] = useState(false);
  const [busy, wait] = useState(false);
  const [confirm, ask] = useState<"delete" | "discard" | null>(null);
  const [suggestions, toggle] = useState(false);
  const parsed = dedicationSchema.safeParse(draft);
  const dirty = JSON.stringify(initial ?? blank) !== JSON.stringify(draft);
  function close() {
    if (!busy) {
      if (confirm) ask(null);
      else if (dirty) ask("discard");
      else onClose();
    }
  }
  async function save(print = false, remove = false) {
    if (busy || (!remove && !parsed.success)) return;
    wait(true);
    try {
      if (
        await onSave(remove ? null : parsed.success ? parsed.data : null, print)
      )
        onClose();
    } catch {
      toast.error(
        "No se pudo confirmar la operación. Revisa el pedido antes de repetir.",
      );
    } finally {
      wait(false);
    }
  }
  function input(
    key: "to" | "from" | "occasion",
    label: string,
    placeholder: string,
  ) {
    return (
      <label className="grid gap-1.5 font-medium">
        {label} (opcional)
        <Input
          className="text-base sm:text-sm"
          placeholder={placeholder}
          maxLength={key === "occasion" ? 32 : 40}
          value={draft[key]}
          onChange={(e) => set({ ...draft, [key]: e.target.value })}
        />
      </label>
    );
  }
  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open) close();
      }}
    >
      <DialogContent
        className="max-w-full rounded-none sm:max-w-[min(94vw,840px)] sm:rounded-2xl"
        bodyClassName="flex h-dvh max-h-dvh flex-col overflow-hidden rounded-none p-0 sm:h-auto sm:max-h-[92dvh] sm:rounded-2xl"
      >
        <header className="border-b px-5 py-4 pr-12">
          <DialogTitle className="flex items-center gap-2">
            <Heart className="size-5 text-primary" />
            {initial ? "Editar" : "Nueva"} dedicatoria
          </DialogTitle>
          <DialogDescription className="mt-1 truncate">
            {title}
          </DialogDescription>
        </header>
        {confirm ? (
          <section className="space-y-5 p-6">
            <p>
              {confirm === "delete"
                ? "¿Eliminar esta dedicatoria del pedido?"
                : "¿Descartar los cambios sin guardar?"}
            </p>
            <div className="flex flex-wrap justify-end gap-2">
              <Button
                type="button"
                variant="outline"
                disabled={busy}
                onClick={() => ask(null)}
              >
                Seguir editando
              </Button>
              <Button
                type="button"
                disabled={busy}
                variant="destructive"
                onClick={() =>
                  confirm === "delete" ? void save(false, true) : onClose()
                }
              >
                {confirm === "delete" ? "Eliminar" : "Descartar"}
              </Button>
            </div>
          </section>
        ) : (
          <>
            <div className="m-3 flex rounded-lg bg-muted p-1 md:hidden">
              {["Editar", "Vista previa"].map((t, i) => (
                <Button
                  key={t}
                  type="button"
                  className="flex-1"
                  variant={preview === !!i ? "outline" : "ghost"}
                  aria-pressed={preview === !!i}
                  onClick={() => show(!!i)}
                >
                  {t}
                </Button>
              ))}
            </div>
            <div className="min-h-0 flex-1 overflow-y-auto md:grid md:grid-cols-[1.15fr_1fr] sm:flex-auto">
              <fieldset
                disabled={busy}
                className={
                  (preview ? "hidden " : "") +
                  "min-w-0 space-y-4 px-5 pb-5 md:block md:pt-5"
                }
              >
                {input("to", "Para", "Nombre o apodo")}
                <div>
                  <label className="grid gap-1.5 font-medium">
                    Mensaje *
                    <Textarea
                      rows={4}
                      className="min-h-28 resize-y text-base sm:text-sm"
                      placeholder="Escribe algo especial…"
                      value={draft.message}
                      maxLength={300}
                      onChange={(e) =>
                        set({ ...draft, message: e.target.value })
                      }
                    />
                  </label>
                  <div className="flex items-center justify-between text-xs">
                    <button
                      className="min-h-10 font-medium text-primary"
                      type="button"
                      aria-expanded={suggestions}
                      onClick={() => toggle(!suggestions)}
                    >
                      Mensajes sugeridos {suggestions ? "−" : "+"}
                    </button>
                    <span>{draft.message.length}/300</span>
                  </div>
                  {suggestions && (
                    <div className="grid gap-1">
                      {ideas.map((t) => (
                        <button
                          type="button"
                          className="rounded-lg border p-2 text-left text-sm hover:bg-muted"
                          key={t}
                          onClick={() => {
                            const message = [draft.message, t]
                              .filter(Boolean)
                              .join(" ");
                            if (message.length > 300)
                              return toast.error(
                                "El mensaje supera los 300 caracteres.",
                              );
                            set({ ...draft, message });
                            toggle(false);
                          }}
                        >
                          {t}
                        </button>
                      ))}
                    </div>
                  )}
                </div>
                {input("from", "Firma", "Déjala vacía para enviar sin firma")}
                <fieldset>
                  <legend className="mb-2 font-medium">Diseño</legend>
                  <div className="flex flex-wrap gap-2">
                    {designs.map((design) => (
                      <Button
                        type="button"
                        key={design}
                        aria-pressed={design === draft.design}
                        size="sm"
                        variant={
                          design === draft.design ? "default" : "outline"
                        }
                        onClick={() => set({ ...draft, design })}
                      >
                        {design}
                      </Button>
                    ))}
                  </div>
                </fieldset>
                <details>
                  <summary className="cursor-pointer py-2 font-medium">
                    Más opciones
                  </summary>
                  {input(
                    "occasion",
                    "Ocasión",
                    "Reemplaza el título del diseño",
                  )}
                </details>
              </fieldset>
              <aside
                className={
                  (preview ? "" : "hidden ") + "bg-muted/60 p-5 md:block"
                }
              >
                <div className="sticky top-4">
                  <p className="mb-4 text-center text-xs font-semibold uppercase tracking-wider text-muted-foreground">
                    Vista previa · 58 mm
                  </p>
                  <div
                    className="mx-auto max-w-[320px] bg-white py-6 text-center font-bold text-black shadow-md"
                    style={{
                      containerType: "inline-size",
                      fontFamily: "Arial,sans-serif",
                    }}
                  >
                    {dedicationLines({
                      ...draft,
                      message: draft.message.trim() || "Tu mensaje aquí",
                    }).map((l, i) => (
                      <div
                        key={i}
                        className={
                          (l.invert ? "bg-black text-white " : "") +
                          "break-words px-[3.125%] leading-[1.25]"
                        }
                        style={{ fontSize: l.size / 3.84 + "cqw" }}
                      >
                        {l.text}
                      </div>
                    ))}
                  </div>
                  <p className="mt-4 text-center text-xs text-muted-foreground">
                    Los saltos de línea pueden variar al imprimir.
                  </p>
                </div>
              </aside>
            </div>
            {!parsed.success &&
              Object.values(draft).some(
                (x) => x.trim() && x !== blank.design,
              ) && (
                <p role="alert" className="px-5 py-1 text-xs text-destructive">
                  {parsed.error.issues[0].message}
                </p>
              )}
            <footer className="flex flex-wrap items-center justify-end gap-2 border-t p-3 pb-[max(12px,env(safe-area-inset-bottom))]">
              {initial && (
                <Button
                  type="button"
                  className="mr-auto text-destructive"
                  variant="ghost"
                  size="icon"
                  aria-label="Eliminar dedicatoria"
                  disabled={busy}
                  onClick={() => ask("delete")}
                >
                  <Trash2 />
                </Button>
              )}
              <Button
                type="button"
                variant="ghost"
                className="hidden sm:inline-flex"
                disabled={busy}
                onClick={close}
              >
                Cancelar
              </Button>
              <Button
                type="button"
                disabled={!parsed.success || busy}
                variant={canPrint ? "outline" : "default"}
                onClick={() => save()}
              >
                {busy ? "Guardando…" : "Guardar"}
              </Button>
              {canPrint && (
                <Button
                  type="button"
                  disabled={!parsed.success || busy}
                  onClick={() => save(true)}
                >
                  <Printer />
                  Guardar e imprimir
                </Button>
              )}
            </footer>
          </>
        )}
      </DialogContent>
    </Dialog>
  );
}
export function DraftDedication({
  value,
  onChange,
}: {
  value: Dedication | null;
  onChange: (v: Dedication | null) => void;
}) {
  const [open, set] = useState(false);
  return (
    <>
      <Button
        type="button"
        variant="outline"
        className="w-full"
        onClick={() => set(true)}
      >
        <Heart />
        {value ? "Editar dedicatoria" : "Agregar dedicatoria"}
      </Button>
      {open && (
        <DedicationEditor
          initial={value}
          title="Se guardará al registrar el pedido"
          onClose={() => set(false)}
          onSave={async (v) => {
            onChange(v);
            return true;
          }}
        />
      )}
    </>
  );
}
