"use client";
import { Restock } from "./pack-editor";
import { packedCount, packLabel } from "@/features/inventory/packs";
import { stockCheck } from "@/features/inventory/diagnostics";
import { useState, useTransition } from "react";
import { addDays } from "@/lib/sales-analytics";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Badge } from "@/components/ui/badge";
import { formatPaymentCOP as money } from "@/lib/format";
import {
  correctCount,
  closeCount,
  registerMovement,
} from "@/features/inventory/actions";
import {
  dailyItem,
  countPlan,
  foodCategories,
  readCount,
  reasons,
} from "@/features/inventory/control";
import { categoryLabel } from "@/features/finance/purchases";
import type { ItemRow } from "./inventory-manager";

type Take = {
  key: string;
  value: {
    corrections?: {
      item: string;
      reason: string;
      before: number;
      after: number;
      at: string;
      actor: string;
    }[];
    food: number | null;
    lines: {
      id: string;
      name: string;
      physical?: boolean;
      counted: number;
      expected: number;
      unit: string;
      difference: number;
      cost: number;
    }[];
  };
};
type Loss = {
  id: string;
  quantity: number;
  loss_reason: string;
  loss_value: number;
  created_at: string;
  item: { name: string; unit: string };
};
const select = "rounded-lg border bg-background px-3 py-2 text-sm max-w-full";
export function InventoryTools({
  items,
  day,
  userId,
  takes,
  history,
  historyDate,
  losses,
  children,
  initial,
  report,
  meals,
}: {
  items: ItemRow[];
  day: string;
  userId: string;
  takes: Take[];
  history: Take[];
  historyDate?: string;
  losses: Loss[];
  children: React.ReactNode;
  initial: string;
  report: React.ReactNode;
  meals: React.ReactNode;
}) {
  const [tab, setTab] = useState(initial);
  const plan = countPlan(
    takes.map((t) => t.key),
    day,
    addDays(day, -1),
  );
  const [selected, setPhase] = useState("");
  const phase = plan.closed ? "closing" : selected || plan.phase;
  const critical = items.filter(dailyItem);
  const rest = items.filter((i) => !dailyItem(i));
  const previous =
    takes.find((t) => t.key === "stocktake:" + addDays(day, -1) + ":closing") ??
    takes.find((t) => t.key === "stocktake:" + addDays(day, -1) + ":quick");
  const [id, setId] = useState("");
  const [qty, setQty] = useState("");
  const [busy, start] = useTransition();
  const router = useRouter();
  const item = items.find((i) => i.id === id);
  const food = items.filter((i) =>
    foodCategories.has(i.purchase_category ?? ""),
  );
  const low = items.filter((i) => i.current_stock <= i.min_stock);
  const missing = items.filter((i) => !i.purchase_category || i.cost <= 0);
  const [status, action, destination] = stockCheck(
    missing.length,
    !!plan.lastFull,
    !!plan.weeklyDue,
    low.length,
  );
  const closed = takes.some((t) => t.key === "stocktake:" + day + ":closing");
  return (
    <>
      <div className="grid gap-3 sm:grid-cols-3">
        {[
          [
            "Alimentos y bebidas",
            money(food.reduce((n, i) => n + i.current_stock * i.cost, 0)),
            missing.length
              ? "Valor parcial · verifica costos"
              : "Existencia teórica",
          ],
          [
            "En mínimo o por debajo",
            low.length,
            low.length ? "Revisar reposición" : "Sin alertas",
          ],
          [
            "Costo o categoría pendiente",
            missing.length,
            missing.length ? "Completar fichas" : "Al día",
          ],
        ].map(([label, value, state]) => (
          <div className="rounded-2xl border bg-card p-4" key={label}>
            <p className="text-xs text-muted-foreground">{label}</p>
            <strong className="my-2 block text-xl">{value}</strong>
            <Badge variant="secondary">{state}</Badge>
          </div>
        ))}
      </div>
      <div className="flex flex-wrap items-center gap-2 text-sm">
        {plan.carried && (
          <Badge variant="secondary">
            Apertura automática ·{" "}
            {previous?.key.endsWith(":quick") ? "Parcial" : "Verificada"}{" "}
            {previous?.value.food != null ? money(previous.value.food) : ""}
          </Badge>
        )}
        <Badge variant="secondary">
          {closed
            ? "Cierre completo confirmado"
            : plan.quick
              ? plan.weeklyDue
                ? "Parcial · falta cierre semanal"
                : "Cierre rápido confirmado"
              : !plan.lastFull
                ? "Primera apertura pendiente"
                : plan.weeklyDue
                  ? "Toca cierre completo"
                  : "Cierre rápido pendiente"}
        </Badge>
        {!plan.carried &&
          plan.lastFull &&
          !takes.some((t) => t.key === "stocktake:" + day + ":opening") && (
            <Badge variant="outline">
              Sin cierre de ayer · verifica la apertura
            </Badge>
          )}
        {plan.lastFull && (
          <span className="text-xs text-muted-foreground">
            Próximo conteo completo · {addDays(plan.lastFull, 7)}
          </span>
        )}
      </div>
      <div id="control-inventario" className="flex flex-wrap gap-2">
        {[
          "Existencias",
          "Reposición",
          "Conteo físico",
          "Equipo",
          "Salidas",
          "Food cost",
          "Historial",
        ].map((name) => (
          <Button
            key={name}
            variant={tab === name ? "default" : "outline"}
            aria-pressed={tab === name}
            onClick={() => setTab(name)}
          >
            {name}
          </Button>
        ))}
        <Button asChild variant="outline">
          <a href="/admin/produccion">Registrar compra ↗</a>
        </Button>
      </div>
      {tab === "Reposición" && <Restock items={items} />}
      {tab === "Equipo" && meals}
      {tab === "Food cost" && report}
      {tab === "Existencias" && (
        <aside className="flex flex-wrap items-center gap-3 rounded-2xl border bg-card p-4">
          <Badge variant="secondary">{status}</Badge>
          <p className="flex-1 text-sm">{action}</p>
          {destination !== tab && (
            <Button size="sm" onClick={() => setTab(destination)}>
              {destination}
            </Button>
          )}
        </aside>
      )}
      {tab === "Existencias" && (
        <>
          {missing.length > 0 && (
            <ul className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
              {missing.map((item) => (
                <li
                  key={item.id}
                  className="flex flex-wrap items-center gap-2 rounded-xl border bg-card p-3 text-sm"
                >
                  <strong className="mr-auto">{item.name}</strong>
                  {item.cost <= 0 && (
                    <Badge variant="secondary">Falta costo</Badge>
                  )}
                  {!item.purchase_category && (
                    <Badge variant="secondary">Falta categoría</Badge>
                  )}
                </li>
              ))}
            </ul>
          )}
          {children}
        </>
      )}
      {tab === "Conteo físico" && (
        <div className="space-y-4 rounded-2xl border bg-card p-4">
          <div className="flex flex-wrap items-center gap-3">
            <h2 className="font-semibold">Conteo del {day}</h2>
            <select
              className={select}
              aria-label="Momento del conteo"
              value={phase}
              onChange={(e) => setPhase(e.target.value)}
            >
              <option disabled={plan.quick || closed} value="opening">
                {plan.carried
                  ? "Verificar apertura manualmente"
                  : "Apertura física"}
              </option>
              <option disabled={!plan.lastFull || closed} value="quick">
                Cierre rápido · {critical.length}
              </option>
              <option value="closing">Cierre completo · {items.length}</option>
            </select>
          </div>
          {!closed && plan.weeklyDue && (
            <p className="text-sm font-medium">
              {plan.lastFull
                ? "Han pasado siete días o más desde el último conteo completo. Cuenta todos los insumos esta noche."
                : "Antes de usar el cierre rápido, confirma el primer conteo físico completo."}
            </p>
          )}
          {!closed && phase === "quick" && (
            <p className="text-sm">
              Cuenta solo los {critical.length} insumos críticos. Los otros{" "}
              {rest.length} conservan el saldo del sistema. Edita la ficha de
              cada insumo para incluirlo o excluirlo.
            </p>
          )}
          {!closed && phase === "quick" && !critical.length && (
            <p role="alert">Selecciona al menos un insumo en su ficha.</p>
          )}
          {closed ||
          takes.some((t) => t.key === "stocktake:" + day + ":" + phase) ? (
            <Button onClick={() => setTab("Historial")}>
              Ver o corregir conteo confirmado
            </Button>
          ) : (
            <Count
              key={userId + day + phase}
              items={phase === "quick" ? critical : items}
              {...{ day, userId, phase }}
            />
          )}
        </div>
      )}
      {tab === "Salidas" && (
        <div className="flex flex-wrap gap-2">
          {reasons.map((reason) => {
            const total = losses
              .filter((l) => l.loss_reason === reason)
              .reduce((s, l) => s + Number(l.loss_value), 0);
            return total > 0 ? (
              <Badge variant="secondary" key={reason}>
                {reason} · {money(total)}
              </Badge>
            ) : null;
          })}
          {!!losses.length && (
            <small>Últimas {losses.length} salidas registradas</small>
          )}
        </div>
      )}
      {tab === "Salidas" && (
        <p className="text-sm">
          Para una comida completa usa Equipo. Aquí registra solo salidas
          individuales, mermas y cortesías.
        </p>
      )}
      {tab === "Salidas" && (
        <form
          className="grid max-w-xl gap-4 rounded-2xl border bg-card p-5"
          onSubmit={(e) => {
            e.preventDefault();
            const data = new FormData(e.currentTarget);
            const reason = String(data.get("reason"));
            if (
              !item ||
              !confirm(
                "Registrar salida de " +
                  qty +
                  " " +
                  item.unit +
                  " de " +
                  item.name +
                  "?",
              )
            )
              return;
            start(async () => {
              const result = await registerMovement({
                inventory_item_id: id,
                movement_type: "SALIDA",
                quantity: Number(qty),
                loss_reason: reason,
                reference: reason + " · " + String(data.get("note")),
              });
              if (result.error) return void toast.error(result.error);
              setQty("");
              setId("");
              toast.success("Salida registrada");
              router.refresh();
            });
          }}
        >
          <h2 className="font-semibold">Merma o consumo interno</h2>
          <select
            aria-label="Insumo"
            className={select}
            required
            value={id}
            onChange={(e) => {
              setId(e.target.value);
              setQty("");
            }}
          >
            <option value="">Selecciona el insumo</option>
            {items.map((i) => (
              <option key={i.id} value={i.id}>
                {i.name} · {i.current_stock} {i.unit}
              </option>
            ))}
          </select>
          <select
            aria-label="Motivo"
            className={select}
            required
            name="reason"
            defaultValue=""
          >
            <option value="">Motivo de la salida</option>
            {reasons.map((r) => (
              <option key={r}>{r}</option>
            ))}
          </select>
          <label>
            Cantidad {item?.unit}
            <Input
              type="number"
              step="0.001"
              min="0.001"
              max={item?.current_stock}
              required
              value={qty}
              onChange={(e) => setQty(e.target.value)}
            />
          </label>
          <Input placeholder="Nota opcional" name="note" maxLength={150} />
          {item && (
            <p>
              {item.cost > 0 && item.purchase_category
                ? "Valor de la salida · " + money(Number(qty) * item.cost)
                : "Completa el costo y la categoría del insumo."}
            </p>
          )}
          <p className="text-xs">
            Solo para cantidades que todavía no se descontaron en un pedido. No
            genera otro gasto de caja.
          </p>
          <Button disabled={busy || !item?.cost || !item.purchase_category}>
            Registrar salida
          </Button>
        </form>
      )}
      {tab === "Historial" && (
        <div className="space-y-3 text-sm">
          <form
            action="/admin/inventario"
            className="flex flex-wrap items-end gap-2"
          >
            <input type="hidden" name="vista" value="historial" />
            <label>
              Buscar conteos por fecha
              <Input
                type="date"
                max={day}
                name="fechaConteo"
                defaultValue={historyDate}
              />
            </label>
            <Button>Consultar</Button>
            {historyDate && (
              <Button asChild variant="outline">
                <a href="/admin/inventario?vista=historial">Ver recientes</a>
              </Button>
            )}
          </form>
          <h2 className="font-semibold">
            {historyDate ? "Conteos del " + historyDate : "Últimos 12 conteos"}
          </h2>
          {!history.length && <p>Sin conteos confirmados.</p>}
          {history.map((t) => (
            <Correction
              key={t.key + ":" + t.value.corrections?.length}
              take={t}
            />
          ))}
          <h2 className="font-semibold">Últimas 30 salidas por motivo</h2>
          {!losses.length && <p>Sin mermas ni consumos registrados.</p>}
          {losses.map((l) => (
            <p className="border-b py-2" key={l.id}>
              {new Date(l.created_at).toLocaleDateString("es-CO", {
                timeZone: "America/Bogota",
              })}{" "}
              · {l.item?.name} · {l.quantity} {l.item?.unit} · {l.loss_reason} ·{" "}
              {money(l.loss_value)}
            </p>
          ))}
        </div>
      )}
    </>
  );
}

