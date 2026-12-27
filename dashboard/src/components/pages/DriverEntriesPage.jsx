import { useEffect, useState } from "react";
import { Link, useMatch } from "react-router-dom";
import { toast } from "react-toastify";
import { apiFetch } from "../../services/api";
import { useAuth } from "../../context/useAuth";
import { RecordFilters, RecordFormScreen, RecordListHeader } from "./RecordScreens";
import useRecordEditor from "./useRecordEditor";

const path = "/viaticos";
const endpoint = "/api/viaticos";
const types = {
  allowance: "Viático",
  hours: "Horas",
  allowance_hours: "Viático + horas",
  trip_adjustment: "Ajuste de viaje",
};
const statuses = { pending: "Pendiente", approved: "Aprobado" };
const money = new Intl.NumberFormat("es-UY", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const duration = new Intl.NumberFormat("es-UY", { maximumFractionDigits: 2 });
const formatAmount = (value) => value == null ? "—" : `$ ${money.format(value)}`;
const formatDate = (date) => date.split("-").reverse().join("/");
const today = () => {
  const parts = new Intl.DateTimeFormat("en", { timeZone: "America/Montevideo", year: "numeric", month: "2-digit", day: "2-digit" })
    .formatToParts(new Date());
  const date = Object.fromEntries(parts.map(({ type, value }) => [type, value]));
  return `${date.year}-${date.month}-${date.day}`;
};
const routeLabel = (trip) => `${trip.origin} → ${trip.destination}`;
const tripLabel = (trip) => [
  routeLabel(trip), formatDate(trip.departureAt),
  trip.rotation && `Virada ${trip.rotation}`,
  trip.status === "cancelled" && "Cancelado",
].filter(Boolean).join(" · ");

function useData(url) {
  const [result, setResult] = useState(null);
  const [version, setVersion] = useState(0);
  useEffect(() => {
    if (!url) return;
    const controller = new AbortController();
    apiFetch(url, { signal: controller.signal }).then(
      (data) => { if (!controller.signal.aborted) setResult({ url, version, data }); },
      (error) => { if (!controller.signal.aborted) setResult({ url, version, error }); },
    );
    return () => controller.abort();
  }, [url, version]);
  const current = result?.url === url && result.version === version ? result : null;
  return {
    data: current?.data,
    previous: result?.url === url ? result.data : undefined,
    error: current?.error,
    loading: Boolean(url && !current),
    refresh: () => setVersion((value) => value + 1),
  };
}

function Field({ label, children, className = "col-sm-6" }) {
  return <label className={className}><span className="form-label">{label}</span>{children}</label>;
}

function DataError({ error, retry }) {
  return error && <div className="alert alert-danger" role="alert">
    {error.message} <button type="button" className="btn btn-sm btn-outline-danger ms-2" onClick={retry}>Reintentar</button>
  </div>;
}

function EntryForm({ editor, drivers, rates, ratesLoading, refreshRates, onSaved }) {
  const { form, setForm, editing } = editor;
  const [selectedRoute, setSelectedRoute] = useState(null);
  const [requestId] = useState(() => crypto.randomUUID());
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const canLookUpTrips = Boolean(form.driverId && form.occurredAt);
  const tripQuery = new URLSearchParams({ driverId: form.driverId, date: form.occurredAt });
  const trips = useData(canLookUpTrips ? `${endpoint}/viajes?${tripQuery}` : null);
  const hasAllowance = form.kind !== "hours";
  const hasHours = form.kind === "hours" || form.kind === "allowance_hours";
  const adjustment = form.kind === "trip_adjustment";
  const allTrips = trips.data || [];
  const selectedTrip = allTrips.find((trip) => trip.id === form.tripId);
  const route = selectedRoute ?? selectedTrip?.routeKey ?? "";
  const routes = new Map(allTrips.map((trip) => [trip.routeKey, routeLabel(trip)]));
  const matchingTrips = allTrips.filter((trip) => !route || trip.routeKey === route);
  const allowanceRate = editing?.tripId === form.tripId
    ? editing?.allowanceAmount ?? selectedTrip?.allowanceRate : selectedTrip?.allowanceRate;
  const hourlyRate = editing?.hourlyRate ?? rates.hourlyRate;
  const missingAllowance = hasAllowance && selectedTrip && allowanceRate == null;
  const missingHourly = hasHours && hourlyRate == null;
  const adjustmentValue = adjustment ? Number(form.adjustmentAmount) : 0;
  const calculationReady = (!hasAllowance || allowanceRate != null)
    && (!hasHours || (hourlyRate != null && Number(form.hours) > 0))
    && (!adjustment || (Number.isFinite(adjustmentValue) && adjustmentValue !== 0));
  const hoursAmount = hasHours && !missingHourly && Number(form.hours) > 0
    ? Math.floor((Math.round(Number(form.hours) * 100) * Math.round(Number(hourlyRate) * 100) + 50) / 100) / 100 : 0;
  const total = (hasAllowance ? Number(allowanceRate) : 0) + hoursAmount + adjustmentValue;

  const set = (name, value) => setForm((current) => ({ ...current, [name]: value }));
  const changeTripFilter = (name, value) => {
    setSelectedRoute(null);
    setForm((current) => ({ ...current, [name]: value, tripId: "" }));
  };
  const chooseRoute = (value) => {
    setSelectedRoute(value);
    const matches = allTrips.filter((trip) => trip.routeKey === value);
    set("tripId", matches.length === 1 ? matches[0].id : "");
  };

  const submit = async (event) => {
    event.preventDefault();
    setError("");
    setSaving(true);
    try {
      await apiFetch(editing ? `${endpoint}/${editing.id}` : endpoint, {
        method: editing ? "PUT" : "POST",
        body: {
          ...form,
          tripId: form.tripId || null,
          hours: hasHours ? form.hours : undefined,
          adjustmentAmount: adjustment ? form.adjustmentAmount : undefined,
          requestId,
        },
      });
      toast.success(editing ? "Registro actualizado." : "Registro guardado.");
      onSaved(form.occurredAt.slice(0, 7));
      editor.close();
    } catch (value) {
      setError(value.message);
    } finally {
      setSaving(false);
    }
  };

  return <form className="card card-body shadow-sm" onSubmit={submit}>
    {error && <div className="alert alert-danger" role="alert">{error}</div>}
    <DataError error={trips.error} retry={trips.refresh} />
    <fieldset disabled={saving} className="row g-3">
      <Field label="Chofer">
        <select className="form-select" value={form.driverId} required onChange={(event) => changeTripFilter("driverId", event.target.value)}>
          <option value="">Seleccionar chofer</option>
          {drivers.map((driver) => <option key={driver.id} value={driver.id}>{driver.fullName}</option>)}
          {editing?.driver && !drivers.some((driver) => driver.id === editing.driverId) &&
            <option value={editing.driverId}>{editing.driver.fullName}</option>}
        </select>
      </Field>
      <Field label="Fecha">
        <input className="form-control" type="date" value={form.occurredAt} required onChange={(event) => changeTripFilter("occurredAt", event.target.value)} />
      </Field>
      <Field label="Tipo de ingreso">
        <select className="form-select" value={form.kind} onChange={(event) => set("kind", event.target.value)}>
          {Object.entries(types).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
        </select>
      </Field>
      <Field label="Estado">
        <select className="form-select" value={form.status} onChange={(event) => set("status", event.target.value)}>
          {Object.entries(statuses).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
        </select>
      </Field>
      <Field label="Origen y destino">
        <select className="form-select" value={route} disabled={!canLookUpTrips || trips.loading} onChange={(event) => chooseRoute(event.target.value)}>
          <option value="">Todas las rutas</option>
          {[...routes].sort((a, b) => a[1].localeCompare(b[1], "es")).map(([key, label]) =>
            <option key={key} value={key}>{label}</option>)}
        </select>
      </Field>
      <Field label={form.kind === "hours" ? "Viaje relacionado (opcional)" : "Viaje relacionado"}>
        <select className="form-select" value={form.tripId} required={form.kind !== "hours"}
          disabled={!canLookUpTrips || trips.loading} onChange={(event) => set("tripId", event.target.value)}>
          <option value="">{trips.loading ? "Cargando viajes…" : "Seleccionar viaje"}</option>
          {trips.data && form.tripId && !selectedTrip &&
            <option value={form.tripId} disabled>Viaje anterior fuera de la fecha seleccionada</option>}
          {matchingTrips.map((trip) => <option key={trip.id} value={trip.id}>{tripLabel(trip)}</option>)}
        </select>
        {!canLookUpTrips && <span className="form-text">Seleccioná un chofer y una fecha de carga.</span>}
        {trips.data && !allTrips.length && <span className="form-text">No hay viajes de este chofer con esa fecha de carga.</span>}
      </Field>
      {hasHours && <Field label="Cantidad de horas">
        <input className="form-control" type="number" min="0.01" max="999.99" step="0.01" required
          value={form.hours} onChange={(event) => set("hours", event.target.value)} />
        {hourlyRate != null && <span className="form-text">{formatAmount(hourlyRate)} por hora</span>}
      </Field>}
      {adjustment && <Field label="Ajuste de viaje ($)">
        <input className="form-control" type="number" min="-99999999.99" max="99999999.99" step="0.01" required
          value={form.adjustmentAmount} onChange={(event) => set("adjustmentAmount", event.target.value)} />
      </Field>}
      <Field label="Importe total">
        <input className="form-control" value={calculationReady ? formatAmount(total) : "—"} readOnly />
        {hasAllowance && allowanceRate != null && <span className="form-text d-block">Viático {formatAmount(allowanceRate)}</span>}
        {hasHours && hoursAmount > 0 && <span className="form-text d-block">Horas {formatAmount(hoursAmount)}</span>}
      </Field>
      {(missingHourly || missingAllowance) && <div className="col-12">
        <div className="alert alert-warning mb-0">
          {missingAllowance && <div>Falta el viático para esta ruta.</div>}
          {missingHourly && <div>Falta el valor por hora.</div>}
          <Link to={`${path}/tarifas`} target="_blank" rel="noopener">Abrir tarifario en otra pestaña</Link>
          <button className="btn btn-sm btn-outline-secondary ms-2" type="button" onClick={() => {
            refreshRates();
            trips.refresh();
          }}>Actualizar tarifas</button>
        </div>
      </div>}
      <Field label={adjustment ? "Observaciones (motivo del ajuste)" : "Observaciones"} className="col-12">
        <textarea className="form-control" rows="3" maxLength={2000} required={adjustment}
          value={form.notes} onChange={(event) => set("notes", event.target.value)} />
      </Field>
      <div className="col-12 d-flex gap-2">
        <button className="btn btn-primary" disabled={ratesLoading || !calculationReady || ((hasAllowance || form.tripId) && !selectedTrip)}>
          {saving ? "Guardando…" : "Guardar registro"}
        </button>
        <button type="button" className="btn btn-outline-secondary" onClick={editor.close}>Volver al listado</button>
      </div>
    </fieldset>
  </form>;
}

function RateForm({ label, initial, onSave, hourly = false, editing = false }) {
  const [form, setForm] = useState(initial);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const set = (key, value) => setForm((current) => ({ ...current, [key]: value }));
  const submit = async (event) => {
    event.preventDefault();
    setError("");
    setSaving(true);
    try {
      const saved = await apiFetch(`${endpoint}/tarifas`, { method: "PUT", body: { kind: hourly ? "hourly" : "allowance", ...form } });
      setForm(hourly ? { amount: saved.amount } : { origin: "", destination: "", amount: "" });
      toast.success("Tarifa guardada.");
      onSave();
    } catch (value) {
      setError(value.message);
    } finally {
      setSaving(false);
    }
  };
  return <form className="card card-body shadow-sm h-100" onSubmit={submit}>
    <h2 className="h5 mb-3">{label}</h2>
    {error && <div className="alert alert-danger" role="alert">{error}</div>}
    <fieldset disabled={saving} className="row g-3">
      {!hourly && <>
        <Field label="Origen"><input className="form-control" required maxLength={255} readOnly={editing} value={form.origin} onChange={(event) => set("origin", event.target.value)} /></Field>
        <Field label="Destino"><input className="form-control" required maxLength={255} readOnly={editing} value={form.destination} onChange={(event) => set("destination", event.target.value)} /></Field>
      </>}
      <Field label={hourly ? "Valor de la hora extra ($)" : "Importe del viático ($)"}>
        <input className="form-control" type="number" min="0.01" max="99999999.99" step="0.01" required
          value={form.amount} onChange={(event) => set("amount", event.target.value)} />
      </Field>
      <div className="col-12"><button className="btn btn-primary">{saving ? "Guardando…" : hourly ? "Guardar valor por hora" : "Guardar viático"}</button></div>
    </fieldset>
  </form>;
}

function RatesScreen({ rates, editable }) {
  const [editing, setEditing] = useState(null);
  const data = rates.previous;
  return <>
    <div className="d-flex justify-content-between align-items-center gap-2 mb-4">
      <h1 className="h3 mb-0">Tarifas de viáticos</h1>
      <Link className="btn btn-outline-secondary" to={path}>Volver a Viáticos</Link>
    </div>
    <DataError error={rates.error} retry={rates.refresh} />
    {rates.loading && <p role="status">Cargando tarifas…</p>}
    {data && <>
      {editable ? <div className="row g-3 mb-4">
        <div className="col-lg-4"><RateForm hourly label="Hora extra" initial={{ amount: data.hourlyRate ?? "" }} onSave={rates.refresh} /></div>
        <div className="col-lg-8">
          <RateForm key={editing ? routeLabel(editing) : "new"} label={editing ? "Editar viático por ruta" : "Nuevo viático por ruta"}
            editing={Boolean(editing)} initial={editing || { origin: "", destination: "", amount: "" }} onSave={() => {
              setEditing(null);
              rates.refresh();
            }} />
          {editing && <button type="button" className="btn btn-link px-0" onClick={() => setEditing(null)}>Volver a nueva tarifa</button>}
        </div>
      </div> : <p>Hora extra: {data.hourlyRate == null ? "—" : formatAmount(data.hourlyRate)}</p>}
      <div className="card shadow-sm table-responsive">
        <table className="table align-middle mb-0">
          <thead><tr><th>Origen</th><th>Destino</th><th>Viático</th><th>Acciones</th></tr></thead>
          <tbody>
            {data.allowances.map((rate) => <tr key={JSON.stringify([rate.origin, rate.destination])}>
              <td>{rate.origin}</td><td>{rate.destination}</td><td>{formatAmount(rate.amount)}</td>
              <td>{editable && <button type="button" className="btn btn-sm btn-outline-secondary" onClick={() => setEditing(rate)}>Editar</button>}</td>
            </tr>)}
            {!data.allowances.length && <tr><td colSpan={4} className="text-muted">Todavía no hay viáticos configurados.</td></tr>}
          </tbody>
        </table>
      </div>
    </>}
  </>;
}

const emptyForm = { driverId: "", occurredAt: "", kind: "allowance", tripId: "", hours: "", notes: "", adjustmentAmount: "", status: "pending" };
const toForm = (entry) => ({
  ...Object.fromEntries(Object.keys(emptyForm).map((key) => [key, entry[key] ?? ""])),
  adjustmentAmount: entry.kind === "trip_adjustment" ? entry.adjustmentAmount ?? entry.amount : "",
});

const defaultFilters = () => ({ month: today().slice(0, 7), driverId: "", kind: "", status: "" });

function EntryFilters({ filters, setFilters, drivers }) {
  const change = (name) => (event) => setFilters({ ...filters, [name]: event.target.value });
  return <RecordFilters>
    <div className="row g-2">
      <Field label="Mes" className="col-12 col-sm-6 col-xl-3">
        <input className="form-control" type="month" value={filters.month} onChange={change("month")} />
      </Field>
      <Field label="Chofer" className="col-12 col-sm-6 col-xl-3">
        <select className="form-select" value={filters.driverId} onChange={change("driverId")}>
          <option value="">Todos los choferes</option>
          {drivers.map(([id, name]) => <option key={id} value={id}>{name}</option>)}
        </select>
      </Field>
      <Field label="Tipo de ingreso" className="col-12 col-sm-6 col-xl-3">
        <select className="form-select" value={filters.kind} onChange={change("kind")}>
          <option value="">Todos los tipos</option>
          {Object.entries(types).map(([kind, label]) => <option key={kind} value={kind}>{label}</option>)}
        </select>
      </Field>
      <Field label="Estado" className="col-12 col-sm-6 col-xl-3">
        <select className="form-select" value={filters.status} onChange={change("status")}>
          <option value="">Todos los estados</option>
          {Object.entries(statuses).map(([status, label]) => <option key={status} value={status}>{label}</option>)}
        </select>
      </Field>
    </div>
    <button className="btn btn-sm btn-outline-secondary mt-3 align-self-start" type="button"
      onClick={() => setFilters(defaultFilters())}>Limpiar filtros</button>
  </RecordFilters>;
}

function EntrySummary({ entries }) {
  const totals = entries.reduce((sum, entry) => {
    sum.hours += Math.round(Number(entry.hours) * 100);
    sum[entry.status] += Math.round(Number(entry.amount) * 100);
    return sum;
  }, { hours: 0, pending: 0, approved: 0 });
  const metrics = [
    ["Entradas", entries.length],
    ["Horas registradas", duration.format(totals.hours / 100)],
    ["Importe pendiente", formatAmount(totals.pending / 100)],
    ["Importe aprobado", formatAmount(totals.approved / 100)],
  ];
  return <section className="mb-3" aria-labelledby="viaticos-summary">
    <h2 id="viaticos-summary" className="h5 mb-3">Resumen</h2>
    <div className="row g-2">
      {metrics.map(([label, value]) => <div key={label} className="col-6 col-lg-3">
        <div className="card card-body shadow-sm h-100">
          <span className="text-muted small">{label}</span>
          <strong className="fs-5">{value}</strong>
        </div>
      </div>)}
    </div>
  </section>;
}

export default function DriverEntriesPage() {
  const { canWrite } = useAuth();
  const editable = canWrite("driver_entries.manage");
  const editor = useRecordEditor(path, endpoint, { canCreate: editable, canUpdate: editable, emptyForm, toForm });
  const ratesScreen = useMatch(`${path}/tarifas`);
  const [filters, setFilters] = useState(defaultFilters);
  const { month } = filters;
  const entries = useData(!editor.isForm && !ratesScreen && month ? `${endpoint}?month=${month}` : null);
  const rates = useData((editor.isForm && editor.allowed) || ratesScreen ? `${endpoint}/tarifas` : null);
  const drivers = useData(editor.isForm && editor.allowed ? "/api/choferes" : null);

  if (ratesScreen) return <RatesScreen rates={rates} editable={editable} />;
  if (editor.isForm) return <RecordFormScreen editor={editor} createTitle="Nueva Entrada" editTitle="Editar entrada">
    <DataError error={drivers.error} retry={drivers.refresh} />
    <DataError error={rates.error} retry={rates.refresh} />
    {(drivers.loading || rates.loading) && <p role="status">Cargando datos del formulario…</p>}
    {editor.editing?.status === "approved" ? <>
      <div className="alert alert-info">El registro ya está aprobado.</div>
      <button className="btn btn-outline-secondary" type="button" onClick={editor.close}>Volver al listado</button>
    </> : drivers.data && rates.previous && <EntryForm key={editor.key} editor={editor} drivers={drivers.data} rates={rates.previous}
        ratesLoading={rates.loading} refreshRates={rates.refresh}
        onSaved={(savedMonth) => {
          setFilters((current) => current.month === savedMonth ? current : { ...current, month: savedMonth, driverId: "" });
          entries.refresh();
        }} />}
  </RecordFormScreen>;

  const rows = entries.data || [];
  const driverOptions = [...new Map(rows.map((entry) => [entry.driverId, entry.driver?.fullName || "Chofer sin nombre"]))]
    .sort((a, b) => a[1].localeCompare(b[1], "es"));
  const filteredEntries = rows.filter((entry) =>
    (!filters.driverId || entry.driverId === filters.driverId)
    && (!filters.kind || entry.kind === filters.kind)
    && (!filters.status || entry.status === filters.status)
  );
  return <>
    <RecordListHeader title="Viáticos" createLabel="Nueva Entrada" canCreate={editable} onCreate={() => editor.open()} onRefresh={entries.refresh}>
      <Link className="btn btn-outline-primary" to={`${path}/tarifas`}>Tarifas</Link>
    </RecordListHeader>
    <EntryFilters filters={filters} drivers={driverOptions} setFilters={(next) => {
      setFilters(next.month === month ? next : { ...next, driverId: "" });
    }} />
    {!month && <p className="text-muted">Seleccioná un mes para ver las entradas.</p>}
    <DataError error={entries.error} retry={entries.refresh} />
    {entries.loading && <p role="status">Cargando registros…</p>}
    {entries.data && <>
      <EntrySummary entries={filteredEntries} />
      <div className="card shadow-sm table-responsive">
      <table className="table align-middle mb-0">
        <thead><tr><th>Fecha</th><th>Chofer</th><th>Tipo de ingreso</th><th>Viaje</th><th>Horas</th><th>Importe</th><th>Estado</th><th>Observaciones</th><th>Acciones</th></tr></thead>
        <tbody>
          {filteredEntries.map((entry) => <tr key={entry.id}>
            <td>{formatDate(entry.occurredAt)}</td><td>{entry.driver?.fullName}</td><td>{types[entry.kind]}</td>
            <td>{entry.trip ? tripLabel(entry.trip) : "—"}</td><td>{entry.hours ?? "—"}</td>
            <td>{formatAmount(entry.amount)}</td><td>{statuses[entry.status]}</td><td>{entry.notes || "—"}</td>
            <td>{editable && entry.status === "pending" && <button type="button" className="btn btn-sm btn-outline-secondary" onClick={() => editor.open(entry.id)}>Editar</button>}</td>
          </tr>)}
          {!filteredEntries.length && <tr><td colSpan={9} className="text-muted">No hay entradas que coincidan con los filtros.</td></tr>}
        </tbody>
      </table>
      </div>
    </>}
  </>;
}
