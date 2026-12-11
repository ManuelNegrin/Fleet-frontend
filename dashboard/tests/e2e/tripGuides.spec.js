import { test, expect } from "@playwright/test";

const pdf = Buffer.from("%PDF-1.4\ntrailer\n%%EOF\n");
const file = { name: "guia.pdf", mimeType: "application/pdf", buffer: pdf };
const userPermissions = ["trips.read", "trips.create", "trips.update", "trips.cancel", "customers.read", "vehicles.read", "drivers.read"];
const trip = {
  id: "trip-one", customerId: "customer-one", truckVehicleId: "truck-one", trailerVehicleId: "trailer-one", driverId: "driver-one",
  origin: "Montevideo", destination: "Florida", departureAt: "2026-12-10", unloadingAt: null, arrivalAt: null,
  status: "in_progress", cargoType: "refrigerated", rotation: "V-42", notes: "Prueba local", fuelConsumption: [],
  customer: { name: "Cliente de prueba" }, truck: { licensePlate: "TEST1234" }, trailer: { licensePlate: "TEST5678" }, driver: { fullName: "Chofer de prueba" },
};

async function fixture(page, initial = {}) {
  const state = { trips: [{ ...trip }], attachments: [], requests: [], createCount: 0, tripUpdates: 0, completionAttempts: 0,
    initKeys: [], uploaded: new Set(), puts: 0, confirms: 0, signFailures: 0, confirmFailures: 0, completionFailures: 0, updateFailures: 0,
    permissions: userPermissions, guideReadFailures: 0, deleteFailures: 0, deleteCount: 0, unhandled: [], ...initial };
  const user = { id: "test-user", fullName: "Usuario de prueba", organizationId: "test-organization", organization: { name: "Empresa de prueba" }, permissions: state.permissions, roles: ["Administrator"], isPlatformAdmin: false };
  await page.addInitScript((value) => localStorage.setItem("fermil.session", JSON.stringify({ token: "fake-test-token", user: value })), user);
  const guideList = (id) => state.attachments.filter((row) => row.tripId === id && row.uploadStatus === "ready");
  const summary = (row) => ({ ...row, hasGuide: guideList(row.id).length > 0, guideCount: guideList(row.id).length });
  const respond = (route, body, status = 200) => route.fulfill({ status, contentType: "application/json", body: JSON.stringify(body) });
  await page.route("**/api/**", async (route) => {
    const request = route.request();
    const path = new URL(request.url()).pathname;
    const method = request.method();
    state.requests.push({ path, method });
    if (path === "/api/auth/me") return respond(route, user);
    if (path === "/api/clientes") return respond(route, [{ id: "customer-one", name: "Cliente de prueba", status: "active" }]);
    if (path === "/api/choferes") return respond(route, [{ id: "driver-one", fullName: "Chofer de prueba", status: "active" }]);
    if (path === "/api/vehiculos") return respond(route, [{ id: "truck-one", type: "truck", status: "available", licensePlate: "TEST1234" }, { id: "trailer-one", type: "trailer", status: "available", licensePlate: "TEST5678" }]);
    if (path === "/api/viajes") {
      if (method === "GET") return respond(route, state.trips.map(summary));
      if (method === "POST") {
        state.createCount++;
        const created = { ...trip, ...request.postDataJSON(), id: `created-${state.createCount}` };
        state.trips.push(created); return respond(route, created, 201);
      }
    }
    const guidesMatch = path.match(/^\/api\/viajes\/([^/]+)\/adjuntos(?:\/(.*))?$/);
    if (guidesMatch) {
      const [, tripId, action = ""] = guidesMatch;
      if (method === "GET" && !action) {
        if (state.guideReadFailures-- > 0) return respond(route, { error: "No se pudo consultar las guías" }, 503);
        const attachments = guideList(tripId);
        return respond(route, { tripId, guideCount: attachments.length, hasGuide: attachments.length > 0, attachments });
      }
      if (action === "iniciar") {
        const key = request.headers()["idempotency-key"];
        state.initKeys.push(key);
        let row = state.attachments.find((item) => item.tripId === tripId && item.key === key);
        const created = !row;
        if (!row) { row = { ...request.postDataJSON(), tripId, id: `guide-${state.attachments.length + 1}`, key, uploadStatus: "pending", createdAt: "2026-12-10T12:00:00Z" }; state.attachments.push(row); }
        if (state.signFailures-- > 0) return respond(route, { error: "Almacenamiento temporalmente no disponible", code: "STORAGE_UNAVAILABLE" }, 503);
        return respond(route, { created, attachment: row, upload: row.uploadStatus === "ready" ? null : { signedUrl: `https://guide-storage.example.invalid/upload/${row.id}?token=fake`, maxBytes: 10485760 } }, created ? 201 : 200);
      }
      const id = action.split("/")[0];
      const row = state.attachments.find((item) => item.id === id && item.tripId === tripId);
      if (method === "DELETE" && action === id) {
        state.deleteCount++;
        if (state.deleteFailures-- > 0) return respond(route, { error: "No se pudo eliminar la guía del almacenamiento. Reintentá." }, 503);
        if (!row) return respond(route, { error: "Guía no encontrada" }, 404);
        state.attachments = state.attachments.filter((item) => item !== row);
        state.uploaded.delete(id);
        return respond(route, { attachmentId: id, tripId, deleted: true });
      }
      if (action.endsWith("/confirmar")) {
        state.confirms++;
        if (state.confirmFailures-- > 0) return respond(route, { error: "No se pudo verificar la guía. Reintentá.", code: "STORAGE_UNAVAILABLE" }, 503);
        if (!state.uploaded.has(id) && row.uploadStatus !== "ready") return respond(route, { error: "Archivo pendiente", code: "UPLOAD_NOT_FOUND" }, 409);
        row.uploadStatus = "ready"; return respond(route, { attachment: row, alreadyConfirmed: false });
      }
      if (action.endsWith("/descarga")) return respond(route, { attachmentId: id, originalName: row.originalName, signedUrl: `https://guide-storage.example.invalid/download/${id}?token=fake`, expiresIn: 300 });
    }
    const existing = state.trips.find((item) => path === `/api/viajes/${item.id}`);
    if (existing) {
      if (method === "GET") return respond(route, summary(existing));
      if (method === "PUT") {
        state.tripUpdates++;
        const body = request.postDataJSON();
        if (body.status === "completed") { state.completionAttempts++; if (state.completionFailures-- > 0) return respond(route, { error: "Finalización temporalmente no disponible" }, 503); }
        if (state.updateFailures-- > 0) return respond(route, { error: "Edición temporalmente no disponible" }, 503);
        Object.assign(existing, body); return respond(route, summary(existing));
      }
    }
    state.unhandled.push(`${method} ${path}`);
    return respond(route, { error: "Ruta no simulada" }, 500);
  });
  await page.route("https://guide-storage.example.invalid/**", async (route) => {
    const request = route.request();
    if (request.method() === "OPTIONS") return route.fulfill({ status: 204, headers: { "access-control-allow-origin": "*", "access-control-allow-methods": "PUT,GET,OPTIONS", "access-control-allow-headers": "content-type" } });
    expect(request.headers().authorization).toBeUndefined();
    expect(request.headers().cookie).toBeUndefined();
    const path = new URL(request.url()).pathname;
    if (request.method() === "PUT") { state.puts++; state.uploaded.add(path.split("/").pop()); return route.fulfill({ status: 200, headers: { "access-control-allow-origin": "*" }, body: "" }); }
    return route.fulfill({ status: 200, contentType: "application/pdf", headers: { "content-disposition": 'attachment; filename="guia.pdf"' }, body: pdf });
  });
  return state;
}
const dismissNotifications = async (page) => {
  for (const button of await page.locator(".Toastify__close-button").all()) if (await button.isVisible()) await button.click();
};
async function fillNewTrip(page, navigate = true) {
  if (navigate) await page.goto("/viajes/nuevo");
  await page.getByLabel("Cliente *", { exact: true }).selectOption("customer-one");
  await page.getByLabel("Remolque *", { exact: true }).selectOption("trailer-one");
  await page.getByLabel("Chofer *", { exact: true }).selectOption("driver-one");
  await page.getByLabel("Origen *", { exact: true }).fill("Rivera");
  await page.getByLabel("Destino *", { exact: true }).fill("Montevideo");
  await page.getByLabel("Fecha de carga *", { exact: true }).fill("2026-12-10");
}
const completionQuestion = (page) => page.getByText("Este viaje no tiene una guía adjunta. ¿Deseás adjuntarla antes de finalizar?");

