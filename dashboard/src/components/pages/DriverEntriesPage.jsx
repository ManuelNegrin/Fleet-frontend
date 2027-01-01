import { useEffect, useState } from "react";
import { Link, Navigate, useMatch, useSearchParams } from "react-router-dom";
import Modal from "react-bootstrap/Modal";
import { toast } from "react-toastify";
import { apiFetch } from "../../services/api";
import { useAuth } from "../../context/useAuth";
import { RecordFilters, RecordFormScreen, RecordListHeader } from "./RecordScreens";
import useRecordEditor from "./useRecordEditor";

const path = "/viaticos";
const endpoint = "/api/viaticos";
const types = {
  allowance: "Pago de viaje",
  hours: "Horas extra sin importe por ruta",
  allowance_hours: "Pago de viaje",
  trip_adjustment: "Ajuste de viaje",
};
const tripConcepts = [
  { field: "mealCount", rate: "mealRate", kind: "meal", label: "Viático de comida", quantityLabel: "Cantidad de comidas (almuerzos y cenas)", unit: "comida", step: "1" },
  { field: "overnightCount", rate: "overnightRate", kind: "overnight", label: "Pernocte", quantityLabel: "Cantidad de noches", unit: "noche", step: "1" },
  { field: "presenceHours", rate: "presenceRate", kind: "presence", label: "Simple presencia", quantityLabel: "Horas de simple presencia", unit: "hora", step: "0.01" },
];
const subtotal = (quantity, rate) => Math.floor((Math.round(Number(quantity) * 100) * Math.round(Number(rate) * 100) + 50) / 100) / 100;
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
  const { form, setForm } = editor;
  const [selectedRoute, setSelectedRoute] = useState(null);
  const [requestId] = useState(() => crypto.randomUUID());
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const hasAllowance = form.kind !== "hours";
  const isTripPayment = form.kind === "allowance";
  const hasHours = form.kind === "hours" || (isTripPayment && Number(form.hours) > 0);
  const hasPresence = isTripPayment && Number(form.presenceHours) > 0;
  const tripDate = hasAllowance ? form.occurredAt : form.tripDate;
  const canLookUpTrips = Boolean(form.driverId && tripDate);
  const tripQuery = new URLSearchParams({ driverId: form.driverId, date: tripDate });
  const trips = useData(canLookUpTrips ? `${endpoint}/viajes?${tripQuery}` : null);
  const adjustment = form.kind === "trip_adjustment";
  const allTrips = trips.data || [];
  const selectedTrip = allTrips.find((trip) => trip.id === form.tripId);
  const route = selectedRoute ?? selectedTrip?.routeKey ?? "";
  const routes = new Map(allTrips.map((trip) => [trip.routeKey, routeLabel(trip)]));
  const matchingTrips = allTrips.filter((trip) => !route || trip.routeKey === route);
  const allowanceRate = selectedTrip?.allowanceRate;
  const hourlyRate = rates.hourlyRate;
  const missingAllowance = hasAllowance && selectedTrip && allowanceRate == null;
  const missingHourly = hasHours && hourlyRate == null;
  const concepts = isTripPayment ? tripConcepts.map((item) => ({
    ...item, quantity: Number(form[item.field]), unitRate: rates[item.rate],
    amount: subtotal(form[item.field], rates[item.rate] ?? 0),
  })) : [];
  const missingConcepts = concepts.filter(({ quantity, unitRate }) => quantity > 0 && unitRate == null);
  const adjustmentValue = adjustment ? Number(form.adjustmentAmount) : 0;
  const calculationReady = (!hasAllowance || allowanceRate != null)
    && (!hasHours || (hourlyRate != null && Number(form.hours) > 0))
    && !missingConcepts.length
    && (!adjustment || (Number.isFinite(adjustmentValue) && adjustmentValue !== 0));
  const hoursAmount = hasHours && !missingHourly && Number(form.hours) > 0
    ? subtotal(form.hours, hourlyRate) : 0;
  const routeAmount = hasAllowance && allowanceRate != null ? Number(allowanceRate) : 0;
  const total = routeAmount + hoursAmount + adjustmentValue
    + concepts.reduce((sum, item) => sum + item.amount, 0);
  const hasPricedConcept = routeAmount > 0 || hoursAmount > 0
    || concepts.some(({ quantity, unitRate }) => quantity > 0 && unitRate != null)
    || (adjustment && adjustmentValue !== 0);
  const showPartial = hasPricedConcept && !calculationReady;

  const set = (name, value) => setForm((current) => ({ ...current, [name]: value }));
  const changeTripFilter = (name, value) => {
    setSelectedRoute(null);
    setForm((current) => ({ ...current, [name]: value, tripId: "" }));
  };
  const changeKind = (kind) => {
    setSelectedRoute(null);
    setForm((current) => {
      const nextTripDate = tripDate;
      const occurredAt = kind === "hours"
        ? current.hoursWorkedOn || current.occurredAt
        : nextTripDate || current.occurredAt;
      const hoursWorkedOn = current.kind === "hours" ? current.occurredAt : current.hoursWorkedOn;
      return { ...current, kind, occurredAt, tripDate: nextTripDate, hoursWorkedOn };
    });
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
      await apiFetch(endpoint, {
        method: "POST",
        body: {
          driverId: form.driverId,
          occurredAt: form.occurredAt,
          notes: form.notes,
          kind: isTripPayment && hasHours ? "allowance_hours" : form.kind,
          status: "approved",
          tripId: form.tripId || null,
          tripDate: form.tripId ? tripDate : undefined,
          hours: hasHours ? form.hours : undefined,
          hoursWorkedOn: hasHours || hasPresence ? (hasAllowance ? form.hoursWorkedOn : form.occurredAt) : undefined,
          ...Object.fromEntries(concepts.map(({ field }) => [field, form[field] || "0"])),
          adjustmentAmount: adjustment ? form.adjustmentAmount : undefined,
          requestId,
        },
      });
      toast.success("Entrada registrada.");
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
        </select>
      </Field>
      <Field label={hasAllowance ? "Fecha de carga" : "Fecha de las horas"}>
        <input className="form-control" type="date" value={form.occurredAt} required onChange={(event) => {
          if (hasAllowance) changeTripFilter("occurredAt", event.target.value);
          else set("occurredAt", event.target.value);
        }} />
      </Field>
      <Field label="Tipo de ingreso">
        <select className="form-select" value={form.kind} onChange={(event) => changeKind(event.target.value)}>
          {["allowance", "hours", "trip_adjustment"].map((value) => <option key={value} value={value}>{types[value]}</option>)}
        </select>
      </Field>
      {!hasAllowance && <Field label="Fecha de carga del viaje (opcional)">
        <input className="form-control" type="date" value={form.tripDate} onChange={(event) => changeTripFilter("tripDate", event.target.value)} />
      </Field>}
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
          {matchingTrips.map((trip) => <option key={trip.id} value={trip.id}>{tripLabel(trip)}</option>)}
        </select>
        {!canLookUpTrips && <span className="form-text">Seleccioná un chofer y una fecha de carga.</span>}
        {trips.data && !allTrips.length && <span className="form-text">No hay viajes de este chofer con esa fecha de carga.</span>}
      </Field>
      {concepts.map(({ field, quantityLabel, unitRate, unit, step, amount, quantity }) => <Field key={field} label={quantityLabel}>
        <input className="form-control" type="number" min="0" max={step === "1" ? "999" : "999.99"} step={step}
          value={form[field]} onChange={(event) => set(field, event.target.value)} />
        {unitRate != null && <span className="form-text">{formatAmount(unitRate)} por {unit}{quantity > 0 && ` · Subtotal ${formatAmount(amount)}`}</span>}
      </Field>)}
      {hasAllowance && (hasHours || hasPresence) && <Field label="Fecha de las horas">
        <input className="form-control" type="date" value={form.hoursWorkedOn} required onChange={(event) => set("hoursWorkedOn", event.target.value)} />
      </Field>}
      {(isTripPayment || hasHours) && <Field label="Cantidad de horas extra">
        <input className="form-control" type="number" min={isTripPayment ? "0" : "0.01"} max="999.99" step="0.01" required={!isTripPayment}
          value={form.hours} onChange={(event) => set("hours", event.target.value)} />
        {hourlyRate != null && <span className="form-text">{formatAmount(hourlyRate)} por hora</span>}
      </Field>}
      {adjustment && <Field label="Ajuste de viaje ($)">
        <input className="form-control" type="number" min="-99999999.99" max="99999999.99" step="0.01" required
          value={form.adjustmentAmount} onChange={(event) => set("adjustmentAmount", event.target.value)} />
      </Field>}
      <Field label="Importe total">
        <input className="form-control" value={calculationReady || showPartial ? formatAmount(total) : "—"} readOnly />
        {showPartial && <span className="form-text d-block" role="status">
          Total parcial. {hasAllowance && !selectedTrip ? "Seleccioná el viaje para sumar el importe por ruta."
            : "Completá los conceptos pendientes para ver el total final."}
        </span>}
        {hasAllowance && allowanceRate != null && <span className="form-text d-block">Importe por ruta {formatAmount(allowanceRate)}</span>}
        {hasHours && hoursAmount > 0 && <span className="form-text d-block">Horas extra {formatAmount(hoursAmount)}</span>}
      </Field>
      {(missingHourly || missingAllowance || missingConcepts.length > 0) && <div className="col-12">
        <div className="alert alert-warning mb-0">
          {missingAllowance && <div>Falta configurar el importe para esta ruta.</div>}
          {missingHourly && <div>Falta el valor por hora.</div>}
          {missingConcepts.map(({ field, label }) => <div key={field}>Falta configurar la tarifa de {label.toLowerCase()}.</div>)}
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
      <div className="col-12 d-flex flex-wrap gap-2">
        <button type="submit" className="btn btn-primary" disabled={ratesLoading || !calculationReady || ((hasAllowance || form.tripId) && !selectedTrip)}>
          {saving ? "Guardando…" : "Guardar entrada"}
        </button>
        <button type="button" className="btn btn-outline-secondary" onClick={editor.close}>Volver al listado</button>
      </div>
    </fieldset>
  </form>;
}

function RateForm({ label, initial, onSave, kind = "allowance", editing = false, amountLabel, saveLabel }) {
  const isRoute = kind === "allowance";
  const [form, setForm] = useState(initial);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const set = (key, value) => setForm((current) => ({ ...current, [key]: value }));
  const submit = async (event) => {
    event.preventDefault();
    setError("");
    setSaving(true);
    try {
      const saved = await apiFetch(`${endpoint}/tarifas`, { method: "PUT", body: { kind, ...form } });
      setForm(isRoute ? { origin: "", destination: "", amount: "" } : { amount: saved.amount });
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
      {isRoute && <>
        <Field label="Origen"><input className="form-control" required maxLength={255} readOnly={editing} value={form.origin} onChange={(event) => set("origin", event.target.value)} /></Field>
        <Field label="Destino"><input className="form-control" required maxLength={255} readOnly={editing} value={form.destination} onChange={(event) => set("destination", event.target.value)} /></Field>
      </>}
      <Field label={amountLabel || "Importe por ruta ($)"}>
        <input className="form-control" type="number" min="0.01" max="99999999.99" step="0.01" required
          value={form.amount} onChange={(event) => set("amount", event.target.value)} />
      </Field>
      <div className="col-12"><button className="btn btn-primary">{saving ? "Guardando…" : saveLabel || "Guardar importe por ruta"}</button></div>
    </fieldset>
  </form>;
}

function RatesScreen({ rates, editable }) {
  const [editing, setEditing] = useState(null);
  const data = rates.previous;
  const fixed = [
    { kind: "hourly", rate: "hourlyRate", label: "Hora extra", amountLabel: "Valor de la hora extra ($)", saveLabel: "Guardar valor por hora" },
    ...tripConcepts.map(({ kind, rate, label, unit }) => ({ kind, rate, label, amountLabel: `Valor por ${unit} ($)`, saveLabel: `Guardar tarifa de ${label.toLowerCase()}` })),
  ];
  return <>
    <div className="d-flex justify-content-between align-items-center gap-2 mb-4">
      <h1 className="h3 mb-0">Tarifas de viáticos</h1>
      <Link className="btn btn-outline-secondary" to={path}>Volver a Viáticos</Link>
    </div>
    <DataError error={rates.error} retry={rates.refresh} />
    {rates.loading && <p role="status">Cargando tarifas…</p>}
    {data && <>
      {editable ? <div className="row g-3 mb-4">
        {fixed.map(({ rate, ...item }) => <div className="col-sm-6 col-xl-3" key={item.kind}>
          <RateForm {...item} initial={{ amount: data[rate] ?? "" }} onSave={rates.refresh} />
        </div>)}
        <div className="col-12">
          <RateForm key={editing ? routeLabel(editing) : "new"} label={editing ? "Editar importe por ruta" : "Nuevo importe por ruta"}
            editing={Boolean(editing)} initial={editing || { origin: "", destination: "", amount: "" }} onSave={() => {
              setEditing(null);
              rates.refresh();
            }} />
          {editing && <button type="button" className="btn btn-link px-0" onClick={() => setEditing(null)}>Volver a nueva tarifa</button>}
        </div>
      </div> : <ul>{fixed.map(({ rate, label }) => <li key={rate}>{label} · {formatAmount(data[rate])}</li>)}</ul>}
      <div className="card shadow-sm table-responsive">
        <table className="table align-middle mb-0">
          <thead><tr><th>Origen</th><th>Destino</th><th>Importe por ruta</th><th>Acciones</th></tr></thead>
          <tbody>
            {data.allowances.map((rate) => <tr key={JSON.stringify([rate.origin, rate.destination])}>
              <td>{rate.origin}</td><td>{rate.destination}</td><td>{formatAmount(rate.amount)}</td>
              <td>{editable && <button type="button" className="btn btn-sm btn-outline-secondary" onClick={() => setEditing(rate)}>Editar</button>}</td>
            </tr>)}
            {!data.allowances.length && <tr><td colSpan={4} className="text-muted">Todavía no hay importes por ruta configurados.</td></tr>}
          </tbody>
        </table>
      </div>
    </>}
  </>;
}

const emptyForm = {
  driverId: "", occurredAt: "", kind: "allowance", tripId: "", tripDate: "",
  hours: "", hoursWorkedOn: "", notes: "", adjustmentAmount: "",
  mealCount: "", overnightCount: "", presenceHours: "",
};
const emptyListFilters = { driverId: "", kind: "" };
const defaultFilters = () => ({ month: today().slice(0, 7), ...emptyListFilters });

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
          {["allowance", "hours", "trip_adjustment"].map((kind) => <option key={kind} value={kind}>{types[kind]}</option>)}
        </select>
      </Field>
    </div>
    <button className="btn btn-sm btn-outline-secondary mt-3 align-self-start" type="button"
      onClick={() => setFilters({ ...emptyListFilters, month: filters.month })}>Limpiar filtros</button>
  </RecordFilters>;
}

function EntrySummary({ entries }) {
  const totals = entries.reduce((sum, entry) => {
    sum.hours += Math.round(Number(entry.periodHours ?? entry.hours ?? 0) * 100);
    sum.amount += Math.round(Number(entry.periodAmount ?? entry.amount) * 100);
    return sum;
  }, { hours: 0, amount: 0 });
  const metrics = [
    ["Entradas", entries.length],
    ["Horas registradas", duration.format(totals.hours / 100)],
    ["Importe total", formatAmount(totals.amount / 100)],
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

function TripReview({ month, driverId, editable }) {
  const [status, setStatus] = useState("unresolved");
  const [decision, setDecision] = useState(null);
  const [reason, setReason] = useState("");
  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState("");
  const trips = useData(month ? `${endpoint}/revision?month=${encodeURIComponent(month)}` : null);
  const rows = (trips.data || []).filter((trip) => !driverId || trip.driverId === driverId);
  const missing = rows.filter((trip) => !trip.entry && !trip.decision);
  const visible = status === "unresolved" ? missing : rows;
  const tripStatuses = { pending: "Pendiente", in_progress: "En curso", completed: "Completado", cancelled: "Cancelado" };
  const save = async (event) => {
    event.preventDefault();
    setSaving(true);
    setSaveError("");
    try {
      await apiFetch(`${endpoint}/revision/${encodeURIComponent(decision.id)}`, {
        method: "PUT", body: { action: decision.decision ? "reopen" : "waive", reason },
      });
      setDecision(null);
      trips.refresh();
    } catch (error) {
      setSaveError(error.message);
    } finally {
      setSaving(false);
    }
  };
  const openDecision = (trip) => {
    setReason("");
    setSaveError("");
    setDecision(trip);
  };
  return <>
    <RecordListHeader title="Revisión de viajes" onRefresh={trips.refresh}>
      <Link className="btn btn-outline-secondary" to={path}>Volver a Viáticos</Link>
    </RecordListHeader>
    <p>Mes {month || "sin seleccionar"}</p>
    <div className="mb-3">
      <Field label="Ver viajes" className="d-inline-block">
        <select className="form-select" value={status} onChange={(event) => setStatus(event.target.value)}>
          <option value="unresolved">Sin registrar</option><option value="all">Todos</option>
        </select>
      </Field>
    </div>
    <DataError error={trips.error} retry={trips.refresh} />
    {trips.loading && <p role="status">Cargando viajes…</p>}
    {trips.data && <>
      <p className="text-muted">
        {missing.length} sin registrar · {rows.filter((trip) => trip.entry).length} registrados · {rows.filter((trip) => trip.decision).length} sin importe por ruta
      </p>
      <div className="card shadow-sm table-responsive">
        <table className="table align-middle mb-0">
          <thead><tr><th>Viaje</th><th>Chofer</th><th>Estado del viaje</th><th>Revisión</th><th>Tarifa actual</th><th>Acciones</th></tr></thead>
          <tbody>
            {visible.map((trip) => <tr key={trip.id}>
              <td><Link to={`/viajes/${trip.id}`}>{tripLabel(trip)}</Link></td>
              <td>{trip.driver?.fullName || "—"}</td>
              <td>{tripStatuses[trip.status] || trip.status}</td>
              <td>{trip.entry ? "Registrado" : trip.decision ? "Sin importe por ruta" : "Sin registrar"}{trip.decision &&
                <small className="d-block text-muted">{trip.decision.reason} · {trip.decision.authorName}</small>}</td>
              <td>{trip.allowanceRate == null ? "Sin tarifa" : formatAmount(trip.allowanceRate)}</td>
              <td>{editable && !trip.entry && <div className="d-flex flex-wrap gap-1">
                {!trip.decision && (trip.allowanceRate != null
                  ? <Link className="btn btn-sm btn-outline-primary" to={`${path}/nuevo?${new URLSearchParams({
                    driverId: trip.driverId, date: trip.departureAt, tripId: trip.id,
                  })}`}>Cargar importe por ruta</Link>
                  : <Link className="btn btn-sm btn-outline-secondary" to={`${path}/tarifas`}>Ver tarifas</Link>)}
                <button type="button" className="btn btn-sm btn-outline-secondary" onClick={() => openDecision(trip)}>
                  {trip.decision ? "Reabrir revisión" : "Marcar sin importe por ruta"}
                </button>
              </div>}</td>
            </tr>)}
            {!visible.length && <tr><td colSpan={6} className="text-muted">No hay viajes que coincidan.</td></tr>}
          </tbody>
        </table>
      </div>
    </>}
    {decision && <Modal show onHide={() => setDecision(null)} aria-labelledby="trip-review-dialog-title">
      <Modal.Header closeButton closeLabel="Cerrar"><Modal.Title id="trip-review-dialog-title">
        {decision.decision ? "Reabrir revisión" : "Marcar sin importe por ruta"}
      </Modal.Title></Modal.Header>
      <Modal.Body>
        <p>{tripLabel(decision)}</p>
        {saveError && <p className="text-danger" role="alert">{saveError}</p>}
        <form onSubmit={save}>
          {!decision.decision && <Field label="Motivo" className="d-block mb-3">
            <textarea className="form-control" value={reason} maxLength={2000} required onChange={(event) => setReason(event.target.value)} />
          </Field>}
          <button className="btn btn-primary" disabled={saving || (!decision.decision && !reason.trim())}>
            {saving ? "Guardando…" : decision.decision ? "Reabrir" : "Confirmar"}
          </button>
        </form>
      </Modal.Body>
    </Modal>}
  </>;
}

function EntryDetail({ id, editable, onClose, onCorrected }) {
  const entry = useData(`${endpoint}/${encodeURIComponent(id)}`);
  const [form, setForm] = useState({ amount: "", reason: "" });
  const [requestId, setRequestId] = useState(() => crypto.randomUUID());
  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState("");
  const row = entry.previous;
  const history = row?.corrections || [];
  const corrected = (Math.round(Number(row?.amount) * 100) + history.reduce((sum, item) => sum + Math.round(Number(item.amount) * 100), 0)) / 100;
  const time = new Intl.DateTimeFormat("es-UY", { dateStyle: "short", timeStyle: "short", timeZone: "America/Montevideo" });
  const submit = async (event) => {
    event.preventDefault();
    setSaving(true);
    setSaveError("");
    try {
      await apiFetch(`${endpoint}/${encodeURIComponent(id)}/correcciones`, { method: "POST", body: { ...form, requestId } });
      setRequestId(crypto.randomUUID());
      setForm({ amount: "", reason: "" });
      entry.refresh();
      onCorrected();
      toast.success("Corrección registrada.");
    } catch (error) {
      setSaveError(error.message);
    } finally {
      setSaving(false);
    }
  };
  return <Modal show onHide={onClose} size="lg" centered aria-labelledby="entry-detail-title">
    <Modal.Header closeButton closeLabel="Cerrar"><Modal.Title id="entry-detail-title">Detalle de la entrada</Modal.Title></Modal.Header>
    <Modal.Body>
      <DataError error={entry.error} retry={entry.refresh} />
      {entry.loading && <p role="status">Cargando detalle…</p>}
      {row && <>
        <p><strong>{row.driver?.fullName}</strong> · {types[row.kind]} · {formatDate(row.occurredAt)}</p>
        {row.trip && <p>{tripLabel(row.trip)}</p>}
        {row.hoursWorkedOn && <p>Fecha de las horas {formatDate(row.hoursWorkedOn)}</p>}
        <ul className="list-unstyled">
          {row.allowanceAmount != null && <li>Importe por ruta · {formatAmount(row.allowanceAmount)}</li>}
          {tripConcepts.filter(({ field }) => Number(row[field]) > 0).map(({ field, label, rate, unit }) =>
            <li key={field}>{label} · {duration.format(row[field])} × {formatAmount(row[rate])} por {unit} · {formatAmount(subtotal(row[field], row[rate]))}</li>)}
          {row.hours != null && <li>Hora extra · {duration.format(row.hours)} h · {formatAmount(subtotal(row.hours, row.hourlyRate))}</li>}
        </ul>
        <dl className="row mb-3">
          <dt className="col-7">Importe original</dt><dd className="col-5">{formatAmount(row.amount)}</dd>
          <dt className="col-7">Total con correcciones</dt><dd className="col-5">{formatAmount(corrected)}</dd>
        </dl>
        <h3 className="h6">Historial de correcciones</h3>
        {history.length > 0 ? <div className="table-responsive"><table className="table table-sm">
          <thead><tr><th>Fecha</th><th>Autor</th><th>Motivo</th><th>Diferencia</th></tr></thead>
          <tbody>{history.map((item) => <tr key={item.id}>
            <td>{time.format(new Date(item.createdAt))}</td><td>{item.authorName}</td>
            <td className="text-break">{item.reason}</td><td>{formatAmount(item.amount)}</td>
          </tr>)}</tbody>
        </table></div> : <p className="text-muted">Todavía no hay correcciones.</p>}
        {editable && <form onSubmit={submit}>
          {saveError && <p className="text-danger" role="alert">{saveError}</p>}
          <fieldset className="row g-3" disabled={saving || entry.loading}>
            <Field label="Diferencia ($)">
              <input className="form-control" type="number" min="-99999999.99" max="99999999.99" step="0.01" required
                value={form.amount} onChange={(event) => setForm({ ...form, amount: event.target.value })} />
              <span className="form-text">Usá un valor negativo para descontar del importe.</span>
            </Field>
            <Field label="Motivo" className="col-12">
              <textarea className="form-control" rows="2" required maxLength={2000}
                value={form.reason} onChange={(event) => setForm({ ...form, reason: event.target.value })} />
            </Field>
            <div className="col-12"><button className="btn btn-primary" disabled={!Number(form.amount) || !form.reason.trim()}>
              {saving ? "Guardando…" : "Registrar corrección"}
            </button></div>
          </fieldset>
        </form>}
      </>}
    </Modal.Body>
  </Modal>;
}

export default function DriverEntriesPage() {
  const { canWrite } = useAuth();
  const editable = canWrite("driver_entries.manage");
  const [params] = useSearchParams();
  const createScreen = useMatch(`${path}/nuevo`);
  const prefill = createScreen && params.get("tripId") && params.get("driverId") && params.get("date");
  const editor = useRecordEditor(path, endpoint, {
    canCreate: editable,
    canUpdate: false,
    emptyForm: prefill ? {
      ...emptyForm, driverId: params.get("driverId"), occurredAt: params.get("date"), tripId: params.get("tripId"),
    } : emptyForm,
  });
  const ratesScreen = useMatch(`${path}/tarifas`);
  const reviewScreen = useMatch(`${path}/revision`);
  const [detailId, setDetailId] = useState("");
  const [downloading, setDownloading] = useState(false);
  const [downloadError, setDownloadError] = useState("");
  const [filters, setFilters] = useState(defaultFilters);
  const { month } = filters;
  const entries = useData(!editor.isForm && !ratesScreen && !reviewScreen && month ? `${endpoint}?month=${month}` : null);
  const rates = useData((editor.isForm && editor.allowed) || ratesScreen ? `${endpoint}/tarifas` : null);
  const needsDrivers = (editor.isForm && editor.allowed) || (!editor.isForm && !ratesScreen && !reviewScreen);
  const drivers = useData(needsDrivers ? "/api/choferes" : null);

  if (ratesScreen) return <RatesScreen rates={rates} editable={editable} />;
  if (reviewScreen) return <TripReview month={params.get("month") || month} driverId={params.get("driverId")} editable={editable} />;
  if (editor.recordId) return <Navigate to={path} replace />;
  if (editor.isForm) return <RecordFormScreen editor={editor} createTitle="Nueva Entrada">
    <DataError error={drivers.error} retry={drivers.refresh} />
    <DataError error={rates.error} retry={rates.refresh} />
    {(drivers.loading || rates.loading) && <p role="status">Cargando datos del formulario…</p>}
    {drivers.data && rates.previous && <EntryForm key={editor.key} editor={editor} drivers={drivers.data} rates={rates.previous}
        ratesLoading={rates.loading} refreshRates={rates.refresh}
        onSaved={(savedMonth) => {
          setFilters((current) => ({ ...current, month: savedMonth }));
          entries.refresh();
        }} />}
  </RecordFormScreen>;

  const rows = entries.data || [];
  const driverNames = new Map((drivers.data || []).map((driver) => [driver.id, driver.fullName]));
  for (const entry of rows) {
    if (!driverNames.has(entry.driverId)) driverNames.set(entry.driverId, entry.driver?.fullName || "Chofer sin nombre");
  }
  if (filters.driverId && !driverNames.has(filters.driverId)) driverNames.set(filters.driverId, "Chofer seleccionado");
  const driverOptions = [...driverNames].sort((a, b) => a[1].localeCompare(b[1], "es"));
  const filteredEntries = rows.filter((entry) =>
    (!filters.driverId || entry.driverId === filters.driverId)
    && (!filters.kind || entry.kind === filters.kind || (filters.kind === "allowance" && entry.kind === "allowance_hours"))
  );
  const downloadClose = async () => {
    setDownloading(true);
    setDownloadError("");
    try {
      const query = new URLSearchParams({ month });
      if (filters.driverId) query.set("driverId", filters.driverId);
      if (filters.kind) query.set("kind", filters.kind);
      const file = await apiFetch(`${endpoint}/cierre?${query}`, {
        responseType: "blob",
        headers: { Accept: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" },
      });
      const url = URL.createObjectURL(file);
      const link = document.createElement("a");
      link.href = url;
      link.download = `viaticos-cierre-${month}.xlsx`;
      link.click();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
    } catch (error) {
      setDownloadError(error.message);
    } finally {
      setDownloading(false);
    }
  };
  return <>
    <RecordListHeader title="Viáticos" createLabel="Nueva Entrada" canCreate={editable} onCreate={() => editor.open()} onRefresh={entries.refresh}>
      <Link className="btn btn-outline-primary" to={`${path}/tarifas`}>Tarifas</Link>
      {month && <Link className="btn btn-outline-primary" to={`${path}/revision?${new URLSearchParams({ month, driverId: filters.driverId })}`}>Revisar viajes</Link>}
      <button type="button" className="btn btn-outline-primary" disabled={!month || downloading} onClick={downloadClose}>
        {downloading ? "Preparando Excel…" : "Descargar cierre"}
      </button>
    </RecordListHeader>
    <EntryFilters filters={filters} drivers={driverOptions} setFilters={setFilters} />
    {!month && <p className="text-muted">Seleccioná un mes para ver las entradas.</p>}
    {downloadError && <p className="text-danger" role="alert">{downloadError}</p>}
    <DataError error={entries.error} retry={entries.refresh} />
    {entries.loading && <p role="status">Cargando registros…</p>}
    {entries.data && <>
      <EntrySummary entries={filteredEntries} />
      <div className="card shadow-sm table-responsive">
      <table className="table align-middle mb-0">
        <thead><tr><th>Fecha</th><th>Chofer</th><th>Tipo de ingreso</th><th>Viaje</th><th>Horas</th><th>Importe</th><th>Observaciones</th><th>Acciones</th></tr></thead>
        <tbody>
          {filteredEntries.map((entry) => <tr key={entry.id}>
            <td>{formatDate(entry.occurredAt)}{entry.hoursWorkedOn && entry.hoursWorkedOn !== entry.occurredAt &&
              <small className="d-block text-muted">Horas {formatDate(entry.hoursWorkedOn)}</small>}</td>
            <td>{entry.driver?.fullName}</td><td>{types[entry.kind]}</td>
            <td>{entry.trip ? tripLabel(entry.trip) : "—"}</td><td>{entry.hours != null ? entry.periodHours ?? entry.hours : "—"}</td>
            <td>{formatAmount(entry.periodAmount ?? entry.amount)}{entry.correctionCount > 0 &&
              <small className="d-block text-muted">{entry.correctionCount} {entry.correctionCount === 1 ? "corrección" : "correcciones"}</small>}</td>
            <td>{entry.notes || "—"}</td>
            <td className="text-nowrap">
              <button type="button" className="btn btn-sm btn-outline-secondary" onClick={() => setDetailId(entry.id)}>
                {editable ? "Ver o corregir" : "Ver detalle"}
              </button>
            </td>
          </tr>)}
          {!filteredEntries.length && <tr><td colSpan={8} className="text-muted">No hay entradas que coincidan con los filtros.</td></tr>}
        </tbody>
      </table>
      </div>
    </>}
    {detailId && <EntryDetail id={detailId} editable={editable} onClose={() => setDetailId("")} onCorrected={entries.refresh} />}
  </>;
}
