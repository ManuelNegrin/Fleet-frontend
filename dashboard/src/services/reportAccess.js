const operational = ["trips.read", "fuel_tickets.read"];
const reports = [
  ["truck", "Por camión", ["trips.read", "vehicles.read"]],
  ["driver", "Por chofer", [...operational, "drivers.read"]],
  ["management", "Gerencial", operational],
  ["client", "Por cliente", ["trips.read", "customers.read"]],
  ["workshop", "Taller por vehículo", ["work_orders.read"]],
];

export function availableReports({ isOrganizationAdmin, hasPermission }) {
  if (!isOrganizationAdmin) return [];
  return reports.filter(([, , required]) => required.every(hasPermission));
}
