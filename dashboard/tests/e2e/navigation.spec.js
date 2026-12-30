import { expect, test } from "@playwright/test";

async function mockSession(page, roles, permissions, driverEntriesEnabled = false) {
  const user = { id: "user", fullName: "Cuenta de prueba", organizationId: "org", roles, permissions, driverEntriesEnabled };
  await page.addInitScript((session) => {
    localStorage.setItem("fermil.session", JSON.stringify(session));
  }, { token: "test-token", user });
  await page.route("**/api/**", (route) => {
    const path = new URL(route.request().url()).pathname;
    if (path === "/api/auth/me") return route.fulfill({ json: user });
    if (path === "/api/dashboard") {
      return route.fulfill({ json: { summary: {}, activeTrips: [], fuelConsumption: [] } });
    }
    return route.fulfill({ json: [] });
  });
}

test("el menú de escritorio agrupa módulos y deja Reportes en Resumen", async ({ page }) => {
  await mockSession(page, ["Administrator"], [
    "dashboard.read", "drivers.read", "driver_entries.manage", "fuel_tickets.read", "work_orders.read",
  ], true);
  await page.goto("/");

  const nav = page.getByRole("navigation", { name: "Navegación principal" });
  await expect(nav.getByRole("link", { name: "Reportes", exact: true })).toHaveCount(0);
  await expect(nav.getByRole("link", { name: "Mi perfil" })).toHaveCount(0);
  await expect(page.getByRole("link", { name: "Mi perfil" })).toBeVisible();
  await page.getByRole("link", { name: "Ver reportes" }).click();
  await expect(page).toHaveURL(/\/reportes$/);
  await expect(page.getByRole("heading", { name: "Reportes" })).toBeVisible();

  await nav.getByRole("button", { name: "Personal" }).click();
  await expect(nav.getByRole("link", { name: "Choferes" })).toHaveAttribute("href", "/choferes");
  await expect(nav.getByRole("link", { name: "Viáticos" })).toHaveAttribute("href", "/viaticos");
  await nav.getByRole("button", { name: "Combustible" }).click();
  await expect(nav.getByRole("link", { name: "Consumos" })).toHaveAttribute("href", "/consumos");
  await nav.getByRole("link", { name: "Tickets", exact: true }).click();
  await expect(page).toHaveURL(/\/combustible$/);
  await expect(nav.getByRole("link", { name: "Tickets", exact: true })).toHaveAttribute("aria-current", "page");

  await nav.getByRole("button", { name: "Taller", exact: true }).click();
  await expect(nav.getByRole("button", { name: /Stock de taller/ })).toBeDisabled();
  await nav.getByRole("link", { name: "Órdenes de taller" }).click();
  await expect(page).toHaveURL(/\/taller$/);
  await expect(nav.getByRole("link", { name: "Órdenes de taller" })).toHaveAttribute("aria-current", "page");
});

test("el menú móvil deshabilita Viáticos fuera del piloto y se cierra al elegir una página", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await mockSession(page, ["Logistics"], ["dashboard.read", "drivers.read", "work_orders.read", "driver_entries.manage"]);
  await page.goto("/");
  await expect(page.getByRole("heading", { name: "Resumen operativo" })).toBeVisible();
  await expect(page.getByRole("link", { name: "Ver reportes" })).toHaveCount(0);

  const trigger = page.getByRole("button", { name: "Menú", exact: true });
  await trigger.click();
  const drawer = page.getByRole("dialog", { name: "Menú" });
  await expect(drawer.getByRole("button", { name: "Combustible" })).toHaveCount(0);
  await drawer.getByRole("button", { name: "Personal" }).click();
  await expect(drawer.getByRole("link", { name: "Viáticos" })).toHaveCount(0);
  await expect(drawer.getByRole("button", { name: "Viáticos Próximamente" })).toBeDisabled();
  await drawer.getByRole("link", { name: "Choferes" }).click();
  await expect(page).toHaveURL(/\/choferes$/);
  await expect(drawer).toBeHidden();

  await trigger.click();
  await expect(drawer.getByRole("button", { name: "Personal" })).toHaveAttribute("aria-expanded", "true");
  await expect(drawer.getByRole("link", { name: "Choferes" })).toHaveAttribute("aria-current", "page");
  await drawer.getByRole("button", { name: "Taller", exact: true }).click();
  await expect(drawer.getByRole("button", { name: /Stock de taller/ })).toBeDisabled();

  await page.goto("/viaticos/tarifas");
  await expect(page.getByRole("alert")).toContainText("No tenés acceso a este módulo.");
});