type Breakdown = {
  entries: Record<string, string>;
  loose: string;
  revision: string;
};
type Draft = Record<
  string,
  { raw: string; version: string; split?: Breakdown }
>;
function Count({
  items,
  day,
  phase,
  userId,
}: {
  items: ItemRow[];
  day: string;
  phase: string;
  userId: string;
}) {
  const router = useRouter();
  const key = "tetsu:count:" + userId + ":" + day + ":" + phase;
  const [initial] = useState(() => {
    try {
      return {
        draft: JSON.parse(localStorage.getItem(key) || "{}") as Draft,
        local: true,
      };
    } catch {
      return { draft: {}, local: false };
    }
  });
  const [draft, setDraft] = useState<Draft>(initial.draft ?? {});
  const [local, setLocal] = useState(initial.local);
  const [focus, setFocus] = useState("");
  const [query, setQuery] = useState("");
  const [zone, setZone] = useState("");
  const [group, setGroup] = useState("");
  const [pending, setPending] = useState(false);
  const [busy, start] = useTransition();

  function change(i: ItemRow, raw: string, split?: Breakdown) {
    setFocus(i.id);
    const next = { ...draft, [i.id]: { raw, version: i.updated_at, split } };
    setDraft(next);
    try {
      localStorage.setItem(key, JSON.stringify(next));
    } catch {
      setLocal(false);
    }
  }
  const current = (i: ItemRow) =>
    draft[i.id]?.version === i.updated_at &&
    (!draft[i.id]?.split ||
      draft[i.id].split?.revision === i.profile?.revision);
  const count = (i: ItemRow) =>
    current(i) ? readCount(draft[i.id]?.raw) : null;
  const done = items.filter((i) => count(i) !== null);
  const invalid = done.filter(
    (i) =>
      !i.purchase_category ||
      (foodCategories.has(i.purchase_category) && !i.cost && count(i)! > 0),
  );
  const sum = done.reduce(
    (s, i) =>
      s +
      (foodCategories.has(i.purchase_category ?? "") ? count(i)! * i.cost : 0),
    0,
  );
  const changed = done.filter((i) => count(i) !== Number(i.current_stock));
  const visible = items.filter(
    (i) =>
      (!pending || focus === i.id || count(i) === null) &&
      (!zone || zone === (i.storage_zone || "Sin zona")) &&
      (!group || group === categoryLabel(i.purchase_category)) &&
      i.name.toLowerCase().includes(query.toLowerCase()),
  );
  return (
    <>
      <p className="text-sm">
        {phase === "opening"
          ? "Cuenta antes de registrar compras o preparar pedidos."
          : "Cuenta después de la última compra y del último pedido."}{" "}
        {local
          ? "Borrador automático en este dispositivo."
          : "No hay guardado local disponible."}
      </p>
      <div className="flex flex-wrap items-center gap-2">
        <Input
          className="max-w-52"
          placeholder="Buscar insumo"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
        />
        <select
          className={select}
          aria-label="Categoría"
          value={group}
          onChange={(e) => setGroup(e.target.value)}
        >
          <option value="">Todas las categorías</option>
          {[
            ...new Set(items.map((i) => categoryLabel(i.purchase_category))),
          ].map((g) => (
            <option key={g}>{g}</option>
          ))}
        </select>
        <select
          className={select}
          aria-label="Zona"
          value={zone}
          onChange={(e) => setZone(e.target.value)}
        >
          <option value="">Todas las zonas</option>
          {[...new Set(items.map((i) => i.storage_zone || "Sin zona"))].map(
            (g) => (
              <option key={g}>{g}</option>
            ),
          )}
        </select>
        <label className="text-sm">
          <input
            type="checkbox"
            checked={pending}
            onChange={(e) => setPending(e.target.checked)}
          />{" "}
          Solo pendientes
        </label>
      </div>
      <div className="sticky top-14 z-10 rounded-xl border bg-background p-3 text-sm md:top-0">
        <strong>
          {done.length} / {items.length} contados
        </strong>{" "}
        · {phase === "quick" ? "Alimentos contados" : "Alimentos"} {money(sum)}{" "}
        · {changed.length} diferencias
        <progress
          className="block w-full accent-orange-600"
          max={items.length || 1}
          value={done.length}
        />
      </div>
      {visible.map((i) => {
        const n = count(i);
        const packs = i.profile?.packs ?? [];
        const split = current(i) ? draft[i.id]?.split : undefined;
        const entries = split?.entries ?? {};
        const loose = split?.loose ?? (current(i) ? draft[i.id].raw : "");
        const update = (values: Record<string, string>, single: string) => {
          const total = packedCount(values, single, packs);
          change(i, total == null ? "" : String(total), {
            entries: values,
            loose: single,
            revision: i.profile!.revision!,
          });
        };
        const diff =
          n == null ? null : Math.round((n - i.current_stock) * 1000) / 1000;
        return (
          <div
            className="flex flex-wrap items-center justify-between gap-2 border-b pb-3"
            key={i.id}
          >
            <div>
              <strong>{i.name}</strong>
              <p className="text-xs text-muted-foreground">
                Sistema · {i.current_stock} {i.unit}
              </p>
              {diff === null ? (
                <Badge variant="secondary">
                  {draft[i.id] && !current(i) ? "Volver a contar" : "Pendiente"}
                </Badge>
              ) : (
                <span
                  className={
                    diff === 0
                      ? "text-emerald-700"
                      : "text-orange-800 dark:text-orange-300"
                  }
                >
                  {diff === 0
                    ? "Cuadra"
                    : (diff < 0 ? "Faltan " : "Sobran ") +
                      Math.abs(diff) +
                      " " +
                      i.unit +
                      " · " +
                      money(Math.abs(diff) * i.cost)}
                </span>
              )}
            </div>
            {packs.length ? (
              <fieldset
                disabled={busy}
                className="grid w-full gap-2 rounded-xl bg-muted/40 p-3 text-xs sm:grid-cols-2"
              >
                {packs.map((p) => (
                  <label key={p.id}>
                    {packLabel(p, i.unit)} · cerrados
                    <Input
                      inputMode="numeric"
                      placeholder="0"
                      value={entries[p.id] ?? ""}
                      onFocus={() => setFocus(i.id)}
                      onBlur={() => setFocus("")}
                      onChange={(e) =>
                        update({ ...entries, [p.id]: e.target.value }, loose)
                      }
                    />
                  </label>
                ))}
                <label>
                  Sueltos ({i.unit})
                  <Input
                    inputMode="decimal"
                    placeholder="0"
                    value={loose}
                    onFocus={() => setFocus(i.id)}
                    onBlur={() => setFocus("")}
                    onChange={(e) => update(entries, e.target.value)}
                  />
                </label>
                <strong className="self-center text-sm">
                  {n == null
                    ? split && (loose || Object.values(entries).some(Boolean))
                      ? "Revisa las cantidades. Los paquetes deben ser enteros."
                      : "Indica 0 si no quedan existencias."
                    : "Total · " + n + " " + i.unit}
                </strong>
              </fieldset>
            ) : (
              <div className="flex items-center gap-2">
                <Button
                  variant="outline"
                  disabled={busy || !n}
                  aria-label={"Restar " + i.name}
                  onClick={() =>
                    change(
                      i,
                      String(
                        Math.max(0, Math.round(((n ?? 0) - 1) * 1000) / 1000),
                      ),
                    )
                  }
                >
                  −
                </Button>
                <Input
                  aria-label={"Cantidad " + i.name}
                  className="w-28 text-center"
                  inputMode="decimal"
                  disabled={busy}
                  placeholder={i.unit}
                  onFocus={() => setFocus(i.id)}
                  onBlur={() => setFocus("")}
                  value={
                    draft[i.id]?.version === i.updated_at ? draft[i.id].raw : ""
                  }
                  onChange={(e) => change(i, e.target.value)}
                />
                <Button
                  variant="outline"
                  disabled={busy}
                  aria-label={"Sumar " + i.name}
                  onClick={() =>
                    change(i, String(Math.round(((n ?? 0) + 1) * 1000) / 1000))
                  }
                >
                  +
                </Button>
              </div>
            )}
          </div>
        );
      })}
      {pending && (
        <Button variant="outline" onClick={() => setFocus("")}>
          Actualizar pendientes
        </Button>
      )}
      {invalid.length > 0 && (
        <p role="alert">
          Completa costo o categoría · {invalid.map((i) => i.name).join(", ")}
        </p>
      )}
      <Button
        disabled={
          busy ||
          !!invalid.length ||
          !items.length ||
          done.length !== items.length
        }
        onClick={() => {
          if (
            !confirm(
              "¿Confirmar " +
                items.length +
                " conteos y ajustar " +
                changed.length +
                " diferencias? " +
                (phase === "quick"
                  ? "El resto quedará como teórico. El cierre será parcial."
                  : "Valor de alimentos " + money(sum) + "."),
            )
          )
            return;
          start(async () => {
            const result = await closeCount({
              day,
              phase,
              lines: Object.fromEntries(
                items.map((i) => [
                  i.id,
                  {
                    quantity: count(i),
                    expected: Number(i.current_stock),
                    version: i.updated_at,
                    pack_revision: draft[i.id]?.split?.revision,
                  },
                ]),
              ),
            });
            if (result.error) {
              toast.error(result.error);
              router.refresh();
              return;
            }
            try {
              localStorage.removeItem(key);
            } catch {}
            toast.success("Conteo confirmado");
            router.refresh();
          });
        }}
      >
        {busy ? "Guardando…" : "Confirmar conteo"}
      </Button>
    </>
  );
}

