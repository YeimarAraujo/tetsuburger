"use client";
import {
  ingredientAmounts,
  type MealTemplate,
} from "@/features/inventory/meal-template";
import { editTemplate } from "@/features/inventory/template-actions";
import { useRef, useState } from "react";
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
  templates,
  ingredients,
  addons,
  history,
}: {
  day: string;
  products: Choice[];
  templates: MealTemplate[] | null;
  ingredients: (Choice & {
    unit: string;
    current_stock: number;
    cost: number;
  })[];
  addons: Choice[];
  history: {
    id: string;
    employee: string;
    service_day: string;
    shift: string;
    portions: number;
    product: string;
    lines?: { name: string; quantity: number; unit: string }[];
    custom?: boolean;
    cost: number;
  }[];
}) {
  const [quote, setQuote] = useState<Quote | null>(null);
  const [custom, setCustom] = useState(false);
  const [selected, setSelected] = useState<string[]>([]);
  function changeSelection(next: string[]) {
    setSelected(next);
    setQuote(null);
    setError("");
  }
  const formRef = useRef<HTMLFormElement>(null);
  const [loaded, load] = useState<MealTemplate | null>(null);
  const [generation, bump] = useState(0);
  function pick(recipe: MealTemplate | null) {
    load(recipe);
    bump((n) => n + 1);
    changeSelection(recipe?.ingredients.map((i) => i.id) ?? []);
  }
  async function saveRecipe(action: "create" | "update" | "delete") {
    if (busy || !formRef.current) return;
    if (
      action === "delete" &&
      !confirm(
        "¿Quitar esta preparación de la lista? Las comidas registradas se conservan.",
      )
    )
      return;
    const data = new FormData(formRef.current);
    setError("");
    setBusy(true);
    try {
      const reply = await editTemplate({
        action,
        recipe: {
          id: loaded?.id,
          revision: loaded?.revision,
          title: data.get("title"),
          portions: data.get("portions"),
          ingredients: ingredientAmounts(selected, data),
        },
      });
      if (reply.error) {
        setError(reply.error);
        return;
      }
      pick(reply.saved ?? null);
      toast.success(
        reply.removed
          ? "Preparación eliminada"
          : "Preparación guardada sin descontar inventario",
      );
      router.refresh();
    } catch {
      setError("Revisa la conexión y actualiza la lista.");
    } finally {
      setBusy(false);
    }
  }
  const [token, setToken] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const router = useRouter();
  return (
    <section className="grid gap-5 lg:grid-cols-2">
      <form
        ref={formRef}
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
          const amounts = ingredientAmounts(selected, data);
          if (custom && !amounts.length) {
            setError("Agrega al menos un ingrediente.");
            return;
          }
          selected.forEach((id) => data.delete("qty-" + id));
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
                  ...(custom ? { ingredients: amounts } : {}),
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
            pick(null);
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
          Descuenta ingredientes del inventario sin generar ventas ni
          movimientos de caja.
        </p>
        <fieldset disabled={busy} className="grid gap-3 text-sm">
          <div className="grid grid-cols-2 gap-1 rounded-xl bg-muted p-1">
            {["De la carta", "Preparación libre"].map((label, index) => (
              <Button
                type="button"
                key={label}
                variant={custom === (index === 1) ? "default" : "ghost"}
                aria-pressed={custom === (index === 1)}
                onClick={() => {
                  if (custom !== (index === 1)) {
                    setCustom(index === 1);
                    pick(null);
                  }
                }}
              >
                {label}
              </Button>
            ))}
          </div>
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
                key={"portions" + generation}
                name="portions"
                type="number"
                defaultValue={loaded?.portions ?? 1}
                min="1"
                max="50"
                required
              />
            </label>
          </div>
          {custom ? (
            <div className="grid min-w-0 gap-3">
              {templates ? (
                <label>
                  Preparaciones guardadas
                  <select
                    className="block h-10 w-full rounded-lg border bg-background px-2"
                    value={loaded?.id ?? ""}
                    onChange={(e) =>
                      pick(
                        templates.find((t) => t.id === e.target.value) ?? null,
                      )
                    }
                  >
                    <option value="">Nueva preparación</option>
                    {templates.map((t) => (
                      <option key={t.id} value={t.id}>
                        {t.title} · {t.portions} porciones
                      </option>
                    ))}
                  </select>
                </label>
              ) : (
                <span role="alert">
                  No se pudieron cargar las preparaciones.
                </span>
              )}
              <label>
                Nombre para guardar
                <Input
                  name="title"
                  key={"title" + generation}
                  defaultValue={loaded?.title ?? ""}
                  maxLength={80}
                  placeholder="Papas fritas con queso"
                />
              </label>
              <p className="text-sm font-medium">
                Cantidades totales para todas las porciones
              </p>
              <label>
                Agregar ingrediente
                <select
                  className="block h-10 w-full rounded-lg border bg-background px-2"
                  value=""
                  disabled={selected.length >= 50}
                  onChange={(e) => {
                    if (e.target.value)
                      changeSelection([...selected, e.target.value]);
                  }}
                >
                  <option value="">Elige un insumo</option>
                  {ingredients
                    .filter((i) => !selected.includes(i.id))
                    .map((i) => (
                      <option key={i.id} value={i.id}>
                        {i.name} · {i.unit}
                      </option>
                    ))}
                </select>
              </label>
              {selected.map((id) => {
                const item = ingredients.find((i) => i.id === id);
                return (
                  <div className="rounded-xl border p-3" key={id}>
                    <div className="flex items-center justify-between">
                      <strong>{item?.name ?? "Insumo no disponible"}</strong>
                      <Button
                        type="button"
                        size="sm"
                        variant="ghost"
                        onClick={() =>
                          changeSelection(selected.filter((x) => x !== id))
                        }
                      >
                        Quitar
                      </Button>
                    </div>
                    {item && (
                      <>
                        <label className="flex items-center gap-2">
                          <Input
                            aria-label={"Cantidad de " + item.name}
                            key={generation}
                            defaultValue={
                              loaded?.ingredients.find((i) => i.id === id)
                                ?.quantity ?? ""
                            }
                            name={"qty-" + id}
                            type="number"
                            step="0.001"
                            min="0.001"
                            max="999999999.999"
                            inputMode="decimal"
                            required
                            placeholder="Cantidad"
                          />
                          {item.unit}
                        </label>
                        <small className="text-muted-foreground">
                          Disponible · {item.current_stock} {item.unit}
                          {item.cost <= 0 ? " · Falta costo" : ""}
                        </small>
                      </>
                    )}
                  </div>
                );
              })}
              {templates && (
                <div className="grid gap-2 rounded-xl bg-muted/50 p-3">
                  <Button
                    variant="outline"
                    type="button"
                    onClick={() => saveRecipe(loaded ? "update" : "create")}
                  >
                    {loaded ? "Actualizar preparación" : "Guardar preparación"}
                  </Button>
                  {loaded && (
                    <div className="flex flex-wrap gap-2">
                      <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        onClick={() => saveRecipe("create")}
                      >
                        Guardar copia
                      </Button>
                      <Button
                        type="button"
                        variant="ghost"
                        size="sm"
                        onClick={() => saveRecipe("delete")}
                      >
                        Eliminar
                      </Button>
                    </div>
                  )}
                  <small>
                    Guarda solo el nombre, las porciones y los ingredientes. El
                    inventario se descuenta al confirmar la comida.
                  </small>
                </div>
              )}
            </div>
          ) : (
            <>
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
            </>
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
            {h.custom && (
              <p className="text-xs text-muted-foreground">
                {h.lines
                  ?.map((l) => l.name + " · " + l.quantity + " " + l.unit)
                  .join(" / ")}
              </p>
            )}
          </div>
        ))}
      </div>
    </section>
  );
}
