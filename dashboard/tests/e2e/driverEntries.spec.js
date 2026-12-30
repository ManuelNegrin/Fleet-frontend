import { test, expect } from "@playwright/test";

test("cada tipo calcula el importe con sus propios campos y guarda el ajuste por separado", async ({ page }) => {
  const user = {
    id: "admin",
    fullName: "Administración",
    organizationId: "org",
    organization: { name: "Empresa de prueba" },
    driverEntriesEnabled: true,
    permissions: ["driver_entries.manage", "drivers.read"],
  };
  const driver = { id: "driver", fullName: "Chofer de prueba" };
  const otherDriver = { id: "other-driver", fullName: "Otro chofer" };
  const trip = {
    id: "trip", routeKey: "ruta-1", origin: "Montevideo", destination: "Florida",
    driverId: driver.id, departureAt: "2026-12-14", rotation: "V-1", allowanceRate: "1700.50",
  };
  const trips = [
    trip,
    { ...trip, id: "other-date", departureAt: "2026-12-13", rotation: "OTRA FECHA" },
    { ...trip, id: "other-driver-trip", driverId: otherDriver.id, rotation: "OTRO CHOFER" },
  ];
  const entries = [];
  const decisions = new Map();
  const rates = { hourlyRate: "302.50", allowances: [] };
  await page.addInitScript((value) => localStorage.setItem("fermil.session", JSON.stringify(value)), { token: "fake", user });
  await page.route("**/api/**", async (route) => {
    const request = route.request();
    const { pathname: path, searchParams } = new URL(request.url());
    if (path === "/api/auth/me") return route.fulfill({ json: user });
    if (path === "/api/choferes") return route.fulfill({ json: [driver, otherDriver] });
    if (path === "/api/viaticos/revision") return route.fulfill({ json: trips.map((row) => ({
      ...row, driver, status: row.id === trip.id ? "completed" : "cancelled", entry: null, decision: decisions.get(row.id),
    })) });
    if (path === "/api/viaticos/revision/other-date") {
      const { action, reason } = request.postDataJSON();
      if (action === "waive") decisions.set("other-date", { reason, authorName: user.fullName });
      else decisions.delete("other-date");
      return route.fulfill({ json: { ok: true } });
    }
    if (path === "/api/viaticos/cierre") {
      expect(searchParams.get("month")).toBe("2026-12");
      return route.fulfill({
        contentType: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
        body: Buffer.from("Excel de prueba"),
      });
    }
    if (path === "/api/viaticos/entry/correcciones") {
      const input = request.postDataJSON();
      expect(input).toMatchObject({ amount: "-10", reason: "Diferencia verificada" });
      entries[0].corrections = [{ id: "correction", amount: "-10.00", reason: input.reason, authorName: user.fullName, createdAt: "2026-12-16T15:00:00Z" }];
      entries[0].periodAmount = "1660.25";
      entries[0].correctionCount = 1;
      return route.fulfill({ status: 201, json: entries[0].corrections[0] });
    }
    if (path === "/api/viaticos/entry") return route.fulfill({ json: entries[0] });
    if (path.endsWith("/viajes")) return route.fulfill({ json: trips.filter((row) =>
      row.driverId === searchParams.get("driverId") && row.departureAt === searchParams.get("date")
    ) });
    if (path.endsWith("/tarifas")) {
      if (request.method() === "GET") return route.fulfill({ json: rates });
      const { kind, origin, destination, amount } = request.postDataJSON();
      if (kind === "hourly") rates.hourlyRate = amount;
      else rates.allowances.push({ origin, destination, amount });
      return route.fulfill({ json: { origin, destination, amount } });
    }
    if (path === "/api/viaticos" && request.method() === "POST") {
      const input = request.postDataJSON();
      expect(input).toMatchObject({ driverId: driver.id, tripId: trip.id, kind: "trip_adjustment", adjustmentAmount: "-30.25", status: "pending" });
      expect(input).not.toHaveProperty("amount");
      expect(input).not.toHaveProperty("hours");
      const saved = { ...input, id: "entry", driver, trip, amount: "1670.25" };
      entries.push(saved);
      return route.fulfill({ status: 201, json: saved });
    }
    return route.fulfill({ json: entries });
  });

  await page.goto("/viaticos");
  await page.getByRole("button", { name: "Nueva Entrada" }).click();
  const driverField = page.getByRole("combobox", { name: "Chofer", exact: true });
  const dateField = page.getByLabel("Fecha de carga", { exact: true });
  const tripField = page.getByRole("combobox", { name: /^Viaje relacionado/ });
  const routeField = page.getByRole("combobox", { name: "Origen y destino" });
  await expect(driverField).toHaveValue("");
  await expect(dateField).toHaveValue("");
  await expect(tripField).toBeDisabled();
  await driverField.selectOption(driver.id);
  await expect(tripField).toBeDisabled();
  await dateField.fill(trip.departureAt);
  await expect(tripField.getByRole("option")).toHaveCount(2);
  await expect(tripField.getByRole("option", { name: /Virada V-1/ })).toHaveCount(1);
  await routeField.selectOption(trip.routeKey);
  await expect(tripField).toHaveValue(trip.id);
  await dateField.fill("2026-12-13");
  await expect(tripField).toHaveValue("");
  await expect(routeField).toHaveValue("");
  await expect(tripField.getByRole("option", { name: /OTRA FECHA/ })).toHaveCount(1);
  await dateField.fill(trip.departureAt);
  await routeField.selectOption(trip.routeKey);
  await driverField.selectOption(otherDriver.id);
  await expect(tripField).toHaveValue("");
  await expect(tripField.getByRole("option", { name: /OTRO CHOFER/ })).toHaveCount(1);
  await driverField.selectOption(driver.id);
  const kind = page.getByRole("combobox", { name: "Tipo de ingreso" });
  const hours = page.getByRole("spinbutton", { name: "Cantidad de horas" });
  const total = page.getByRole("textbox", { name: /^Importe total/ });
  await routeField.selectOption(trip.routeKey);
  await expect(tripField).toHaveValue(trip.id);
  await expect(hours).toHaveCount(0);
  await expect(total).toHaveValue("$ 1.700,50");
  await kind.selectOption("hours");
  await page.getByLabel("Fecha de las horas", { exact: true }).fill("2026-12-15");
  await expect(tripField).toHaveValue(trip.id);
  await hours.fill("2.25");
  await expect(total).toHaveValue("$ 680,63");
  await kind.selectOption("allowance_hours");
  await expect(dateField).toHaveValue(trip.departureAt);
  await expect(page.getByLabel("Fecha de las horas", { exact: true })).toHaveValue("2026-12-15");
  await expect(total).toHaveValue("$ 2.381,13");
  await kind.selectOption("trip_adjustment");
  await expect(hours).toHaveCount(0);
  const adjustment = page.getByRole("spinbutton", { name: "Ajuste de viaje ($)" });
  await adjustment.fill("30.25");
  await expect(total).toHaveValue("$ 1.730,75");
  await adjustment.fill("-30.25");
  await expect(total).toHaveValue("$ 1.670,25");
  await page.getByRole("textbox", { name: /Observaciones/ }).fill("Corrección de prueba");
  await page.getByRole("button", { name: "Guardar registro" }).click();
  await expect(page.getByRole("heading", { name: "Viáticos" })).toBeVisible();
  await expect(page.getByRole("cell", { name: "$ 1.670,25" })).toBeVisible();
  const summary = page.getByRole("region", { name: "Resumen" });
  await expect(summary.getByText("$ 1.670,25")).toBeVisible();
  await page.getByRole("combobox", { name: "Estado" }).selectOption("approved");
  await expect(page.getByText("No hay entradas que coincidan con los filtros.")).toBeVisible();
  await expect(summary.getByText("$ 0,00", { exact: true })).toHaveCount(2);
  await page.getByRole("combobox", { name: "Estado" }).selectOption("");
  await expect(page.getByRole("cell", { name: "$ 1.670,25" })).toBeVisible();

  entries[0].status = "approved";
  await page.getByRole("button", { name: "Actualizar" }).click();
  await page.getByRole("button", { name: "Ver o corregir" }).click();
  const detail = page.getByRole("dialog", { name: "Entrada aprobada" });
  await detail.getByRole("spinbutton", { name: /^Diferencia/ }).fill("-10");
  await detail.getByRole("textbox", { name: "Motivo" }).fill("Diferencia verificada");
  await detail.getByRole("button", { name: "Registrar corrección" }).click();
  await expect(detail.getByRole("cell", { name: "Diferencia verificada" })).toBeVisible();
  await expect(detail.getByRole("cell", { name: user.fullName })).toBeVisible();
  await detail.getByRole("button", { name: "Cerrar" }).click();
  await expect(summary.getByText("$ 1.660,25")).toBeVisible();

  const download = page.waitForEvent("download");
  await page.getByRole("button", { name: "Descargar cierre aprobado" }).click();
  expect((await download).suggestedFilename()).toBe("viaticos-cierre-2026-12.xlsx");

  await page.getByRole("link", { name: "Revisar viajes" }).click();
  await expect(page.getByRole("cell", { name: "Sin registrar" })).toBeVisible();
  await expect(page.getByRole("cell", { name: "Revisar estado" })).toHaveCount(2);
  const cancelled = page.getByRole("row").filter({ hasText: "OTRA FECHA" });
  await cancelled.getByRole("button", { name: "Marcar sin viático" }).click();
  const reviewDialog = page.getByRole("dialog", { name: "Marcar sin viático" });
  await reviewDialog.getByRole("textbox", { name: "Motivo" }).fill("Cancelado antes de cargar");
  await reviewDialog.getByRole("button", { name: "Confirmar" }).click();
  await expect(cancelled).toHaveCount(0);
  await page.getByRole("combobox", { name: "Ver viajes" }).selectOption("all");
  await expect(cancelled.getByText("Cancelado antes de cargar", { exact: false })).toBeVisible();
  const tripRow = page.getByRole("row").filter({ hasText: "Virada V-1" });
  await tripRow.getByRole("link", { name: "Cargar viático" }).click();
  await expect(tripField).toHaveValue(trip.id);
  await expect(dateField).toHaveValue(trip.departureAt);
  await page.getByRole("button", { name: "Volver al listado" }).click();

  await page.getByRole("link", { name: "Tarifas", exact: true }).click();
  await expect(page.getByRole("heading", { name: "Tarifas de viáticos" })).toBeVisible();
  await page.getByRole("spinbutton", { name: "Valor de la hora extra ($)" }).fill("350");
  await page.getByRole("button", { name: "Guardar valor por hora" }).click();
  await page.getByRole("textbox", { name: "Origen" }).fill("Montevideo");
  await page.getByRole("textbox", { name: "Destino" }).fill("Florida");
  await page.getByRole("spinbutton", { name: "Importe del viático ($)" }).fill("1850");
  await page.getByRole("button", { name: "Guardar viático" }).click();
  await expect(page.getByRole("cell", { name: "$ 1.850,00" })).toBeVisible();
  await expect(page.getByRole("spinbutton", { name: "Valor de la hora extra ($)" })).toHaveValue("350");
});
