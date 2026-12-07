"use client";

import { useState, type FormEvent, type ReactNode } from "react";
import { KeyRound, Pencil, Radio, Search, UserRoundPlus, Users } from "lucide-react";
import { toast } from "sonner";
import { createCourierAccount, saveCourier, setDriverDispatch } from "@/features/couriers/actions";
import type { Courier } from "@/features/couriers/types";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Badge } from "@/components/ui/badge";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog";

type Editor = { mode: "edit" | "account"; row?: Courier };

export function CourierDirectory({ couriers, inTransit, pendingCounts, canEdit, dispatchEnabled, pricing }: {
  couriers: Courier[];
  inTransit: Record<string, number>;
  pendingCounts: Record<string, number> | null;
  canEdit: boolean;
  dispatchEnabled?: boolean;
  pricing?: ReactNode;
}) {
  const [updating, setUpdating] = useState(false);
  const [query, setQuery] = useState("");
  const [editor, setEditor] = useState<Editor | null>(null);
  const filter = query.trim().toLocaleLowerCase("es");
  const visible = couriers.filter(({ name, phone }) => name.toLocaleLowerCase("es").includes(filter) || phone.includes(filter));
  const appSupported = dispatchEnabled !== undefined;

  async function toggleDispatch() {
    setUpdating(true);
    try {
      const result = await setDriverDispatch(!dispatchEnabled);
      if (result.error) toast.error(result.error);
      else toast.success(dispatchEnabled ? "Ofertas pausadas" : "Ofertas habilitadas");
    } catch {
      toast.error("No se pudo cambiar el estado de las ofertas.");
    } finally {
      setUpdating(false);
    }
  }

  return (
    <section className="grid gap-4">
      {appSupported && (
        <div className="flex flex-wrap items-center gap-3 rounded-2xl border bg-card p-4">
          <span className="rounded-xl bg-primary/10 p-2.5 text-primary"><Radio className="size-5" aria-hidden /></span>
          <div className="min-w-36 flex-1">
            <p className="font-semibold">Ofertas en la app</p>
            <p className="text-sm text-muted-foreground">{dispatchEnabled ? "Los disponibles pueden aceptar pedidos." : "El tablero sigue disponible para asignar pedidos."}</p>
          </div>
          <Badge variant={dispatchEnabled ? "secondary" : "outline"}>{dispatchEnabled ? "Habilitadas" : "Pausadas"}</Badge>
          {canEdit && (
            <Button size="sm" variant="outline" disabled={updating} onClick={() => void toggleDispatch()}>
              {dispatchEnabled ? "Pausar ofertas" : "Habilitar ofertas"}
            </Button>
          )}
        </div>
      )}

      <div className="overflow-hidden rounded-2xl border bg-card shadow-sm">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b px-4 py-4 sm:px-5">
          <div>
            <h2 className="text-lg font-semibold tracking-tight">Equipo de reparto</h2>
            <p className="text-sm text-muted-foreground">{couriers.length} {couriers.length === 1 ? "domiciliario registrado" : "domiciliarios registrados"}</p>
          </div>
          {canEdit && <div className="flex flex-wrap gap-2">
            {pricing && (
              <Dialog>
                <DialogTrigger asChild><Button variant="outline">Tarifas y cobertura</Button></DialogTrigger>
                <DialogContent className="sm:max-w-4xl" bodyClassName="p-5">
                  <DialogHeader>
                    <DialogTitle>Tarifas y cobertura</DialogTitle>
                    <DialogDescription>Configura los valores y las zonas de entrega.</DialogDescription>
                  </DialogHeader>
                  {pricing}
                </DialogContent>
              </Dialog>
            )}
            <Button onClick={() => setEditor({ mode: "account" })}><UserRoundPlus className="size-4" /> Registrar domiciliario</Button>
          </div>}
        </div>
        {couriers.length > 0 && (
          <div className="px-4 py-3 sm:px-5">
            <div className="relative sm:max-w-xs">
              <Search aria-hidden className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted-foreground" />
              <Input aria-label="Buscar por nombre o teléfono" placeholder="Buscar por nombre o teléfono" className="pl-9" value={query} onChange={(event) => setQuery(event.target.value)} />
            </div>
          </div>
        )}
        {visible.length === 0 && (
          <div className="grid justify-items-center gap-2 border-t px-5 py-10 text-center">
            <Users aria-hidden className="size-7 text-muted-foreground" />
            <p className="font-medium">{filter ? "No hay coincidencias" : "Aún no hay domiciliarios registrados"}</p>
          </div>
        )}
        <ul className="divide-y border-t empty:hidden">
          {visible.map((row) => (
            <li key={row.id} className="grid gap-3 px-4 py-4 sm:grid-cols-[minmax(0,1fr)_auto] sm:items-center sm:px-5">
              <div className="flex min-w-0 items-start gap-3">
                <span aria-hidden className="grid size-10 shrink-0 place-items-center rounded-xl bg-muted font-semibold text-foreground">
                  {row.name.split(/\s+/).slice(0, 2).map((word) => word[0]).join("").toLocaleUpperCase("es")}
                </span>
                <div className="min-w-0">
                  <p className="break-words font-semibold">{row.name}</p>
                  {row.phone && <p className="text-sm text-muted-foreground">{row.phone}</p>}
                  <div className="mt-2 flex flex-wrap items-center gap-1.5">
                    <Badge variant={row.active ? "secondary" : "outline"}>{row.active ? "Activo" : "Inactivo"}</Badge>
                    {appSupported && <Badge variant="outline">
                      {row.auth_user_id ? (row.active && row.available ? "Disponible en app" : "Cuenta vinculada") : "Sin cuenta de app"}
                    </Badge>}
                    {Boolean(inTransit[row.id]) && <Badge variant="outline">{inTransit[row.id]} en camino</Badge>}
                    <Badge variant="outline">{pendingCounts ? pendingCounts[row.id] ?? 0 : "—"} por liquidar</Badge>
                  </div>
                </div>
              </div>
              {canEdit && <div className="flex flex-wrap gap-2 sm:justify-end">
                {appSupported && row.active && !row.auth_user_id && (
                  <Button size="sm" variant="outline" onClick={() => setEditor({ mode: "account", row })}><KeyRound className="size-4" /> Crear cuenta</Button>
                )}
                <Button size="sm" variant="ghost" onClick={() => setEditor({ mode: "edit", row })} aria-label={`Editar a ${row.name}`}><Pencil className="size-4" /> Editar</Button>
              </div>}
            </li>
          ))}
        </ul>
      </div>

      <Dialog open={editor !== null} onOpenChange={(open) => { if (!open) setEditor(null); }}>
        {editor && (
          <DialogContent className="sm:max-w-md" bodyClassName="p-5">
            <DialogHeader>
              <DialogTitle>{editor.row ? (editor.mode === "account" ? "Crear cuenta de la app" : "Editar domiciliario") : "Registrar domiciliario"}</DialogTitle>
              <DialogDescription>{editor.mode === "account"
                ? (editor.row ? `Acceso de reparto para ${editor.row.name}` : "Registra al domiciliario y crea su acceso a la app.")
                : "Datos del directorio de reparto."}</DialogDescription>
            </DialogHeader>
            {editor.mode === "account"
              ? <AccountForm row={editor.row} onSaved={() => setEditor(null)}
                  onDirectoryOnly={editor.row ? undefined : () => setEditor({ mode: "edit" })} />
              : <CourierForm row={editor.row} appSupported={appSupported} onSaved={() => setEditor(null)} />}
          </DialogContent>
        )}
      </Dialog>
    </section>
  );
}