test("creation with an optional guide creates one trip and one attachment", async ({ page }) => {
  const state = await fixture(page);
  await fillNewTrip(page);
  await page.getByLabel("Guía de carga (opcional)", { exact: true }).setInputFiles(file);
  await page.getByRole("button", { name: "Crear viaje", exact: true }).click();
  await expect(page).toHaveURL(/\/viajes$/);
  expect(state.createCount).toBe(1); expect(state.puts).toBe(1);
  expect(state.attachments.filter((item) => item.uploadStatus === "ready")).toHaveLength(1);
  expect(state.unhandled).toEqual([]);
});

test("failed guide after creation retries only the attachment with the same key", async ({ page }) => {
  const state = await fixture(page, { signFailures: 1 });
  await fillNewTrip(page);
  await page.getByLabel("Guía de carga (opcional)", { exact: true }).setInputFiles(file);
  await page.getByRole("button", { name: "Crear viaje", exact: true }).click();
  await expect(page.getByText("El viaje ya está creado. Reintentá solamente la guía", { exact: false })).toBeVisible();
  await expect(page.getByLabel("Origen *", { exact: true })).toBeDisabled();
  await dismissNotifications(page);
  await page.getByRole("button", { name: "Reintentar guía", exact: true }).click();
  await expect(page).toHaveURL(/\/viajes$/);
  expect(state.createCount).toBe(1); expect(state.puts).toBe(1);
  expect(state.initKeys).toHaveLength(2); expect(state.initKeys[0]).toBe(state.initKeys[1]);
});

