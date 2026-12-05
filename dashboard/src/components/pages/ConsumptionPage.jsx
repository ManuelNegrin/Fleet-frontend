import { useCallback, useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { useAuth } from "../../context/useAuth";
import { apiFetch } from "../../services/api";
import FormField from "../FormField";

const number = (value) =>
  Number(value).toLocaleString("es-UY", { maximumFractionDigits: 3 });
const month = (value) =>
  value
    ? new Intl.DateTimeFormat("es-UY", {
        month: "long",
        year: "numeric",
        timeZone: "UTC",
      }).format(new Date(`${value}T00:00:00Z`))
    : "";
const date = (value) =>
  value ? String(value).slice(0, 10).split("-").reverse().join("/") : "";

function Metric({ data }) {
  if (data?.kmPerLiter == null)
    return <span className="small text-muted">Sin datos suficientes</span>;
  return (
    <>
      <strong className="text-nowrap">
        {Number(data.kmPerLiter).toFixed(2)} km/l
      </strong>
      <div className="small text-muted">
        {number(data.distanceKm)} km / {number(data.liters)} l
      </div>
    </>
  );
}

export default function ConsumptionPage() {
  const { hasPermission } = useAuth();
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [search, setSearch] = useState("");
  const load = useCallback(async () => {
    setLoading(true);
    setError("");
    try {
      setData(await apiFetch("/api/consumos/overview"));
    } catch (value) {
      setError(value.message || "No se pudieron obtener los consumos.");
    } finally {
      setLoading(false);
    }
  }, []);
  useEffect(() => {
    load();
  }, [load]);
  const vehicles = (data?.vehicles || []).filter((v) =>
    v.licensePlate.toLowerCase().includes(search.trim().toLowerCase()),
  );
  return (
    <>
      <div className="d-flex justify-content-between align-items-center flex-wrap gap-2 mb-4">
        <h1 className="h3 mb-0">Consumos</h1>
        <button
          className="btn btn-outline-primary"
          onClick={load}
          disabled={loading}
        >
          {loading ? "Cargando..." : "Actualizar"}
        </button>
      </div>
      <div className="card card-body shadow-sm mb-3">
        <FormField label="Buscar camión por matrícula">
          <input
            className="form-control"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Matrícula"
          />
        </FormField>
      </div>
      {error && (
        <div role="alert" className="alert alert-danger">
          {error}{" "}
          <button className="btn btn-sm btn-outline-danger ms-2" onClick={load}>
            Reintentar
          </button>
        </div>
      )}
      {!data && loading ? (
        <div className="card card-body text-muted" role="status">
          Cargando consumos...
        </div>
      ) : (
        data && (
          <div className="card shadow-sm table-responsive">
            <table className="table align-middle mb-0">
              <thead>
                <tr>
                  <th>Camión</th>
                  <th>Histórico</th>
                  <th>Último viaje</th>
                  <th>
                    Mes corriente
                    <br />
                    <small className="fw-normal">
                      {month(data.periods.currentMonth.from)}
                    </small>
                  </th>
                  <th>
                    Mes pasado
                    <br />
                    <small className="fw-normal">
                      {month(data.periods.previousMonth.from)}
                    </small>
                  </th>
                </tr>
              </thead>
              <tbody>
                {vehicles.map((v) => (
                  <tr key={v.id}>
                    <td>
                      <strong>
                        {hasPermission("vehicles.read") ? (
                          <Link to={`/vehiculos/${v.id}`}>
                            {v.licensePlate}
                          </Link>
                        ) : (
                          v.licensePlate
                        )}
                      </strong>
                      <div className="small text-muted">
                        Acumulado: {number(v.currentOdometer)} km
                        {v.mileageEstimated ? " (estimado)" : ""}
                      </div>
                      {v.status === "inactive" && (
                        <span className="badge text-bg-secondary">
                          Inactivo
                        </span>
                      )}
                    </td>
                    <td>
                      <Metric data={v.historical} />
                    </td>
                    <td>
                      {v.lastTrip ? (
                        <>
                          <div className="small mb-1">
                            {hasPermission("trips.read") ? (
                              <Link to={`/viajes/${v.lastTrip.id}`}>
                                {v.lastTrip.rotation
                                  ? `Virada ${v.lastTrip.rotation} · `
                                  : ""}
                                {v.lastTrip.origin} → {v.lastTrip.destination}
                              </Link>
                            ) : (
                              `${v.lastTrip.origin} → ${v.lastTrip.destination}`
                            )}
                            <br />
                            {date(v.lastTrip.departureAt)}
                          </div>
                          <Metric data={v.lastTrip.consumption} />
                          {v.lastTrip.consumption?.shared && (
                            <div>
                              <span className="badge text-bg-info">
                                Consumo compartido
                              </span>
                            </div>
                          )}
                          {v.lastTrip.consumption?.needsReview && (
                            <div className="small text-warning">
                              Revisar asociación de camión
                            </div>
                          )}
                        </>
                      ) : (
                        <span className="small text-muted">Sin viajes</span>
                      )}
                    </td>
                    <td>
                      <Metric data={v.currentMonth} />
                    </td>
                    <td>
                      <Metric data={v.previousMonth} />
                    </td>
                  </tr>
                ))}
                {!vehicles.length && (
                  <tr>
                    <td colSpan="5" className="text-muted p-3">
                      No hay camiones que coincidan con la búsqueda.
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        )
      )}
    </>
  );
}
