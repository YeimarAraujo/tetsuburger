"use client";

import { useState } from "react";
import { LocateFixed } from "lucide-react";
import styles from "@/features/delivery/reparto.module.css";

export function LocationPermission({ onGranted, hint }: { onGranted?: () => void; hint?: string }) {
  const [checking, setChecking] = useState(false);
  const [granted, setGranted] = useState(false);
  const [message, setMessage] = useState("");

  function request() {
    if (!navigator.geolocation) {
      setMessage("Ubicación no disponible. Abre la app por HTTPS y revisa Localización.");
      return;
    }
    setChecking(true);
    setGranted(false);
    setMessage("");
    // This one-time check never sends coordinates to the server.
    navigator.geolocation.getCurrentPosition(
      ({coords}) => {
        setChecking(false);
        setGranted(true);
        setMessage(coords.accuracy > 65
          ? "Permiso concedido. Activa Ubicación precisa para mejorar la señal."
          : "Permiso concedido · ±" + Math.round(coords.accuracy) + " m");
        onGranted?.();
      },
      (error) => {
        setChecking(false);
        setMessage(error.code === 1
          ? "Permiso bloqueado. En iPhone revisa Configuración → Privacidad y seguridad → Localización y el permiso del sitio en Safari. Luego vuelve a pulsar el botón."
          : "Sin señal GPS. Activa la localización, busca un lugar con mejor señal y vuelve a intentar.");
      },
      { timeout: 12000, enableHighAccuracy: true },
    );
  }

  return <div className={styles.locationBar}>
    <button type="button" className={styles.locationButton} disabled={checking} onClick={request}>
      <LocateFixed size={16} />
      {checking ? "Comprobando GPS…" : granted ? "Verificar ubicación" : "Permitir ubicación"}
    </button>
    <small role="status">{message || hint}{message && granted && !onGranted && " · Sin compartir"}</small>
  </div>;
}