test("completion toast is centered and supports cancel or finish without guide", async ({ page }) => {
  const state = await fixture(page);
  await page.goto("/viajes");
  await page.getByRole("button", { name: "Completar", exact: true }).click();
  await expect(completionQuestion(page)).toBeVisible();
  const box = await page.locator(".Toastify__toast-container").boundingBox();
  expect(Math.abs(box.x + box.width / 2 - page.viewportSize().width / 2)).toBeLessThan(2);
  expect(Math.abs(box.y + box.height / 2 - page.viewportSize().height / 2)).toBeLessThan(2);
  await page.locator(".Toastify__toast").getByRole("button", { name: "Cancelar", exact: true }).click();
  await expect(completionQuestion(page)).toHaveCount(0);
  expect(state.tripUpdates).toBe(0);
  await page.getByRole("button", { name: "Completar", exact: true }).click();
  await page.getByRole("button", { name: "Finalizar sin guía", exact: true }).click();
  await expect(page.getByRole("cell", { name: "Completado", exact: true })).toBeVisible();
  expect(state.trips[0].status).toBe("completed"); expect(state.puts).toBe(0);
});

test("modal retries upload and then retries only completion once guide is saved", async ({ page }) => {
  const state = await fixture(page, { confirmFailures: 1, completionFailures: 1 });
  await page.goto("/viajes");
  await page.getByRole("button", { name: "Completar", exact: true }).click();
  await page.getByRole("button", { name: "Adjuntar guía", exact: true }).click();
  const dialog = page.getByRole("dialog");
  await dialog.getByLabel("Archivo de la guía *").setInputFiles(file);
  await dialog.getByRole("button", { name: "Guardar guía y finalizar viaje", exact: true }).click();
  await expect(dialog.getByRole("alert")).toContainText("No se pudo verificar");
  expect(state.completionAttempts).toBe(0);
  await dialog.getByRole("button", { name: "Guardar guía y finalizar viaje", exact: true }).click();
  await expect(dialog.getByRole("alert").filter({ hasText: "La guía quedó guardada" })).toBeVisible();
  expect(state.puts).toBe(1); expect(state.completionAttempts).toBe(1);
  const initializations = state.initKeys.length;
  await dismissNotifications(page);
  await dialog.getByRole("button", { name: "Reintentar finalización", exact: true }).click();
  await expect(dialog).toHaveCount(0);
  expect(state.trips[0].status).toBe("completed"); expect(state.puts).toBe(1);
  expect(state.initKeys).toHaveLength(initializations);
});