function Correction({ take }: { take: Take }) {
  const { key, value } = take;
  const [open, toggle] = useState(false);
  const [query, search] = useState("");
  const [id, choose] = useState("");
  const [raw, edit] = useState("");
  const [reason, explain] = useState("");
  const [busy, start] = useTransition();
  const [preview, show] =
    useState<Awaited<ReturnType<typeof correctCount>>["preview"]>();
  const router = useRouter();
  const line = value.lines.find((l) => l.id === id);
  const quantity = readCount(raw);
  const audit = value.corrections ?? [];
  const label = key.endsWith("quick")
    ? "Cierre rápido"
    : key.endsWith("opening")
      ? "Apertura física"
      : "Cierre completo";
  function save() {
    if (!line || quantity === null) return;
    start(async () => {
      try {
        const res = await correctCount({
          key,
          item: id,
          quantity,
          reason,
          token: preview?.token,
        });
        if (res.saved) {
          toast.success("Corrección guardada");
          toggle(false);
          router.refresh();
        } else if (res.error) toast.error(res.error);
        show(res.preview);
      } catch {
        show(undefined);
        toast.error("Actualiza el historial para verificar si se guardó.");
      }
    });
  }
  return (
    <section className="space-y-3 rounded-xl border bg-card p-4">
      <div className="flex flex-wrap items-center gap-3">
        <strong>
          {key.split(":")[1]} · {label}
        </strong>
        <Badge variant="secondary">
          {audit.length ? "Corregido" : "Confirmado"}
        </Badge>
        <span>
          {value.food == null ? "Valor pendiente" : money(value.food)}
        </span>
        <Button
          size="sm"
          className="ml-auto"
          disabled={busy}
          onClick={() => {
            toggle(!open);
            choose("");
            show(undefined);
            search("");
          }}
        >
          {open ? "Cerrar" : "Ver y corregir"}
        </Button>
      </div>
      {open && (
        <>
          {audit.map((a, n) => (
            <p key={n} className="rounded-lg bg-muted p-2">
              {value.lines.find((l) => l.id === a.item)?.name} · {a.before} →{" "}
              {a.after} · {a.reason} ·{" "}
              {new Date(a.at).toLocaleString("es-CO", {
                timeZone: "America/Bogota",
              })}{" "}
              · Usuario {a.actor.slice(0, 8)}
            </p>
          ))}
          {line ? (
            <fieldset disabled={busy} className="space-y-3">
              <strong>
                {line.name} · Registrado {line.counted} {line.unit}
              </strong>
              <div className="grid gap-2 md:grid-cols-2">
                <label>
                  Cantidad correcta en {line.unit}
                  <Input
                    inputMode="decimal"
                    value={raw}
                    onChange={(e) => {
                      edit(e.target.value);
                      show(undefined);
                    }}
                  />
                </label>
                <label>
                  Motivo
                  <Input
                    maxLength={200}
                    placeholder="Ej. Faltó contar un paquete"
                    value={reason}
                    onChange={(e) => {
                      explain(e.target.value);
                      show(undefined);
                    }}
                  />
                </label>
              </div>
              {preview && (
                <div className="space-y-1 rounded-xl bg-orange-500/10 p-3">
                  <p>
                    Conteo · {preview.before} → {preview.after} {line.unit}
                  </p>
                  <strong>
                    Existencia actual · {preview.stock} → {preview.next}{" "}
                    {line.unit}
                  </strong>
                  <p>
                    Alimentos y bebidas ·{" "}
                    {preview.oldFood === null
                      ? "Pendiente"
                      : money(preview.oldFood)}{" "}
                    →{" "}
                    {preview.food === null ? "Pendiente" : money(preview.food)}
                  </p>
                  <p>
                    {preview.affected} conteo(s) afectados.{" "}
                    {preview.stop
                      ? "Se conserva el saldo por " +
                        (preview.stop === "manual"
                          ? "un ajuste manual posterior."
                          : "el conteo físico del " +
                            preview.stop.split(":")[1] +
                            ".")
                      : "Solo se aplica la diferencia a las existencias."}
                  </p>
                </div>
              )}
              <div className="flex flex-wrap gap-2">
                <Button
                  disabled={
                    quantity === null ||
                    quantity === line.counted ||
                    reason.trim().length < 3
                  }
                  onClick={save}
                >
                  {busy
                    ? "Procesando…"
                    : preview
                      ? "Confirmar corrección"
                      : "Revisar impacto"}
                </Button>
                <Button
                  variant="outline"
                  onClick={() => {
                    choose("");
                    show(undefined);
                  }}
                >
                  Cancelar
                </Button>
              </div>
            </fieldset>
          ) : (
            <>
              <Input
                placeholder="Buscar insumo"
                aria-label="Buscar insumo"
                value={query}
                onChange={(e) => search(e.target.value)}
              />
              <div className="max-h-80 overflow-auto">
                {value.lines
                  .filter((l) =>
                    l.name.toLowerCase().includes(query.trim().toLowerCase()),
                  )
                  .map((l) => (
                    <div
                      key={l.id}
                      className="flex flex-wrap items-center gap-2 border-b py-2"
                    >
                      <span>
                        {l.name} · {l.counted} {l.unit}
                      </span>
                      {l.physical === false ? (
                        <small>
                          Teórico · corrige el conteo físico anterior
                        </small>
                      ) : (
                        <>
                          <small>
                            Diferencia {l.difference} (
                            {money(l.difference * l.cost)})
                          </small>
                          <Button
                            size="sm"
                            variant="outline"
                            className="ml-auto"
                            onClick={() => {
                              choose(l.id);
                              edit(String(l.counted));
                              explain("");
                            }}
                          >
                            Corregir
                          </Button>
                        </>
                      )}
                    </div>
                  ))}
              </div>
            </>
          )}
        </>
      )}
    </section>
  );
}
