import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useNavigate, useParams } from "react-router-dom";
import { toast } from "react-toastify";
import { useAuth } from "../../context/useAuth";
import { apiFetch } from "../../services/api";
import { confirmToast } from "../ConfirmationToast";
import FormField from "../FormField";
import { RecordFilters, RecordFormScreen, RecordListHeader } from "./RecordScreens";
import useRecordEditor from "./useRecordEditor";
import { createGuideAttempt, isGuideAbort, uploadTripGuide } from "../../services/tripGuides";
import TripGuideFileField from "../trips/TripGuideFileField";
import TripGuideModal from "../trips/TripGuideModal";
import TripGuidesPanel from "../trips/TripGuidesPanel";
import useTripGuideCompletion from "../trips/useTripGuideCompletion";
import WorkOrderTypesField from "../workshop/WorkOrderTypesField";

const statuses = {
  pending: "Pendiente",
  in_progress: "En curso",
  completed: "Completado",
  cancelled: "Cancelado",
};
const fail = (value) =>
  toast.error(value.message || "No se pudo completar la solicitud.");
const dateValue = (value) => (value ? String(value).slice(0, 10) : "");
const displayDate = (value) => {
  const [year, month, day] = dateValue(value).split("-");
  return year ? `${day}/${month}/${year}` : "-";
};
const emptyTrip = {
  customerId: "",
  trailerVehicleId: "",
  truckVehicleId: "",
  driverId: "",
  origin: "",
  destination: "",
  departureAt: "",
  unloadingAt: "",
  arrivalAt: "",
  cargoType: "refrigerated",
  containerNumber: "",
  rotation: "",
  notes: "",
  status: "pending",
};
const emptyWorkOrder = {
  vehicleId: "",
  checkInAt: "",
  checkOutAt: "",
  workTypes: [],
  odometer: "",
  description: "",
};
const tripToForm = (trip) => ({
  customerId: trip.customerId || "",
  trailerVehicleId: trip.trailerVehicleId || "",
  truckVehicleId: trip.truckVehicleId || "",
  driverId: trip.driverId || "",
  origin: trip.origin || "",
  destination: trip.destination || "",
  departureAt: dateValue(trip.departureAt),
  unloadingAt: dateValue(trip.unloadingAt),
  arrivalAt: dateValue(trip.arrivalAt),
  cargoType: trip.cargoType || "refrigerated",
  containerNumber: trip.containerNumber || "",
  rotation: trip.rotation || "",
  notes: trip.notes || "",
  status: trip.status,
});
const workOrderToForm = (order) => ({
  vehicleId: order.vehicleId,
  checkInAt: dateValue(order.checkInAt),
  checkOutAt: dateValue(order.checkOutAt),
  workTypes: order.workTypes ?? null,
  odometer: order.odometer ?? "",
  description: order.description || "",
});
const workOrderTypeSummary = (order) => order.workTypes?.length
  ? order.workTypes.join(" · ")
  : order.type?.trim() || "Sin especificar";
const matchesWorkType = (label, previous) => label.localeCompare(previous, "es", { sensitivity: "base" }) === 0;
const createIdempotencyKey = () =>
  window.crypto?.randomUUID?.() ||
  `${Date.now()}-${Math.random().toString(16).slice(2)}`;
const emptyFilters = {
  origin: "",
  destination: "",
  customerId: "",
  trailerVehicleId: "",
  truckVehicleId: "",
  dateExact: "",
  dateFrom: "",
  dateTo: "",
};
const emptyWorkOrderFilters = {
  search: "",
  vehicleId: "",
  status: "",
  dateExact: "",
  dateFrom: "",
  dateTo: "",
};

const useCollection = (endpoint, enabled = true) => {
  const [items, setItems] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);
  const refresh = useCallback(async () => {
    if (!enabled) return;
    setLoading(true);
    setError(null);
    try {
      setItems(await apiFetch(endpoint));
    } catch (value) {
      setError(value);
      fail(value);
    } finally {
      setLoading(false);
    }
  }, [enabled, endpoint]);
  useEffect(() => {
    refresh();
  }, [refresh]);
  return { items, loading: enabled && loading, error, refresh };
};