test("a trip with a guide completes without the missing-guide question", async ({ page }) => {
  const state = await fixture(page, { attachments: [{ id: "guide-old", tripId: trip.id, originalName: "guia.pdf", uploadStatus: "ready", sizeBytes: pdf.length, createdAt: "2026-12-10T12:00:00Z" }] });
  await page.goto("/viajes");
  await page.getByRole("button", { name: "Completar", exact: true }).click();
  await expect(page.getByRole("cell", { name: "Completado", exact: true })).toBeVisible();
  expect(state.completionAttempts).toBe(1); await expect(completionQuestion(page)).toHaveCount(0);
});

test("a guide lookup failure does not silently finalize the trip", async ({ page }) => {
  const state = await fixture(page, { guideReadFailures: 1 });
  await page.goto("/viajes");
  await page.getByRole("button", { name: "Completar", exact: true }).click();
  await expect(page.getByText("No se pudo consultar las guías", { exact: true })).toBeVisible();
  await expect(completionQuestion(page)).toHaveCount(0);
  expect(state.tripUpdates).toBe(0);
});

test("Back after a failed attachment shows the already created trip in the retained list", async ({ page }) => {
  const state = await fixture(page, { signFailures: 1 });
  await page.goto("/viajes");
  await page.getByRole("button", { name: "Nuevo viaje", exact: true }).click();
  await fillNewTrip(page, false);
  await page.getByLabel("Guía de carga (opcional)", { exact: true }).setInputFiles(file);
  await page.getByRole("button", { name: "Crear viaje", exact: true }).click();
  await expect(page.getByText("El viaje ya está creado. Reintentá solamente la guía", { exact: false })).toBeVisible();
  await page.goBack();
  await expect(page).toHaveURL(/\/viajes$/);
  await expect(page.getByText("Rivera - Montevideo", { exact: true })).toBeVisible();
  expect(state.createCount).toBe(1);
});

test("editing state to completed uses the same confirmation and modal without losing the draft", async ({ page }) => {
  const state = await fixture(page);
  await page.goto("/viajes/trip-one/editar");
  await page.getByLabel("Origen *", { exact: true }).fill("Origen corregido");
  await page.getByLabel("Estado", { exact: true }).selectOption("completed");
  await page.getByRole("button", { name: "Guardar cambios", exact: true }).click();
  await expect(completionQuestion(page)).toBeVisible();
  await expect(page.getByLabel("Origen *", { exact: true })).toBeDisabled();
  expect(state.tripUpdates).toBe(0);
  await page.locator(".Toastify__toast").getByRole("button", { name: "Adjuntar guía", exact: true }).click();
  await page.getByRole("dialog").getByLabel("Archivo de la guía *").setInputFiles(file);
  await page.getByRole("dialog").getByRole("button", { name: "Guardar guía y finalizar viaje", exact: true }).click();
  await expect(page).toHaveURL(/\/viajes$/);
  expect(state.trips[0].origin).toBe("Origen corregido"); expect(state.trips[0].status).toBe("completed");
  expect(state.createCount).toBe(0); expect(state.puts).toBe(1);
});

test("saved guide survives a failed trip edit and is not uploaded again on retry", async ({ page }) => {
  const state = await fixture(page, { updateFailures: 1 });
  await page.goto("/viajes/trip-one/editar");
  await page.getByLabel("Guía de carga (opcional)", { exact: true }).setInputFiles(file);
  await page.getByRole("button", { name: "Guardar cambios", exact: true }).click();
  await expect(page.getByRole("alert").filter({ hasText: "La guía quedó adjunta, pero" }).first()).toBeVisible();
  await dismissNotifications(page);
  await page.getByRole("button", { name: "Guardar cambios", exact: true }).click();
  await expect(page).toHaveURL(/\/viajes$/);
  expect(state.puts).toBe(1); expect(state.initKeys).toHaveLength(1); expect(state.tripUpdates).toBe(2);
});

