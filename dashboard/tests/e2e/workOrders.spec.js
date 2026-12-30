import { expect, test } from "@playwright/test";

test("en celular, las órdenes muestran el tipo en el listado y la descripción completa en Detalle", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  const user = {
    id: "mechanic",
    fullName: "Mecánico de prueba",
    roles: ["Mechanics"],
    permissions: ["work_orders.read", "vehicles.read"],
  };
  const description = [
    "Revisar el circuito de frenos y registrar el desgaste de cada componente.",
    "Cambiar las piezas necesarias y anotar el resultado de la prueba final.",
  ].join("\n");
  const order = {
    id: "order-1",
    vehicle: { licensePlate: "SAA1234" },
    checkInAt: "2026-11-18",
    status: "pending",
    type: "Frenos",
    description,
  };
  const unclassifiedOrder = { ...order, id: "order-2", vehicle: { licensePlate: "SAA5678" }, type: "" };

  await page.addInitScript((session) => {
    localStorage.setItem("fermil.session", JSON.stringify(session));
  }, { token: "test-token", user });
  await page.route("**/api/**", (route) => {
    const path = new URL(route.request().url()).pathname;
    if (path === "/api/auth/me") return route.fulfill({ json: user });
    if (path === "/api/ordenes-taller") return route.fulfill({ json: [order, unclassifiedOrder] });
    if (path === "/api/ordenes-taller/order-1") return route.fulfill({ json: order });
    return route.fulfill({ json: [] });
  });

  await page.goto("/taller");
  const table = page.getByRole("table");
  const orderRow = table.getByRole("row", { name: /SAA1234/ });
  await expect(table.getByRole("columnheader", { name: "Tipos de trabajo" })).toBeVisible();
  await expect(orderRow.getByRole("cell", { name: "Frenos", exact: true })).toBeVisible();
  await expect(table.getByRole("row", { name: /SAA5678/ }).getByText("Sin especificar")).toBeVisible();
  await expect(table.getByText("Revisar el circuito", { exact: false })).toHaveCount(0);

  await orderRow.getByRole("button", { name: "Detalle" }).click();
  await expect(page.getByRole("heading", { name: "Detalle de orden de taller" })).toBeVisible();
  const fullDescription = page.getByText(description, { exact: true });
  await expect(fullDescription).toBeVisible();
  await expect(fullDescription).toHaveCSS("white-space", "pre-wrap");
  await page.getByRole("button", { name: "Volver a taller" }).click();
  await expect(table.getByRole("cell", { name: "Frenos", exact: true })).toBeVisible();
});

test("en celular se pueden guardar varios tipos en una sola orden y volver a editarlos", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  const user = {
    id: "mechanic",
    fullName: "Mecánico de prueba",
    roles: ["Mechanics"],
    permissions: ["work_orders.read", "work_orders.create", "work_orders.update", "vehicles.read"],
  };
  const trailer = { id: "trailer", licensePlate: "SAA1234", type: "trailer", status: "available" };
  const orders = [];
  await page.addInitScript((session) => {
    localStorage.setItem("fermil.session", JSON.stringify(session));
  }, { token: "test-token", user });
  await page.route("**/api/**", (route) => {
    const request = route.request();
    const path = new URL(request.url()).pathname;
    if (path === "/api/auth/me") return route.fulfill({ json: user });
    if (path === "/api/vehiculos") return route.fulfill({ json: [trailer] });
    if (path === "/api/ordenes-taller/tipos") return route.fulfill({ json: ["Frenos", "Service", "Suspensión"] });
    if (path === "/api/ordenes-taller" && request.method() === "POST") {
      const fields = request.postDataJSON();
      orders.push({ ...fields, type: fields.workTypes.join(" · "), id: "order-1", vehicle: trailer });
      return route.fulfill({ status: 201, json: orders[0] });
    }
    if (path === "/api/ordenes-taller/order-1" && request.method() === "PUT") {
      const fields = request.postDataJSON();
      Object.assign(orders[0], fields, { type: fields.workTypes.join(" · ") });
      return route.fulfill({ json: orders[0] });
    }
    if (path === "/api/ordenes-taller/order-1") return route.fulfill({ json: orders[0] });
    return route.fulfill({ json: orders });
  });

  await page.goto("/taller");
  await page.getByRole("button", { name: "Nueva orden" }).click();
  await page.getByLabel("Vehículo").selectOption(trailer.id);
  await page.getByLabel("Fecha de ingreso").fill("2026-11-18");
  await page.getByLabel("Descripción del trabajo").fill("Cambiar pastillas y realizar service.");
  await page.getByText("Seleccionar tipos de trabajo").click();
  await page.getByRole("checkbox", { name: "Frenos" }).check();
  await page.getByRole("checkbox", { name: "Service" }).check();
  await page.getByRole("button", { name: "Crear orden" }).click();
  const table = page.getByRole("table");
  await expect(table.getByRole("cell", { name: "Frenos · Service" })).toBeVisible();
  expect(orders).toHaveLength(1);
  expect(orders[0].workTypes).toEqual(["Frenos", "Service"]);

  await table.getByRole("button", { name: "Editar" }).click();
  await expect(page.getByText("Tipo registrado anteriormente", { exact: false })).toHaveCount(0);
  await page.getByText("2 tipos seleccionados").click();
  await expect(page.getByRole("checkbox", { name: "Frenos" })).toBeChecked();
  await expect(page.getByRole("checkbox", { name: "Service" })).toBeChecked();
  await page.getByRole("checkbox", { name: "Service" }).uncheck();
  await page.getByRole("checkbox", { name: "Suspensión" }).check();
  await page.getByRole("button", { name: "Guardar cambios" }).click();
  await expect(table.getByRole("cell", { name: "Frenos · Suspensión" })).toBeVisible();
  expect(orders).toHaveLength(1);
  await table.getByRole("button", { name: "Detalle" }).click();
  await expect(page.getByText("Frenos · Suspensión", { exact: true })).toHaveCount(1);
  await expect(page.getByText("Tipo registrado anteriormente", { exact: false })).toHaveCount(0);
});
