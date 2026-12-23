export type Point = { latitude: number; longitude: number };
export type LabJob = {
  id: string;
  created: string;
  finishedAt?: string;
  number: number;
  name: string;
  qty: number;
  price: number;
  destination: Point;
  address: string;
  driver?: string;
  stage:
    | "Pendiente"
    | "Confirmado"
    | "Preparando"
    | "Listo"
    | "Asignado"
    | "Aceptado"
    | "En camino"
    | "Entregado"
    | "Cancelado";
  rev: number;
  notice?: string;
  received?: boolean;
};
export type LabDriver = {
  name: string;
  uid?: string;
  device?: string;
  alerts: boolean;
  queuedNotice?: string;
  noticeJob?:string;
  pushStatus?: (typeof import("./ios-alerts").iosModes)[number] | "pending" | "denied" | "registration-error" | "missing-config" | "registered";
  sound?: string;
  gps?: string;
  notice?: string;
  ack?: string;
  joined: string;
};
export type LabState = {
  jobs: LabJob[];
  events: { at: string; text: string }[];
  drivers: Record<string, LabDriver>;
  guest?: boolean;
};
export type LabView = LabState & {
  id: string;
  code: string;
  invitation?: string;
  expires: string;
  version: number;
  me?: string;
  positions: {
    driver: string;
    point: Point & { accuracy: number };
    captured_at: string;
  }[];
};
export function logLab(state: LabState, text: string) {
  state.events = [
    { at: new Date().toISOString(), text },
    ...state.events,
  ].slice(0, 200);
}
export function transition(
  j: LabJob,
  action: string,
  rev: number,
  actor: string,
  target?: string,
) {
  if (j.rev !== rev || ["Entregado", "Cancelado"].includes(j.stage))
    return false;
  const admin = actor === "admin";
  if (action === "cancel" && (admin || actor === "guest"))
    j.stage = "Cancelado";
  else if (
    action === "assign" &&
    admin &&
    target &&
    ["Listo", "Asignado", "Aceptado", "En camino"].includes(j.stage) &&
    j.driver !== target
  ) {
    j.stage = "Asignado";
    j.driver = target;
    j.received = false;
  } else if (
    action === "offer" &&
    admin &&
    ["Asignado", "Aceptado"].includes(j.stage)
  ) {
    j.stage = "Listo";
    delete j.driver;
    delete j.notice;
    j.received = false;
  } else if (action === "next" && admin) {
    if (j.stage === "Pendiente") j.stage = "Confirmado";
    else if (j.stage === "Confirmado") j.stage = "Preparando";
    else if (j.stage === "Preparando") j.stage = "Listo";
    else return false;
  } else if (
    action === "accept" &&
    actor !== "guest" &&
    !admin &&
    (j.stage === "Listo" || (j.stage === "Asignado" && j.driver === actor))
  ) {
    j.driver = actor;
    j.received = true;
    j.stage = "Aceptado";
  } else if (
    action === "depart" &&
    j.driver === actor &&
    j.stage === "Aceptado"
  )
    j.stage = "En camino";
  else if (
    action === "deliver" &&
    !!j.driver && (admin || j.driver === actor) &&
    j.stage === "En camino"
  )
    j.stage = "Entregado";
  else return false;
  if (["Entregado","Cancelado"].includes(j.stage)) j.finishedAt = new Date().toISOString();
  j.rev++;
  return true;
}