test("historical trip detail permits adding several guides without changing the trip", async ({ page }) => {
  const state = await fixture(page, { trips: [{ ...trip, status: "completed" }] });
  await page.goto("/viajes/trip-one");
  const panel = page.getByRole("region", { name: "Guías de carga del viaje" });
  await expect(panel.getByText("Este viaje todavía no tiene guías adjuntas.")).toBeVisible();
  for (const name of ["guia.pdf", "segunda-guia.pdf"]) {
    await panel.getByRole("button", { name: "Adjuntar guía", exact: true }).click();
    const dialog = page.getByRole("dialog");
    await dialog.getByLabel("Archivo de la guía *").setInputFiles({ ...file, name });
    await dialog.getByRole("button", { name: "Guardar guía", exact: true }).click();
    await expect(dialog).toHaveCount(0);
    await dismissNotifications(page);
  }
  await expect(panel.getByRole("button", { name: "Descargar", exact: true })).toHaveCount(2);
  expect(state.tripUpdates).toBe(0); expect(state.trips[0].status).toBe("completed");
});

test("read-only trip users can download but cannot add files", async ({ page }) => {
  const state = await fixture(page, { permissions: ["trips.read"], attachments: [{ id: "guide-old", tripId: trip.id, originalName: "guia.pdf", uploadStatus: "ready", sizeBytes: pdf.length, createdAt: "2026-12-10T12:00:00Z" }] });
  await page.goto("/viajes/trip-one");
  await expect(page.getByRole("button", { name: "Adjuntar guía", exact: true })).toHaveCount(0);
  await expect(page.getByRole("button", { name: /^Eliminar guía / })).toHaveCount(0);
  const download = page.waitForEvent("download");
  await page.getByRole("button", { name: "Descargar", exact: true }).click();
  expect((await download).suggestedFilename()).toBe("guia.pdf");
  expect(state.puts).toBe(0); expect(state.tripUpdates).toBe(0);
});

test("editing permits deleting a guide only after a centered confirmation and preserves unsaved trip fields", async ({ page }, testInfo) => {
  const guide = { id: "guide-old", tripId: trip.id, originalName: "guia.pdf", uploadStatus: "ready", sizeBytes: pdf.length, createdAt: "2026-12-10T12:00:00Z" };
  const state = await fixture(page, { attachments: [guide, { ...guide, id: "guide-keep", originalName: "segunda-guia.pdf" }] });
  await page.goto("/viajes/trip-one/editar");
  await page.getByLabel("Origen *", { exact: true }).fill("Cambio sin guardar");
  const trash = page.getByRole("button", { name: "Eliminar guía guia.pdf", exact: true });
  await trash.click();
  await trash.click();
  const question = page.locator(".Toastify__toast").filter({ hasText: "¿Eliminar la guía" });
  await expect(question).toHaveCount(1);
  await expect(question).toBeVisible();
  const box = await page.locator(".Toastify__toast-container").boundingBox();
  expect(Math.abs(box.x + box.width / 2 - page.viewportSize().width / 2)).toBeLessThan(2);
  expect(Math.abs(box.y + box.height / 2 - page.viewportSize().height / 2)).toBeLessThan(2);
  await question.evaluate((element) => Promise.all(element.getAnimations().map((animation) => animation.finished.catch(() => {}))));
  await page.screenshot({ path: testInfo.outputPath("eliminar-guia-confirmacion.png") });
  await question.getByRole("button", { name: "Cancelar", exact: true }).click();
  await expect(question).toHaveCount(0);
  expect(state.deleteCount).toBe(0);
  await expect(trash).toBeVisible();
  await trash.click();
  await question.getByRole("button", { name: "Aceptar", exact: true }).click();
  await expect(trash).toHaveCount(0);
  await expect(page.getByText("Guía eliminada correctamente.", { exact: true })).toBeVisible();
  await expect(page.getByRole("button", { name: "Eliminar guía segunda-guia.pdf", exact: true })).toBeVisible();
  await expect(page.getByLabel("Origen *", { exact: true })).toHaveValue("Cambio sin guardar");
  expect(state.deleteCount).toBe(1); expect(state.tripUpdates).toBe(0);
  expect(state.attachments.map((row) => row.id)).toEqual(["guide-keep"]);
  expect(state.unhandled).toEqual([]);
});

