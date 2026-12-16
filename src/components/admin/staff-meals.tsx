"use client";
import { useState } from "react";
import { useRouter } from "next/navigation";
import { createClient } from "@/lib/supabase/client";
import { formatPaymentCOP as money } from "@/lib/format";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { toast } from "sonner";

type Choice = { id: string; name: string };
type Quote = {
  cost: number;
  lines: {
    id: string;
    name: string;
    quantity: number;
    unit: string;
    cost: number;
    food: boolean;
  }[];
};
export function StaffMeals({
  day,
  products,
  addons,
  history,
}: {
  day: string;
  products: Choice[];
  addons: Choice[];
  history: {
    id: string;
    employee: string;
    service_day: string;
    shift: string;
    portions: number;
    product: string;
    cost: number;
  }[];
}) {
  const [quote, setQuote] = useState<Quote | null>(null);
  const [token, setToken] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const router = useRouter();
  return (
    <section className="grid gap-5 lg:grid-cols-2">
      <form
        className="space-y-4 rounded-2xl border bg-card p-5"
        onChange={() => {
          setQuote(null);
          setError("");
        }}
        onSubmit={async (e) => {
          e.preventDefault();
          if (busy) return;
          const form = e.currentTarget;
          const data = new FormData(form);
          const id = token || crypto.randomUUID();
          setToken(id);
          setBusy(true);
          setError("");
          try {
            const { data: result, error } = await createClient().rpc(
              "staff_meal",
              {
                p: {
                  ...Object.fromEntries(data),
                  extras: data.getAll("extras"),
                  day,
                  id,
                },
                expected: quote,
              },
            );
            if (error) {
              setError(
                error.code === "P0001"
                  ? error.message
                  : "No se pudo verificar el registro. Consulta el historial antes de repetir.",
              );
              setQuote(null);
              return;
            }
            if (!quote) {
              setQuote(result);
              return;
            }
            form.reset();
            setQuote(null);
            setToken("");
            toast.success("Comida registrada · Inventario actualizado");
            router.refresh();
          } catch {
            setError(
              "Verifica tu conexión y reintenta sin salir de esta pantalla.",
            );
          } finally {
            setBusy(false);
          }
        }}
      >
        <h2 className="font-semibold">Comida del equipo · {day}</h2>
        <p className="text-sm text-muted-foreground">
          Descuenta la receta completa. Sin venta ni movimiento de caja.
          Regístrala una sola vez.
        </p>
        <fieldset disabled={busy} className="grid gap-3 text-sm">
          <label>
            Nombre del empleado
            <Input name="employee" required maxLength={80} pattern=".*\S.*" />
          </label>
          <div className="grid grid-cols-2 gap-3">
            <label>
              Turno
              <select
                className="block h-9 w-full rounded-lg border bg-background px-2"
                name="shift"
                required
                defaultValue=""
              >
                <option value="">Elegir</option>
                {["Mañana", "Tarde", "Noche"].map((v) => (
                  <option key={v}>{v}</option>
                ))}
              </select>
            </label>
            <label>
              Porciones
              <Input
                name="portions"
                type="number"
                defaultValue="1"
                min="1"
                max="50"
                required
              />
            </label>
          </div>
          <label>
            Producto
            <select
              className="block h-10 w-full rounded-lg border bg-background px-2"
              name="product"
              required
              defaultValue=""
            >
              <option value="">Escoge una receta</option>
              {products.map((x) => (
                <option key={x.id} value={x.id}>
                  {x.name}
                </option>
              ))}
            </select>
          </label>
          {!!addons.length && (
            <div>
              Adiciones por porción
              <div className="mt-1 grid max-h-32 gap-2 overflow-auto rounded-lg border p-3 sm:grid-cols-2">
                {addons.map((x) => (
                  <label key={x.id}>
                    <input type="checkbox" name="extras" value={x.id} />{" "}
                    {x.name}
                  </label>
                ))}
              </div>
            </div>
          )}
          <label>
            Nota opcional
            <Input name="note" maxLength={300} />
          </label>
          {quote && (
            <div className="rounded-xl bg-muted p-3">
              <strong>Costo total · {money(quote.cost)}</strong>
              {quote.lines.map((l) => (
                <div key={l.id} className="flex justify-between gap-2">
                  <span>
                    {l.name} · {l.quantity} {l.unit}
                  </span>
                  {money(l.cost)}
                </div>
              ))}
              <small>Food cost solo incluye alimentos y bebidas.</small>
            </div>
          )}
          {error && (
            <p role="alert" className="text-destructive">
              {error}
            </p>
          )}
          <Button type="submit">
            {busy
              ? "Procesando…"
              : quote
                ? "Confirmar y descontar"
                : "Revisar ingredientes y costo"}
          </Button>
        </fieldset>
      </form>
      <div className="rounded-2xl border bg-card p-5">
        <h3 className="font-semibold">Últimas comidas</h3>
        {!history.length && <p className="text-sm">Sin registros.</p>}
        {history.map((h) => (
          <div key={h.id} className="border-b py-3 text-sm">
            <div className="flex justify-between gap-2">
              <strong>{h.employee}</strong>
              {money(h.cost)}
            </div>
            {h.portions} × {h.product} · {h.service_day} · {h.shift}
          </div>
        ))}
      </div>
    </section>
  );
}