function AccountForm({ row, onSaved, onDirectoryOnly }: { row?: Courier; onSaved: () => void; onDirectoryOnly?: () => void }) {
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (saving) return;
    const fields = new FormData(event.currentTarget);
    const password = fields.get("password");
    if (password !== fields.get("confirm")) {
      setError("Las contraseñas deben coincidir.");
      return;
    }
    setSaving(true);
    setError("");
    try {
      const result = await createCourierAccount({
        ...(row ? { courierId: row.id } : { registration: { name: fields.get("name"), phone: fields.get("phone") } }),
        email: String(fields.get("email") ?? "").trim(), password,
      });
      if (result.error) return setError(result.error);
      toast.success("Cuenta de reparto creada y vinculada");
      onSaved();
    } catch {
      setError("No se pudo confirmar el alta. Actualiza el directorio antes de volver a intentar.");
    } finally {
      setSaving(false);
    }
  }

  return (
    <form onSubmit={submit} className="grid gap-4">
      {!row && <div className="grid gap-3 sm:grid-cols-2">
        <label className="grid gap-1.5 font-medium">Nombre<Input name="name" required maxLength={80} /></label>
        <label className="grid gap-1.5 font-medium">Teléfono<Input name="phone" type="tel" maxLength={35} /></label>
      </div>}
      <label className="grid gap-1.5 font-medium">Correo<Input name="email" type="email" autoComplete="off" required maxLength={254} /></label>
      <label className="grid gap-1.5 font-medium">Contraseña inicial<Input name="password" type="password" autoComplete="new-password" required minLength={10} maxLength={72} /></label>
      <label className="grid gap-1.5 font-medium">Confirmar contraseña<Input name="confirm" type="password" autoComplete="new-password" required minLength={10} maxLength={72} /></label>
      <p className="text-sm text-muted-foreground">Comparte los datos de acceso con el domiciliario por un canal privado.</p>
      {error && <p role="alert" className="text-sm font-medium text-destructive">{error}</p>}
      <Button disabled={saving}>{saving ? "Creando cuenta…" : row ? "Crear y vincular cuenta" : "Registrar y crear cuenta"}</Button>
      {onDirectoryOnly && <Button type="button" variant="ghost" disabled={saving} onClick={onDirectoryOnly}>Registrar sin acceso a la app</Button>}
    </form>
  );
}