test("a failed deletion keeps the guide visible and permits retry; deleting the last guide restores the completion warning", async ({ page }) => {
  const state = await fixture(page, { deleteFailures: 1, attachments: [{ id: "guide-old", tripId: trip.id, originalName: "guia.pdf", uploadStatus: "ready", sizeBytes: pdf.length, createdAt: "2026-12-10T12:00:00Z" }] });
  await page.goto("/viajes/trip-one/editar");
  const trash = page.getByRole("button", { name: "Eliminar guía guia.pdf", exact: true });
  await trash.click();
  await page.locator(".Toastify__toast").getByRole("button", { name: "Aceptar", exact: true }).click();
  await expect(page.getByText("No se pudo eliminar la guía del almacenamiento. Reintentá.", { exact: true })).toBeVisible();
  await expect(trash).toBeEnabled();
  expect(state.attachments).toHaveLength(1);
  await dismissNotifications(page);
  await trash.click();
  await page.locator(".Toastify__toast").getByRole("button", { name: "Aceptar", exact: true }).click();
  await expect(page.getByText("Este viaje todavía no tiene guías adjuntas.", { exact: true })).toBeVisible();
  expect(state.deleteCount).toBe(2); expect(state.attachments).toHaveLength(0);
  await page.goto("/viajes");
  await page.getByRole("button", { name: "Completar", exact: true }).click();
  await expect(completionQuestion(page)).toBeVisible();
  expect(state.tripUpdates).toBe(0);
});

test("guide deletion is available in editing, not in the read-only trip detail", async ({ page }) => {
  const state = await fixture(page, { attachments: [{ id: "guide-old", tripId: trip.id, originalName: "guia.pdf", uploadStatus: "ready", sizeBytes: pdf.length, createdAt: "2026-12-10T12:00:00Z" }] });
  await page.goto("/viajes/trip-one");
  await expect(page.getByRole("button", { name: "Descargar", exact: true })).toBeVisible();
  await expect(page.getByRole("button", { name: /^Eliminar guía / })).toHaveCount(0);
  expect(state.deleteCount).toBe(0);
});

test("file validation and clearing the selection happen before creating any trip", async ({ page }) => {
  const state = await fixture(page);
  await fillNewTrip(page);
  const input = page.getByLabel("Guía de carga (opcional)", { exact: true });
  await input.setInputFiles({ name: "mal.txt", mimeType: "text/plain", buffer: Buffer.from("invalid") });
  await expect(page.getByText("Seleccioná un archivo PDF, JPG o PNG", { exact: false })).toBeVisible();
  await expect(page.getByRole("button", { name: "Crear viaje", exact: true })).toBeDisabled();
  await page.getByRole("button", { name: "Descartar selección", exact: true }).click();
  await expect(page.getByRole("button", { name: "Crear viaje", exact: true })).toBeEnabled();
  await input.setInputFiles(file);
  await expect(page.getByRole("button", { name: "Crear viaje", exact: true })).toBeEnabled();
  await page.getByRole("button", { name: "Quitar selección", exact: true }).click();
  await page.getByRole("button", { name: "Crear viaje", exact: true }).click();
  await expect(page).toHaveURL(/\/viajes$/);
  expect(state.createCount).toBe(1); expect(state.puts).toBe(0);
});

test("mobile guide modal fits the screen and keeps Spanish labels", async ({ page }, testInfo) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await fixture(page);
  await page.goto("/viajes/trip-one");
  await page.getByRole("button", { name: "Adjuntar guía", exact: true }).click();
  const dialog = page.getByRole("dialog");
  await expect(dialog.getByRole("button", { name: "Seleccionar archivo", exact: true })).toBeVisible();
  await expect(dialog).toHaveCSS("opacity", "1");
  const box = await dialog.locator(".modal-content").boundingBox();
  expect(box.width).toBeLessThanOrEqual(390); expect(box.x).toBeGreaterThanOrEqual(0);
  await page.screenshot({ path: testInfo.outputPath("guia-modal-mobile.png") });
});
