"use client";

import { useState } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { DeliveryPointMap, deliveryMapConfigured } from "@/components/delivery-point-map";
import { saveDeliveryZone, saveRatePlan, setDynamicPricing } from "@/features/delivery/pricing-actions";
import type { RatePlan } from "@/features/delivery/pricing";

type KitchenRate = Partial<RatePlan> & {
  kitchen_name?: string;
  kitchen_city?: string;
  kitchen_department?: string;
  kitchen_latitude?: number;
  kitchen_longitude?: number;
};

type ConfiguredZone = {
  id: string; name: string; mode: string; amount: number; latitude: number | null;
  longitude: number | null; radius_meters: number | null; active: boolean;
};

const planFields = [
  { key: "base_fee", label: "Tarifa mínima (COP)", min: 1 },
  { key: "included_meters", label: "Distancia incluida (m)", min: 0 },
  { key: "step_meters", label: "Intervalo (m)", min: 1 },
  { key: "step_fee", label: "Valor por intervalo (COP)", min: 0 },
  { key: "maximum_meters", label: "Cobertura automática (m)", min: 1 },
  { key: "rounding_step", label: "Redondear hacia arriba al múltiplo de (COP)", min: 1 },
  { key: "quote_minutes", label: "Vigencia (minutos)", min: 1 },
] as const;

const zoneModes = {
  NORMAL: "Por distancia",
  SURCHARGE: "Con recargo",
  FIXED: "Tarifa fija",
  MANUAL: "A convenir",
  BLOCKED: "Bloqueado",
};
const weekdays = ["Dom", "Lun", "Mar", "Mié", "Jue", "Vie", "Sáb"];
const selectClass = "h-9 w-full rounded-md border bg-background px-3 text-sm";

function numberFrom(form: FormData, key: string) {
  const value = String(form.get(key) ?? "").trim();
  return value ? Number(value) : null;
}

function timeLabel(minutes: number) {
  return `${String(Math.floor(minutes / 60)).padStart(2, "0")}:${String(minutes % 60).padStart(2, "0")}`;
}

function toMinutes(value: string) {
  const [hours, minutes] = value.split(":").map(Number);
  return hours * 60 + minutes;
}

function Field({ label, ...props }: React.ComponentProps<typeof Input> & { label: string }) {
  return <Label className="grid gap-2">{label}<Input {...props} /></Label>;
}

async function notify(operation: () => Promise<{ error?: string }>, success: string) {
  try {
    const result = await operation();
    if (result.error) toast.error(result.error);
    else toast.success(success);
  } catch {
    toast.error("Ocurrió un error al guardar. Intenta de nuevo.");
  }
}