function CourierForm({ row, appSupported, onSaved }: { row?: Courier; appSupported: boolean; onSaved: () => void }) {
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (saving) return;
    const fields = new FormData(event.currentTarget);
    const accountId = String(fields.get("authUserId") ?? "").trim();
    setSaving(true);
    setError("");
    try {
      const result = await saveCourier({
        id: row?.id, name: fields.get("name"), phone: fields.get("phone"), active: fields.has("active"),
        authUserId: appSupported && accountId !== (row?.auth_user_id ?? "") ? accountId : undefined,
        expectedAuthUserId: row?.auth_user_id ?? null,
      });
      if (result.error) return setError(result.error);
      toast.success(row ? "Domiciliario actualizado" : "Domiciliario registrado");
      onSaved();
    } catch {
      setError("No se pudo guardar al domiciliario.");
    } finally {
      setSaving(false);
    }
  }

  return (
    <form onSubmit={submit} className="grid gap-4">
      <label className="grid gap-1.5 font-medium">Nombre<Input name="name" defaultValue={row?.name} required maxLength={80} /></label>
      <label className="grid gap-1.5 font-medium">Teléfono<Input name="phone" type="tel" defaultValue={row?.phone} maxLength={35} /></label>
      <label className="flex items-center gap-2 font-medium"><input name="active" type="checkbox" defaultChecked={row?.active ?? true} /> Activo</label>
      {appSupported && (
        <details className="rounded-xl border p-3">
          <summary className="cursor-pointer font-medium">{row?.auth_user_id ? "Cambiar vínculo de cuenta" : "Vincular cuenta existente"}</summary>
          <label className="mt-3 grid gap-1.5 text-sm">ID de cuenta de reparto<Input name="authUserId" defaultValue={row?.auth_user_id ?? ""} maxLength={36} placeholder="UID de Supabase Auth" /></label>
          {row?.auth_user_id && <p className="mt-2 text-sm text-muted-foreground">Borra el ID y guarda si deseas desvincular esta cuenta.</p>}
        </details>
      )}
      {appSupported && !row && <p className="text-sm text-muted-foreground">Una vez registrado, usa «Crear cuenta» en su ficha para darle acceso a la app.</p>}
      {error && <p role="alert" className="text-sm font-medium text-destructive">{error}</p>}
      <Button disabled={saving}>{saving ? "Guardando…" : row ? "Guardar cambios" : "Registrar domiciliario"}</Button>
    </form>
  );
}
