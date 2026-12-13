"use client";

import { useId, useState } from "react";
import { buscarBarrios } from "@/features/delivery/barrios";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";

export function BarrioSelect({ value, onChange }: {
  value: string;
  onChange: (nombre: string) => void;
}) {
  const id = useId();
  const [query, setQuery] = useState("");
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(0);
  const options = open ? buscarBarrios(query) : [];

  function choose(nombre: string) {
    onChange(nombre);
    setQuery("");
    setActive(0);
    setOpen(false);
  }

  return (
    <div className="relative space-y-1.5">
      <Label htmlFor={id}>Barrio de entrega *</Label>
      <Input id={id} role="combobox" autoComplete="off" required
        placeholder="Escribe para buscar tu barrio"
        aria-expanded={open} aria-autocomplete="list" aria-controls={id + "-list"}
        aria-activedescendant={options[active] ? id + "-" + active : undefined}
        value={value || query}
        onFocus={(event) => { event.target.select(); setOpen(true); }}
        onClick={(event) => { if (value) event.currentTarget.select(); setOpen(true); }}
        onBlur={() => setOpen(false)}
        onChange={(event) => {
          setQuery(event.target.value);
          onChange("");
          setActive(0);
          setOpen(true);
        }}
        onKeyDown={(event) => {
          if (event.key === "Escape") setOpen(false);
          if (event.key === "Enter" && open) {
            event.preventDefault();
            if (options[active]) choose(options[active].nombre);
          }
          if (event.key === "ArrowDown" || event.key === "ArrowUp") {
            event.preventDefault();
            setOpen(true);
            const next = open ? Math.max(0, Math.min(options.length - 1,
              active + (event.key === "ArrowDown" ? 1 : -1))) : 0;
            setActive(next);
            document.getElementById(id + "-" + next)?.scrollIntoView({ block: "nearest" });
          }
        }}
      />
      {open && (
        <ul role="listbox" id={id + "-list"} aria-label="Barrios de Valledupar"
          className="mt-1 max-h-56 w-full overflow-y-auto rounded-lg border bg-popover p-1 text-sm text-popover-foreground shadow-lg"
          onMouseDown={(event) => event.preventDefault()}>
          {options.map(({ nombre }, index) => (
            <li key={nombre} id={id + "-" + index} role="option" aria-selected={value === nombre}
              className={"cursor-pointer rounded-md px-3 py-2.5 hover:bg-accent " + (active === index ? "bg-accent" : "")}
              onClick={() => choose(nombre)}>{nombre}</li>
          ))}
          {!options.length && <li className="p-3">No encontramos ese barrio. Prueba con otro nombre.</li>}
        </ul>
      )}
      {!open && query && !value && (
        <p role="alert" className="text-sm text-destructive">Selecciona un barrio de la lista.</p>
      )}
    </div>
  );
}