function ZoneForm({ zone }: { zone?: ConfiguredZone }) {
  const [mode, setMode] = useState(zone?.mode ?? "NORMAL");
  const [saving, setSaving] = useState(false);
  return (
    <form className="space-y-4 rounded-xl border bg-card p-4" onSubmit={async (event) => {
      event.preventDefault();
      const values = new FormData(event.currentTarget);
      setSaving(true);
      await notify(() => saveDeliveryZone({
        id: zone?.id, name: values.get("name"), mode,
        amount: numberFrom(values, "amount") ?? 0,
        latitude: numberFrom(values, "latitude"), longitude: numberFrom(values, "longitude"),
        radius_meters: numberFrom(values, "radius"), active: values.has("active"),
      }), "Barrio guardado.");
      setSaving(false);
    }}>
      <h3 className="font-semibold">{zone?.name ?? "Nuevo barrio"}</h3>
      <div className="grid gap-3 sm:grid-cols-3">
        <Field label="Barrio" name="name" defaultValue={zone?.name} required maxLength={100} />
        <Label className="grid gap-2">Modalidad
          <select value={mode} onChange={(event) => setMode(event.target.value)} className={selectClass}>
            {Object.entries(zoneModes).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
          </select>
        </Label>
        {(mode === "FIXED" || mode === "SURCHARGE") && (
          <Field label="Valor (COP)" name="amount" type="number" min={mode === "FIXED" ? 1 : 0} defaultValue={zone?.amount} required />
        )}
        <Field label="Latitud del centro" name="latitude" type="number" step="any" min={-90} max={90} defaultValue={zone?.latitude ?? undefined} />
        <Field label="Longitud del centro" name="longitude" type="number" step="any" min={-180} max={180} defaultValue={zone?.longitude ?? undefined} />
        <Field label="Radio de cobertura (m)" name="radius" type="number" min={1} max={20000} defaultValue={zone?.radius_meters ?? undefined} />
      </div>
      <div className="flex flex-wrap justify-between gap-3">
        <Label className="flex items-center gap-2"><input name="active" type="checkbox" defaultChecked={zone?.active ?? true} /> Barrio activo</Label>
        <Button type="submit" variant="outline" disabled={saving}>Guardar barrio</Button>
      </div>
    </form>
  );
}

export function DeliveryPricingSettings({ plan, zones, moduleEnabled, dynamicEnabled }: {
  plan: KitchenRate | null;
  zones: ConfiguredZone[];
  moduleEnabled: boolean;
  dynamicEnabled: boolean;
}) {
  const [rules, setRules] = useState((plan?.time_rules ?? []).map((rule, index) => ({ id: index, ...rule })));
  const [nextId, setNextId] = useState(rules.length);
  const [saving, setSaving] = useState(false);
  const [toggleBusy, setToggleBusy] = useState(false);
  const [showMap, setShowMap] = useState(false);
  const [latitude, setLatitude] = useState(String(plan?.kitchen_latitude ?? ""));
  const [longitude, setLongitude] = useState(String(plan?.kitchen_longitude ?? ""));
  return (
    <div className="space-y-6">
      <section className="flex flex-wrap items-center justify-between gap-4 rounded-xl border bg-card p-4">
        <div>
          <h2 className="font-semibold">Cotización en el checkout</h2>
          <p className="text-sm text-muted-foreground">
            {dynamicEnabled && moduleEnabled ? "Activa" : moduleEnabled ? "Desactivada" : "Activa el módulo de domicilios para habilitarla."}
          </p>
        </div>
        <Button type="button" variant="outline" disabled={toggleBusy || (!dynamicEnabled && (!plan || !moduleEnabled))} onClick={async () => {
          setToggleBusy(true);
          await notify(() => setDynamicPricing(!dynamicEnabled), "Configuración guardada.");
          setToggleBusy(false);
        }}>{dynamicEnabled ? "Desactivar cotización" : "Activar cotización"}</Button>
      </section>

      <form className="space-y-5 rounded-xl border bg-card p-4" onSubmit={async (event) => {
        event.preventDefault();
        const values = new FormData(event.currentTarget);
        const parameters = Object.fromEntries(planFields.map(({ key }) => [key, numberFrom(values, key)]));
        setSaving(true);
        await notify(() => saveRatePlan({
          ...parameters,
          kitchen_name: values.get("kitchen_name"),
          kitchen_city: values.get("kitchen_city"),
          kitchen_department: values.get("kitchen_department"),
          kitchen_latitude: numberFrom(values, "kitchen_latitude"),
          kitchen_longitude: numberFrom(values, "kitchen_longitude"),
          time_rules: rules.map(({ id, days, active }) => ({
            days,
            active,
            start: toMinutes(String(values.get(`${id}:start`))),
            end: toMinutes(String(values.get(`${id}:end`))),
            surcharge: numberFrom(values, `${id}:surcharge`),
            priority: numberFrom(values, `${id}:priority`),
          })),
        }), "Plan actualizado.");
        setSaving(false);
      }}>
        <div>
          <h2 className="font-semibold">Origen del reparto</h2>
          <p className="text-sm text-muted-foreground">Usa las coordenadas confirmadas de la cocina.</p>
        </div>
        <div className="grid gap-3 sm:grid-cols-3">
          <Field label="Cocina" name="kitchen_name" defaultValue={plan?.kitchen_name} required />
          <Field label="Ciudad" name="kitchen_city" defaultValue={plan?.kitchen_city} required />
          <Field label="Departamento" name="kitchen_department" defaultValue={plan?.kitchen_department} required />
          <Field label="Latitud" name="kitchen_latitude" type="number" step="any" min={-90} max={90}
            value={latitude} onChange={(event) => setLatitude(event.target.value)} required />
          <Field label="Longitud" name="kitchen_longitude" type="number" step="any" min={-180} max={180}
            value={longitude} onChange={(event) => setLongitude(event.target.value)} required />
          {deliveryMapConfigured && (
            <Button type="button" variant="outline" className="self-end justify-self-start" onClick={() => setShowMap(!showMap)}>
              {showMap ? "Cerrar mapa" : "Elegir cocina en mapa"}
            </Button>
          )}
        </div>
        {showMap && deliveryMapConfigured && (
          <DeliveryPointMap point={latitude && longitude ? { latitude: Number(latitude), longitude: Number(longitude) } : undefined}
            onChange={(point) => {
              setLatitude(String(point.latitude));
              setLongitude(String(point.longitude));
            }}
          />
        )}
        <h2 className="font-semibold">Tarifa por distancia</h2>
        <div className="grid gap-3 sm:grid-cols-3">
          {planFields.map(({ key, label, min }) => (
            <Field key={key} label={label} name={key} type="number" min={min} defaultValue={plan?.[key]} required />
          ))}
        </div>
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="font-semibold">Recargos por horario de Bogotá</h2>
          <Button type="button" variant="outline" disabled={rules.length >= 24} onClick={() => {
            setRules([...rules, { id: nextId, start: 0, end: 60, days: [0, 1, 2, 3, 4, 5, 6], surcharge: 0, priority: 0, active: true }]);
            setNextId(nextId + 1);
          }}>Añadir franja</Button>
        </div>
        {rules.map((rule) => (
          <fieldset key={rule.id} className="space-y-3 rounded-lg border p-3">
            <legend className="px-1 text-sm font-medium">Franja</legend>
            <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
              <Field label="Desde" type="time" name={`${rule.id}:start`} defaultValue={timeLabel(rule.start)} required />
              <Field label="Hasta" type="time" name={`${rule.id}:end`} defaultValue={timeLabel(rule.end)} required />
              <Field label="Recargo (COP)" type="number" min={0} name={`${rule.id}:surcharge`} defaultValue={rule.surcharge} required />
              <Field label="Prioridad" type="number" min={0} max={100} name={`${rule.id}:priority`} defaultValue={rule.priority} required />
            </div>
            <div className="flex flex-wrap items-center gap-3">
              {weekdays.map((label, day) => (
                <Label key={label} className="gap-1">
                  <input type="checkbox" checked={rule.days.includes(day)} onChange={(event) => {
                    const checked = event.target.checked;
                    setRules((previous) => previous.map((row) => row.id !== rule.id ? row : {
                      ...row, days: checked ? [...row.days, day] : row.days.filter((value) => value !== day),
                    }));
                  }} />{label}
                </Label>
              ))}
              <Label className="gap-1">
                <input type="checkbox" checked={rule.active} onChange={(event) => {
                  const active = event.target.checked;
                  setRules((previous) => previous.map((row) => row.id === rule.id ? { ...row, active } : row));
                }} /> Activa
              </Label>
            </div>
            <Button type="button" variant="ghost" onClick={() => setRules(rules.filter((row) => row.id !== rule.id))}>Quitar franja</Button>
          </fieldset>
        ))}
        <Button type="submit" disabled={saving}>Guardar plan de tarifas</Button>
      </form>
      <section className="space-y-3">
        <h2 className="font-semibold">Barrios y cobertura</h2>
        <p className="text-sm text-muted-foreground">Usa un centro verificado y un radio medido para habilitar la cotización automática.</p>
        <ZoneForm key={zones.length} />
        {zones.map((zone) => <ZoneForm key={zone.id} zone={zone} />)}
      </section>
    </div>
  );
}
