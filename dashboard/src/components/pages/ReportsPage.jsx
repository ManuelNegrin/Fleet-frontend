import { useEffect, useState } from "react";
import { useAuth } from "../../context/useAuth";
import { apiFetch } from "../../services/api";
import FormField from "../FormField";

const reports = [
  ["truck", "Por camión", ["vehicles.read", "trips.read", "fuel_tickets.read", "work_orders.read"]],
  ["driver", "Por chofer", ["drivers.read", "trips.read", "fuel_tickets.read", "work_orders.read"]],
  ["management", "Gerencial", ["trips.read", "fuel_tickets.read"]],
  ["client", "Por cliente", ["trips.read", "fuel_tickets.read"]],
  ["workshop", "Taller por vehículo", ["work_orders.read"]],
];

export function ReportsPage() {
  const { hasPermission } = useAuth();
  const choices = reports.filter(([, , permissions]) => permissions.every(p => hasPermission(p)));
  const [chosen, setChosen] = useState("");
  const kind = choices.find(([key]) => key === chosen)?.[0] || choices[0]?.[0];
  const [options, setOptions] = useState([]);
  const [id, setId] = useState("");
  const [from, setFrom] = useState("");
  const [to, setTo] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const individual = kind === "truck" || kind === "driver";
  useEffect(() => {
    const controller = new AbortController();
    setOptions([]); setId(""); setError("");
    if (individual) {
      apiFetch(kind === "truck" ? "/api/vehiculos" : "/api/choferes", { signal: controller.signal })
        .then(rows => setOptions(rows.filter(r => kind !== "truck" || r.type === "truck").map(r => ({ id: r.id, label: r.licensePlate || r.fullName }))))
        .catch(e => { if (!controller.signal.aborted) setError(e.message); });
    }
    return () => controller.abort();
  }, [kind, individual]);

  async function download(event) {
    event.preventDefault();
    setBusy(true); setError("");
    try {
      const params = new URLSearchParams({ from, to });
      if (individual) params.set("id", id);
      const file = await apiFetch(`/api/reportes/${kind}?${params}`, {
        responseType: "blob",
        headers: { Accept: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" },
      });
      const label = options.find(o => o.id === id)?.label || "";
      const title = choices.find(([key]) => key === kind)[1];
      const link = document.createElement("a");
      link.href = URL.createObjectURL(file);
      link.download = [title, label, from, to].filter(Boolean).join("_") + ".xlsx";
      link.click();
      setTimeout(() => URL.revokeObjectURL(link.href), 1000);
    } catch (e) { setError(e.message || "No se pudo generar el archivo."); }
    finally { setBusy(false); }
  }
  return <><h1 className="h3 mb-4">Reportes</h1>{!kind ? <p>No tenés permisos para descargar reportes.</p> :
    <form className="card card-body shadow-sm" onSubmit={download}><fieldset disabled={busy} className="row g-3">
      <div className="col-md-6"><FormField label="Reporte"><select className="form-select" value={kind} onChange={e => setChosen(e.target.value)}>
        {choices.map(([key, title]) => <option key={key} value={key}>{title}</option>)}</select></FormField></div>
      {individual && <div className="col-md-6"><FormField label={kind === "truck" ? "Matrícula" : "Chofer"}><select className="form-select" required value={id} onChange={e => setId(e.target.value)}>
        <option value="">Seleccionar</option>{options.map(o => <option key={o.id} value={o.id}>{o.label}</option>)}</select></FormField></div>}
      <div className="col-md-6"><FormField label="Desde"><input className="form-control" required type="date" max={to || undefined} value={from} onChange={e => setFrom(e.target.value)} /></FormField></div>
      <div className="col-md-6"><FormField label="Hasta"><input className="form-control" required type="date" min={from || undefined} value={to} onChange={e => setTo(e.target.value)} /></FormField></div>
      <div><button className="btn btn-primary">{busy ? "Preparando Excel…" : "Descargar Excel"}</button></div>
    </fieldset>{error && <p role="alert" className="text-danger mt-3">{error}</p>}</form>}</>;
}

