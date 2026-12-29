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
  await expect(table.getByRole("columnheader", { name: "Tipo de trabajo" })).toBeVisible();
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