export function TripsPage() {
  const navigate = useNavigate();
  const { hasPermission, canWrite } = useAuth();
  const trips = useCollection("/api/viajes");
  const customers = useCollection("/api/clientes", hasPermission("customers.read"));
  const vehicles = useCollection("/api/vehiculos", hasPermission("vehicles.read"));
  const drivers = useCollection("/api/choferes", hasPermission("drivers.read"));
  const canCreate = canWrite("trips.create");
  const canUpdate = canWrite("trips.update");
  const canCancel = canWrite("trips.cancel");
  const editor = useRecordEditor("/viajes", "/api/viajes", {
    canCreate, canUpdate, emptyForm: emptyTrip, toForm: tripToForm,
  });
  const { editing, form, setForm } = editor;
  const idempotencyKey = useRef(null);
  const [submissionKey, setSubmissionKey] = useState(null);
  const isSubmitting = submissionKey === editor.key;
  const submitLock = useRef(null);
  const [creation, setCreation] = useState(null);
  const createdTrip = creation?.routeKey === editor.key ? creation.trip : null;
  const [guideSelection, setGuideSelection] = useState(null);
  const guideAttempt = guideSelection?.routeKey === editor.key ? guideSelection.attempt : null;
  const guideSelectionError = guideSelection?.routeKey === editor.key ? guideSelection.error : "";
  const [uploadStatus, setUploadStatus] = useState(null);
  const guideError = uploadStatus?.routeKey === editor.key ? uploadStatus.error : "";
  const guideStage = uploadStatus?.routeKey === editor.key ? uploadStatus.stage : "";
  const guideCompletion = useTripGuideCompletion(editor.key);
  useEffect(() => () => submitLock.current?.abort(), [editor.key]);
  const [truckAssignments, setTruckAssignments] = useState({});
  const [filters, setFilters] = useState(emptyFilters);

  const availableTrucks = useMemo(
    () =>
      vehicles.items.filter(
        (vehicle) => vehicle.type === "truck" && vehicle.status === "available",
      ),
    [vehicles.items],
  );
  const availableTrailers = useMemo(
    () =>
      vehicles.items.filter(
        (vehicle) =>
          vehicle.type === "trailer" && vehicle.status === "available",
      ),
    [vehicles.items],
  );
  const activeDrivers = useMemo(
    () => drivers.items.filter((driver) => driver.status === "active"),
    [drivers.items],
  );
  const activeCustomers = useMemo(
    () => customers.items.filter((customer) => customer.status === "active"),
    [customers.items],
  );
  const filteredTrips = useMemo(
    () =>
      trips.items.filter((trip) => {
        const includes = (value, filter) =>
          !filter ||
          String(value || "")
            .toLowerCase()
            .includes(filter.toLowerCase());
        const departureAt = dateValue(trip.departureAt);
        if (
          !includes(trip.origin, filters.origin) ||
          !includes(trip.destination, filters.destination)
        )
          return false;
        if (filters.customerId && trip.customerId !== filters.customerId)
          return false;
        if (
          filters.trailerVehicleId &&
          trip.trailerVehicleId !== filters.trailerVehicleId
        )
          return false;
        if (
          filters.truckVehicleId &&
          trip.truckVehicleId !== filters.truckVehicleId
        )
          return false;
        if (filters.dateExact && departureAt !== filters.dateExact)
          return false;
        if (
          !filters.dateExact &&
          filters.dateFrom &&
          departureAt < filters.dateFrom
        )
          return false;
        if (
          !filters.dateExact &&
          filters.dateTo &&
          departureAt > filters.dateTo
        )
          return false;
        return true;
      }),
    [trips.items, filters],
  );
  const refresh = async () => {
    await Promise.all([
      trips.refresh(),
      customers.refresh(),
      vehicles.refresh(),
      drivers.refresh(),
    ]);
  };

  const set = (field, value) =>
    setForm((current) => ({ ...current, [field]: value }));
  const setFilter = (field, value) =>
    setFilters((current) => ({ ...current, [field]: value }));
  const selectOptions = (items, selectedId) =>
    items.some((item) => item.id === selectedId)
      ? items
      : [...items, ...vehicles.items.filter((item) => item.id === selectedId)];
  const customersForForm = activeCustomers.some(
    (item) => item.id === form.customerId,
  )
    ? activeCustomers
    : [
        ...activeCustomers,
        ...customers.items.filter((item) => item.id === form.customerId),
      ];
  const trailersForForm = selectOptions(
    availableTrailers,
    form.trailerVehicleId,
  );
  const trucksForForm = selectOptions(availableTrucks, form.truckVehicleId);

  const prepare = () => ({
    ...form,
    truckVehicleId: form.truckVehicleId || null,
    unloadingAt: form.unloadingAt || null,
    arrivalAt: form.arrivalAt || null,
    containerNumber:
      form.cargoType === "container" ? form.containerNumber : null,
  });
  const selectGuide = (file) => {
    setUploadStatus(null);
    try { setGuideSelection({ routeKey: editor.key, attempt: file ? createGuideAttempt(file) : null, error: "" }); }
    catch (error) { setGuideSelection({ routeKey: editor.key, attempt: null, error: error.message }); }
  };
  const performSubmit = async ({ signal, skipGuide = false, throwErrors = false } = {}) => {
    if (submitLock.current && !submitLock.current.signal.aborted) return;
    const operation = new AbortController(); submitLock.current = operation;
    const abort = () => operation.abort();
    signal?.addEventListener("abort", abort, { once: true });
    if (signal?.aborted) operation.abort();
    setSubmissionKey(editor.key);
    setUploadStatus(null);
    let savedTrip = createdTrip;
    try {
      const body = prepare();
      if (editing) {
        if (guideAttempt && !skipGuide) {
          await uploadTripGuide(editing.id, guideAttempt, { signal: operation.signal, onStage: (stage) => setUploadStatus({ routeKey: editor.key, stage }) });
          guideCompletion.saved();
        }
        if (!signal) toast.info("Actualizando viaje...");
        await apiFetch(`/api/viajes/${editing.id}`, { method: "PUT", body, signal: operation.signal });
        toast.success("Viaje actualizado.");
      } else {
        if (!savedTrip) {
          if (idempotencyKey.current?.routeKey !== editor.key) {
            idempotencyKey.current = { routeKey: editor.key, value: createIdempotencyKey() };
          }
          savedTrip = await apiFetch("/api/viajes", {
            method: "POST", headers: { "Idempotency-Key": idempotencyKey.current.value },
            body: { ...body, status: "pending" }, signal: operation.signal,
          });
          if (operation.signal.aborted) return;
          setCreation({ routeKey: editor.key, trip: savedTrip });
          // The trip exists even if its attachment fails or the user goes Back.
          // Keep the retained list/resource collections in sync immediately.
          Promise.all([trips.refresh(), vehicles.refresh()]);
        }
        if (guideAttempt && !skipGuide) await uploadTripGuide(savedTrip.id, guideAttempt, {
          signal: operation.signal, onStage: (stage) => setUploadStatus({ routeKey: editor.key, stage }),
        });
        idempotencyKey.current = null;
        toast.success(guideAttempt?.confirmed ? "Viaje creado con guía adjunta. El remolque quedó En viaje." : "Viaje creado. El remolque quedó En viaje.");
      }
      if (operation.signal.aborted) return;
      editor.close();
      await refresh();
    } catch (value) {
      if (isGuideAbort(value) || operation.signal.aborted) return;
      const message = !editing && savedTrip ? `El viaje ya está creado. No se pudo adjuntar la guía: ${value.message}`
        : guideAttempt?.confirmed ? `La guía quedó adjunta, pero no se guardaron los cambios del viaje. ${value.message}` : value.message;
      setUploadStatus({ routeKey: editor.key, error: message });
      if (throwErrors) throw value;
      toast.error(message);
    } finally {
      signal?.removeEventListener("abort", abort);
      if (submitLock.current === operation) { submitLock.current = null; setSubmissionKey(null); }
    }
  };
  const submit = async (event) => {
    event.preventDefault();
    if (guideSelectionError || isSubmitting) return;
    if (editing && form.status === "completed" && editing.status !== "completed" && !guideAttempt) {
      await guideCompletion.request(editing, (signal) => performSubmit({ signal, skipGuide: true, throwErrors: true }));
    } else await performSubmit();
  };
  const updateTrip = async (id, body, message, signal) => {
    if (!signal) toast.info("Actualizando viaje...");
    await apiFetch(`/api/viajes/${id}`, { method: "PUT", body, signal });
    toast.success(message);
    await refresh();
  };
  const assignTruck = (trip) => {
    const truckVehicleId = truckAssignments[trip.id];
    if (!truckVehicleId) return toast.error("Selecciona un camion disponible.");
    updateTrip(trip.id, { truckVehicleId }, "Camion asignado.").catch(fail);
  };
  const start = (trip) => {
    const truckVehicleId = trip.truckVehicleId || truckAssignments[trip.id];
    if (!truckVehicleId)
      return toast.error("Asigna un camion antes de iniciar el viaje.");
    updateTrip(
      trip.id,
      { truckVehicleId, status: "in_progress" },
      "Viaje iniciado. Camion y remolque quedaron En viaje.",
    ).catch(fail);
  };
  const complete = (trip) =>
    guideCompletion.request(trip, (signal) => updateTrip(
      trip.id,
      { status: "completed", arrivalAt: new Date().toISOString().slice(0, 10) },
      "Viaje completado. Las unidades fueron liberadas.",
      signal,
    ));
  const cancel = (trip) =>
    confirmToast(
      `¿Cancelar el viaje ${trip.rotation ? `Virada ${trip.rotation} · ` : ""}${trip.origin} - ${trip.destination}?`,
      async () => {
        try {
          await apiFetch(`/api/viajes/${trip.id}`, { method: "DELETE" });
          toast.success("Viaje cancelado. Las unidades fueron liberadas.");
          refresh();
        } catch (value) {
          fail(value);
        }
      },
    );

  const guideModal = guideCompletion.dialog && <TripGuideModal
    key={guideCompletion.dialog.trip.id} trip={guideCompletion.dialog.trip}
    onSaved={guideCompletion.saved} onComplete={guideCompletion.dialog.onComplete}
    onClose={() => { guideCompletion.close(); refresh(); }} />;
  if (editor.isForm) return (
    <RecordFormScreen editor={editor} createTitle="Nuevo viaje" editTitle="Editar viaje">
          <form className="card card-body shadow-sm" onSubmit={submit}>
            {createdTrip && <div className="alert alert-info" role="status">El viaje ya está creado. Reintentá solamente la guía o continuá sin adjuntarla; no se creará otro viaje.</div>}
            <fieldset disabled={isSubmitting || Boolean(createdTrip) || Boolean(guideCompletion.pendingTripId) || Boolean(guideCompletion.checkingTripId)}>
            <div className="mb-3">
              <label
                className="form-label small fw-semibold"
                htmlFor="trip-customer"
              >
                Cliente *
              </label>
              <select
                id="trip-customer"
                className="form-select"
                value={form.customerId}
                onChange={(event) => set("customerId", event.target.value)}
                required
              >
                <option value="">Seleccionar cliente</option>
                {customersForForm.map((customer) => (
                  <option key={customer.id} value={customer.id}>
                    {customer.name}
                  </option>
                ))}
              </select>
            </div>
            {customers.error && (
              <div className="alert alert-danger py-2" role="alert">
                No se pudo cargar la lista de clientes. Volvé a intentar con Actualizar.
              </div>
            )}
            {!customers.loading && !customers.error && !editing && activeCustomers.length === 0 && (
              <div className="alert alert-warning py-2" role="status">
                {customers.items.length
                  ? "Todos los clientes están inactivos. Para crear un viaje, activá un cliente o creá uno nuevo."
                  : "No hay clientes registrados. Creá uno antes de cargar un viaje."}{" "}
                <button
                  type="button"
                  className="btn btn-link p-0 align-baseline"
                  onClick={() => navigate("/clientes")}
                >
                  Ir a Clientes
                </button>
              </div>
            )}
            <div className="mb-3">
              <label
                className="form-label small fw-semibold"
                htmlFor="trip-trailer"
              >
                Remolque *
              </label>
              <select
                id="trip-trailer"
                className="form-select"
                value={form.trailerVehicleId}
                onChange={(event) =>
                  set("trailerVehicleId", event.target.value)
                }
                required
              >
                <option value="">Seleccionar remolque</option>
                {trailersForForm.map((vehicle) => (
                  <option key={vehicle.id} value={vehicle.id}>
                    {vehicle.licensePlate}
                  </option>
                ))}
              </select>
            </div>
            <div className="mb-3">
              <label
                className="form-label small fw-semibold"
                htmlFor="trip-truck"
              >
                Camión
              </label>
              <select
                id="trip-truck"
                className="form-select"
                value={form.truckVehicleId}
                onChange={(event) => set("truckVehicleId", event.target.value)}
              >
                <option value="">Sin asignar al planificar</option>
                {trucksForForm.map((vehicle) => (
                  <option key={vehicle.id} value={vehicle.id}>
                    {vehicle.licensePlate}
                  </option>
                ))}
              </select>
            </div>
            <div className="mb-3">
              <label
                className="form-label small fw-semibold"
                htmlFor="trip-driver"
              >
                Chofer *
              </label>
              <select
                id="trip-driver"
                className="form-select"
                value={form.driverId}
                onChange={(event) => set("driverId", event.target.value)}
                required
              >
                <option value="">Seleccionar chofer</option>
                {activeDrivers.map((driver) => (
                  <option key={driver.id} value={driver.id}>
                    {driver.fullName}
                  </option>
                ))}
              </select>
            </div>
            <div className="mb-3">
              <label
                className="form-label small fw-semibold"
                htmlFor="trip-origin"
              >
                Origen *
              </label>
              <input
                id="trip-origin"
                className="form-control"
                value={form.origin}
                onChange={(event) => set("origin", event.target.value)}
                required
              />
            </div>
            <div className="mb-3">
              <label
                className="form-label small fw-semibold"
                htmlFor="trip-destination"
              >
                Destino *
              </label>
              <input
                id="trip-destination"
                className="form-control"
                value={form.destination}
                onChange={(event) => set("destination", event.target.value)}
                required
              />
            </div>
            <div className="mb-3">
              <label
                className="form-label small fw-semibold"
                htmlFor="trip-loading-date"
              >
                Fecha de carga *
              </label>
              <input
                id="trip-loading-date"
                className="form-control"
                type="date"
                value={form.departureAt}
                onChange={(event) => set("departureAt", event.target.value)}
                required
              />
            </div>
            <div className="mb-3">
              <label
                className="form-label small fw-semibold"
                htmlFor="trip-unloading-date"
              >
                Fecha de descarga
              </label>
              <input
                id="trip-unloading-date"
                className="form-control"
                type="date"
                min={form.departureAt || undefined}
                value={form.unloadingAt}
                onChange={(event) => set("unloadingAt", event.target.value)}
              />
            </div>
            <div className="mb-3">
              <label
                className="form-label small fw-semibold"
                htmlFor="trip-cargo-type"
              >
                Tipo de carga *
              </label>
              <select
                id="trip-cargo-type"
                className="form-select"
                value={form.cargoType}
                onChange={(event) => set("cargoType", event.target.value)}
                required
              >
                <option value="refrigerated">Cámara de frío</option>
                <option value="container">Contenedor</option>
              </select>
            </div>
            {form.cargoType === "container" && (
              <div className="mb-3">
                <label
                  className="form-label small fw-semibold"
                  htmlFor="trip-container-number"
                >
                  Número de contenedor *
                </label>
                <input
                  id="trip-container-number"
                  className="form-control"
                  value={form.containerNumber}
                  onChange={(event) =>
                    set("containerNumber", event.target.value)
                  }
                  required
                />
              </div>
            )}
            <div className="mb-3">
              <label
                className="form-label small fw-semibold"
                htmlFor="trip-rotation"
              >
                Virada / rotación
              </label>
              <input
                id="trip-rotation"
                className="form-control"
                value={form.rotation}
                onChange={(event) => set("rotation", event.target.value)}
              />
            </div>
            <div className="mb-3">
              <label
                className="form-label small fw-semibold"
                htmlFor="trip-notes"
              >
                Notas
              </label>
              <textarea
                id="trip-notes"
                className="form-control"
                value={form.notes}
                onChange={(event) => set("notes", event.target.value)}
              />
            </div>
            {editing && (
              <>
                <div className="mb-3">
                  <label
                    className="form-label small fw-semibold"
                    htmlFor="trip-status"
                  >
                    Estado
                  </label>
                  <select
                    id="trip-status"
                    className="form-select"
                    value={form.status}
                    onChange={(event) => set("status", event.target.value)}
                  >
                    <option value="pending">Pendiente</option>
                    <option value="in_progress">En curso</option>
                    <option value="completed">Completado</option>
                    <option value="cancelled">Cancelado</option>
                  </select>
                </div>
                {form.status === "completed" && (
                  <div className="mb-3">
                    <label
                      className="form-label small fw-semibold"
                      htmlFor="trip-arrival-date"
                    >
                      Fecha de finalización
                    </label>
                    <input
                      id="trip-arrival-date"
                      className="form-control"
                      type="date"
                      value={form.arrivalAt}
                      onChange={(event) => set("arrivalAt", event.target.value)}
                    />
                  </div>
                )}
              </>
            )}
            </fieldset>
            {canUpdate ? <TripGuideFileField attempt={guideAttempt} onSelect={selectGuide} disabled={isSubmitting || Boolean(guideCompletion.pendingTripId) || Boolean(guideCompletion.checkingTripId)} error={guideSelectionError} />
              : <p className="small text-muted">Tu perfil permite crear viajes, pero no adjuntar guías.</p>}
            {guideAttempt?.confirmed && <div className="alert alert-success py-2" role="status">La guía ya quedó adjunta. Reintentar no vuelve a subirla; quitar la selección no elimina el archivo guardado.</div>}
            {guideError && <div className="alert alert-danger py-2" role="alert">{guideError}</div>}
            {guideStage && <div className="small text-muted mb-3" role="status">{({ preparing: "Preparando guía…", uploading: "Subiendo guía…", confirming: "Verificando guía…" })[guideStage]}</div>}
            <div className="d-flex flex-wrap gap-2">
              <button
                className="btn btn-primary"
                type="submit"
                disabled={isSubmitting || Boolean(guideSelectionError) || Boolean(guideCompletion.pendingTripId) || Boolean(guideCompletion.checkingTripId) || (!editing && !createdTrip && (customers.loading || customers.error || activeCustomers.length === 0))}
              >
                {isSubmitting
                  ? editing
                    ? "Guardando..."
                    : "Creando viaje..."
                  : createdTrip ? guideAttempt ? "Reintentar guía" : "Continuar sin guía" : editing
                    ? "Guardar cambios"
                    : "Crear viaje"}
              </button>
              <button
                type="button"
                className="btn btn-outline-secondary"
                onClick={editor.close}
                disabled={isSubmitting}
              >
                {createdTrip ? "Volver al listado" : "Cancelar"}
              </button>
            </div>
          </form>
          {editing && <TripGuidesPanel trip={editing} refreshKey={guideCompletion.revision} allowDelete disabled={isSubmitting || Boolean(guideCompletion.pendingTripId) || Boolean(guideCompletion.checkingTripId)} />}
          {guideModal}
    </RecordFormScreen>
  );
  return (
    <>
      <RecordListHeader title="Viajes" onRefresh={refresh} createLabel="Nuevo viaje" canCreate={canCreate} onCreate={() => editor.open()} />
      <div>
          <RecordFilters>
            <div className="row g-2">
              <div className="col-md-6">
                <label className="form-label small fw-semibold" htmlFor="trip-filter-origin">Origen</label>
                <input
                  id="trip-filter-origin"
                  className="form-control"
                  placeholder="Filtrar por origen"
                  value={filters.origin}
                  onChange={(event) => setFilter("origin", event.target.value)}
                />
              </div>
              <div className="col-md-6">
                <label className="form-label small fw-semibold" htmlFor="trip-filter-destination">Destino</label>
                <input
                  id="trip-filter-destination"
                  className="form-control"
                  placeholder="Filtrar por destino"
                  value={filters.destination}
                  onChange={(event) =>
                    setFilter("destination", event.target.value)
                  }
                />
              </div>
              <div className="col-md-6">
                <label className="form-label small fw-semibold" htmlFor="trip-filter-trailer">Remolque</label>
                <select
                  id="trip-filter-trailer"
                  className="form-select"
                  value={filters.trailerVehicleId}
                  onChange={(event) =>
                    setFilter("trailerVehicleId", event.target.value)
                  }
                >
                  <option value="">Todos los remolques</option>
                  {vehicles.items
                    .filter((item) => item.type === "trailer")
                    .map((item) => (
                      <option key={item.id} value={item.id}>
                        {item.licensePlate}
                      </option>
                    ))}
                </select>
              </div>
              <div className="col-md-6">
                <label className="form-label small fw-semibold" htmlFor="trip-filter-truck">Camión</label>
                <select
                  id="trip-filter-truck"
                  className="form-select"
                  value={filters.truckVehicleId}
                  onChange={(event) =>
                    setFilter("truckVehicleId", event.target.value)
                  }
                >
                  <option value="">Todos los camiones</option>
                  {vehicles.items
                    .filter((item) => item.type === "truck")
                    .map((item) => (
                      <option key={item.id} value={item.id}>
                        {item.licensePlate}
                      </option>
                    ))}
                </select>
              </div>
              <div className="col-md-4">
                <label className="form-label small mb-1">
                  Fecha de carga puntual
                </label>
                <input
                  className="form-control"
                  type="date"
                  value={filters.dateExact}
                  onChange={(event) =>
                    setFilter("dateExact", event.target.value)
                  }
                />
              </div>
              <div className="col-md-4">
                <label className="form-label small mb-1">Desde</label>
                <input
                  className="form-control"
                  type="date"
                  disabled={Boolean(filters.dateExact)}
                  value={filters.dateFrom}
                  onChange={(event) =>
                    setFilter("dateFrom", event.target.value)
                  }
                />
              </div>
              <div className="col-md-4">
                <label className="form-label small mb-1">Hasta</label>
                <input
                  className="form-control"
                  type="date"
                  disabled={Boolean(filters.dateExact)}
                  value={filters.dateTo}
                  onChange={(event) => setFilter("dateTo", event.target.value)}
                />
              </div>
            </div>
            <button
              className="btn btn-sm btn-outline-secondary mt-3 align-self-start"
              onClick={() => setFilters(emptyFilters)}
            >
              Limpiar filtros
            </button>
          </RecordFilters>
          <div className="card shadow-sm table-responsive">
            <table className="table mb-0">
              <thead>
                <tr>
                  <th>Ruta</th>
                  <th>Virada</th>
                  <th>Recursos</th>
                  <th>Carga</th>
                  <th>Estado</th>
                  <th>Guías</th>
                  <th>Acciones</th>
                </tr>
              </thead>
              <tbody>
                {filteredTrips.map((trip) => (
                  <tr key={trip.id}>
                    <td>
                      <strong>
                        {trip.origin} - {trip.destination}
                      </strong>
                      <br />
                      <small>
                        Carga: {displayDate(trip.departureAt)} · Descarga:{" "}
                        {displayDate(trip.unloadingAt)}
                      </small>
                    </td>
                    <td>{trip.rotation || "-"}</td>
                    <td>
                      {trip.trailer?.licensePlate || "-"}
                      <br />
                      {trip.truck?.licensePlate || "Sin camion"}
                    </td>
                    <td>
                      {trip.cargoType === "container"
                        ? `Contenedor ${trip.containerNumber}`
                        : "Camara de frio"}
                    </td>
                    <td>{statuses[trip.status]}</td>
                    <td><span className={`badge ${trip.hasGuide ? "text-bg-success" : "text-bg-secondary"}`}>{trip.hasGuide ? `${trip.guideCount || 1} adjunta${trip.guideCount > 1 ? "s" : ""}` : "Sin guía"}</span></td>
                    <td className="text-nowrap">
                      <button
                        className="btn btn-sm btn-outline-secondary me-1 mb-1"
                        onClick={() => navigate(`/viajes/${trip.id}`)}
                      >
                        Detalle
                      </button>
                      {canUpdate && trip.status === "pending" && !trip.truckVehicleId && (
                        <div className="d-flex gap-1 mb-1">
                          <select
                            className="form-select form-select-sm"
                            value={truckAssignments[trip.id] || ""}
                            onChange={(event) =>
                              setTruckAssignments({
                                ...truckAssignments,
                                [trip.id]: event.target.value,
                              })
                            }
                          >
                            <option value="">Camion</option>
                            {availableTrucks.map((truck) => (
                              <option key={truck.id} value={truck.id}>
                                {truck.licensePlate}
                              </option>
                            ))}
                          </select>
                          <button
                            className="btn btn-sm btn-outline-primary"
                            onClick={() => assignTruck(trip)}
                          >
                            Asignar
                          </button>
                        </div>
                      )}
                      {canUpdate && <button
                        className="btn btn-sm btn-outline-primary me-1 mb-1"
                        onClick={() => editor.open(trip.id)}
                      >
                        Editar
                      </button>}
                      {canUpdate && trip.status === "pending" && (
                        <button
                          className="btn btn-sm btn-success me-1 mb-1"
                          onClick={() => start(trip)}
                        >
                          Iniciar
                        </button>
                      )}
                      {canUpdate && trip.status === "in_progress" && (
                        <button
                          className="btn btn-sm btn-success me-1 mb-1"
                          onClick={() => complete(trip)}
                          disabled={guideCompletion.checkingTripId === trip.id || guideCompletion.pendingTripId === trip.id}
                        >
                          Completar
                        </button>
                      )}
                      {canCancel && !["completed", "cancelled"].includes(trip.status) && (
                        <button
                          className="btn btn-sm btn-outline-danger mb-1"
                          onClick={() => cancel(trip)}
                        >
                          Cancelar
                        </button>
                      )}
                    </td>
                  </tr>
                ))}
                {!filteredTrips.length && (
                  <tr>
                    <td colSpan="7" className="text-muted">
                      No hay viajes que coincidan con los filtros.
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
      </div>
      {guideModal}
    </>
  );
}

export function WorkOrdersPage() {
  const navigate = useNavigate();
  const { hasPermission, canWrite } = useAuth();
  const orders = useCollection("/api/ordenes-taller");
  const vehicles = useCollection("/api/vehiculos", hasPermission("vehicles.read"));
  const canCreate = canWrite("work_orders.create");
  const canUpdate = canWrite("work_orders.update");
  const editor = useRecordEditor("/taller", "/api/ordenes-taller", {
    canCreate, canUpdate, emptyForm: emptyWorkOrder, toForm: workOrderToForm,
  });
  const { editing: editingOrder, form, setForm } = editor;
  const typeCatalog = useCollection("/api/ordenes-taller/tipos", editor.isForm && editor.allowed);
  const legacyType = editingOrder?.type?.trim() || "";
  const suggestedTypes = legacyType ? typeCatalog.items.filter((type) => matchesWorkType(type, legacyType)) : [];
  const selectedTypes = form.workTypes ?? suggestedTypes;
  const requiresTypes = !editingOrder || Boolean(editingOrder.workTypes?.length || suggestedTypes.length);
  const [draftStatuses, setDraftStatuses] = useState({});
  const [filters, setFilters] = useState(emptyWorkOrderFilters);
  const filteredOrders = useMemo(
    () =>
      orders.items.filter((order) => {
        const searchable =
          `${order.vehicle?.licensePlate || ""} ${order.workTypes?.join(" ") || ""} ${order.type || ""} ${order.description || ""}`.toLowerCase();
        const checkInAt = dateValue(order.checkInAt);
        if (
          filters.search &&
          !searchable.includes(filters.search.toLowerCase())
        )
          return false;
        if (filters.vehicleId && order.vehicleId !== filters.vehicleId)
          return false;
        if (filters.status && order.status !== filters.status) return false;
        if (filters.dateExact && checkInAt !== filters.dateExact) return false;
        if (
          !filters.dateExact &&
          filters.dateFrom &&
          checkInAt < filters.dateFrom
        )
          return false;
        if (!filters.dateExact && filters.dateTo && checkInAt > filters.dateTo)
          return false;
        return true;
      }),
    [orders.items, filters],
  );
  const refresh = async () => {
    await Promise.all([orders.refresh(), vehicles.refresh()]);
  };
  const submit = async (event) => {
    event.preventDefault();
    if (requiresTypes && !selectedTypes.length) return toast.error("Seleccioná al menos un tipo de trabajo.");
    try {
      const { workTypes: _workTypes, ...fields } = form;
      await apiFetch(editingOrder ? `/api/ordenes-taller/${editingOrder.id}` : "/api/ordenes-taller", {
        method: editingOrder ? "PUT" : "POST",
        body: {
          ...fields,
          ...(selectedTypes.length ? { workTypes: selectedTypes } : {}),
          odometer: form.odometer ? Number(form.odometer) : null,
          checkOutAt: form.checkOutAt || null,
          ...(!editingOrder ? { status: "pending" } : {}),
        },
      });
      toast.success(editingOrder ? "Orden actualizada." : "Orden creada.");
      editor.close();
      refresh();
    } catch (value) {
      fail(value);
    }
  };
  const updateStatus = async (order) => {
    const status = draftStatuses[order.id] || order.status;
    toast.info("Actualizando orden de taller...");
    try {
      await apiFetch(`/api/ordenes-taller/${order.id}`, {
        method: "PUT",
        body: {
          status,
          ...(status === "completed"
            ? { checkOutAt: new Date().toISOString().slice(0, 10) }
            : {}),
        },
      });
      toast.success(
        status === "completed"
          ? "Orden completada. Se actualizó la disponibilidad del vehículo."
          : "Estado de orden actualizado.",
      );
      refresh();
    } catch (value) {
      fail(value);
    }
  };
  const cancel = (order) =>
    confirmToast("¿Cancelar esta orden de taller?", async () => {
      try {
        await apiFetch(`/api/ordenes-taller/${order.id}`, { method: "DELETE" });
        toast.success("Orden cancelada.");
        refresh();
      } catch (value) {
        fail(value);
      }
    });
  const setFilter = (field, value) =>
    setFilters((current) => ({ ...current, [field]: value }));
  if (editor.isForm) return (
    <RecordFormScreen editor={editor} createTitle="Nueva orden" editTitle="Editar orden">
          <form className="card card-body shadow-sm" onSubmit={submit}>
            <p className="small text-muted">Se puede registrar una reparación durante un viaje; la unidad seguirá figurando En viaje hasta que termine.</p>
            <FormField label="Vehículo *"><select
              className="form-select"
              value={form.vehicleId}
              onChange={(event) =>
                setForm({ ...form, vehicleId: event.target.value })
              }
              required
            >
              <option value="">Seleccionar vehículo</option>
              {vehicles.items
                .filter(
                  (vehicle) => vehicle.status !== "inactive" || vehicle.id === form.vehicleId,
                )
                .map((vehicle) => (
                  <option key={vehicle.id} value={vehicle.id}>
                    {vehicle.licensePlate}{vehicle.status === "in_trip" ? " · En viaje" : ""}
                  </option>
                ))}
            </select></FormField>
            <FormField label="Fecha de ingreso *"><input
              className="form-control"
              type="date"
              value={form.checkInAt}
              onChange={(event) =>
                setForm({ ...form, checkInAt: event.target.value })
              }
              required
            /></FormField>
            {editingOrder && <FormField label="Fecha de finalización"><input
              className="form-control"
              type="date"
              value={form.checkOutAt}
              onChange={(event) => setForm({ ...form, checkOutAt: event.target.value })}
            /></FormField>}
            <WorkOrderTypesField
              options={typeCatalog.items}
              selected={selectedTypes}
              onChange={(workTypes) => setForm((current) => ({ ...current, workTypes }))}
              catalog={typeCatalog}
              legacyType={editingOrder?.workTypes?.length || suggestedTypes.length ? "" : legacyType}
            />
            <FormField label="Odómetro (km)"><input
              className="form-control"
              type="number"
              min="0"
              value={form.odometer}
              onChange={(event) =>
                setForm({ ...form, odometer: event.target.value })
              }
            /></FormField>
            <FormField label="Descripción del trabajo *"><textarea
              className="form-control"
              value={form.description}
              onChange={(event) =>
                setForm({ ...form, description: event.target.value })
              }
              required
            /></FormField>
            <div className="d-flex flex-wrap gap-2">
              <button className="btn btn-primary" disabled={typeCatalog.loading || (!editingOrder && !typeCatalog.items.length)}>{editingOrder ? "Guardar cambios" : "Crear orden"}</button>
              <button type="button" className="btn btn-outline-secondary" onClick={editor.close}>Cancelar</button>
            </div>
          </form>
    </RecordFormScreen>
  );
  return (
    <>
      <RecordListHeader title="Órdenes de taller" onRefresh={refresh} createLabel="Nueva orden" canCreate={canCreate} onCreate={() => editor.open()} />
      <div>
          <RecordFilters>
            <div className="row g-2">
              <div className="col-md-5">
                <label className="form-label small fw-semibold" htmlFor="work-order-search">Buscar orden</label>
                <input
                  id="work-order-search"
                  className="form-control"
                  placeholder="Buscar por vehiculo, tipo o descripcion"
                  value={filters.search}
                  onChange={(event) => setFilter("search", event.target.value)}
                />
              </div>
              <div className="col-md-4">
                <label className="form-label small fw-semibold" htmlFor="work-order-vehicle">Vehículo</label>
                <select
                  id="work-order-vehicle"
                  className="form-select"
                  value={filters.vehicleId}
                  onChange={(event) =>
                    setFilter("vehicleId", event.target.value)
                  }
                >
                  <option value="">Todos los vehiculos</option>
                  {vehicles.items.map((vehicle) => (
                    <option key={vehicle.id} value={vehicle.id}>
                      {vehicle.licensePlate}
                    </option>
                  ))}
                </select>
              </div>
              <div className="col-md-3">
                <label className="form-label small fw-semibold" htmlFor="work-order-status">Estado</label>
                <select
                  id="work-order-status"
                  className="form-select"
                  value={filters.status}
                  onChange={(event) => setFilter("status", event.target.value)}
                >
                  <option value="">Todos los estados</option>
                  <option value="pending">Pendiente</option>
                  <option value="in_progress">En curso</option>
                  <option value="completed">Completado</option>
                  <option value="cancelled">Cancelado</option>
                </select>
              </div>
              <div className="col-md-4">
                <label className="form-label small mb-1">Fecha puntual</label>
                <input
                  className="form-control"
                  type="date"
                  value={filters.dateExact}
                  onChange={(event) =>
                    setFilter("dateExact", event.target.value)
                  }
                />
              </div>
              <div className="col-md-4">
                <label className="form-label small mb-1">Desde</label>
                <input
                  className="form-control"
                  type="date"
                  disabled={Boolean(filters.dateExact)}
                  value={filters.dateFrom}
                  onChange={(event) =>
                    setFilter("dateFrom", event.target.value)
                  }
                />
              </div>
              <div className="col-md-4">
                <label className="form-label small mb-1">Hasta</label>
                <input
                  className="form-control"
                  type="date"
                  disabled={Boolean(filters.dateExact)}
                  value={filters.dateTo}
                  onChange={(event) => setFilter("dateTo", event.target.value)}
                />
              </div>
            </div>
            <button
              className="btn btn-sm btn-outline-secondary mt-3 align-self-start"
              onClick={() => setFilters(emptyWorkOrderFilters)}
            >
              Limpiar filtros
            </button>
          </RecordFilters>
          <div className="card shadow-sm table-responsive">
            <table className="table mb-0">
              <thead>
                <tr>
                  <th>Vehiculo</th>
                  <th>Ingreso</th>
                  <th>Tipos de trabajo</th>
                  <th>Estado</th>
                  <th>Acciones</th>
                </tr>
              </thead>
              <tbody>
                {filteredOrders.map((order) => (
                  <tr key={order.id}>
                    <td>{order.vehicle?.licensePlate || "-"}</td>
                    <td>{displayDate(order.checkInAt)}</td>
                    <td className="text-break">{workOrderTypeSummary(order)}</td>
                    <td>{statuses[order.status]}</td>
                    <td className="text-nowrap">
                      <button
                        className="btn btn-sm btn-outline-secondary me-1"
                        onClick={() => navigate(`/taller/${order.id}`)}
                      >
                        Detalle
                      </button>
                      {canUpdate && <button className="btn btn-sm btn-outline-primary me-1" onClick={() => editor.open(order.id)}>Editar</button>}
                      {canUpdate && !["completed", "cancelled"].includes(order.status) && (
                        <>
                          <select
                            className="form-select form-select-sm d-inline-block w-auto me-1"
                            value={draftStatuses[order.id] || order.status}
                            onChange={(event) =>
                              setDraftStatuses({
                                ...draftStatuses,
                                [order.id]: event.target.value,
                              })
                            }
                          >
                            <option value="pending">Pendiente</option>
                            <option value="in_progress">En curso</option>
                            <option value="completed">Completado</option>
                          </select>
                          <button
                            className="btn btn-sm btn-success me-1"
                            onClick={() => updateStatus(order)}
                          >
                            Guardar
                          </button>
                          <button
                            className="btn btn-sm btn-outline-danger"
                            onClick={() => cancel(order)}
                          >
                            Cancelar
                          </button>
                        </>
                      )}
                    </td>
                  </tr>
                ))}
                {!filteredOrders.length && (
                  <tr>
                    <td colSpan="5" className="text-muted">
                      No hay ordenes que coincidan con los filtros.
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
      </div>
    </>
  );
}

export function WorkOrderDetailPage() {
  const { id } = useParams();
  const navigate = useNavigate();
  const [order, setOrder] = useState(null);
  useEffect(() => {
    apiFetch(`/api/ordenes-taller/${id}`).then(setOrder).catch(fail);
  }, [id]);
  if (!order)
    return <div className="card card-body text-muted">Cargando orden...</div>;
  const rows = [
    ["Vehiculo", order.vehicle?.licensePlate || "-"],
    ["Estado", statuses[order.status] || order.status],
    ["Ingreso", displayDate(order.checkInAt)],
    ["Finalizacion", displayDate(order.checkOutAt)],
    ["Tipos de trabajo", workOrderTypeSummary(order)],
    ...(order.workTypes?.length && order.type?.trim() && order.type !== order.workTypes.join(" · ") &&
      !order.workTypes.some((type) => matchesWorkType(type, order.type.trim()))
      ? [["Tipo registrado anteriormente", order.type]]
      : []),
    ["Odometro", order.odometer ?? "-"],
  ];
  return (
    <>
      <div className="d-flex justify-content-between align-items-center flex-wrap gap-2 mb-4">
        <h1 className="h3 mb-0">Detalle de orden de taller</h1>
        <button
          className="btn btn-outline-primary"
          onClick={() => navigate("/taller")}
        >
          Volver a taller
        </button>
      </div>
      <div className="card shadow-sm">
        <div className="card-body">
          <div className="row g-3">
            {rows.map(([label, value]) => (
              <div className="col-md-4" key={label}>
                <div className="small text-muted">{label}</div>
                <div className="text-break">{value}</div>
              </div>
            ))}
            <div className="col-12">
              <div className="small text-muted">Descripción del trabajo</div>
              <div className="text-break" style={{ whiteSpace: "pre-wrap" }}>{order.description}</div>
            </div>
          </div>
        </div>
      </div>
    </>
  );
}
