export type ClientRole = "Cliente" | "Proveedor" | "Trabajador";
type WithRoles = { type?: ClientRole; roles?: ClientRole[] };

/** Una persona puede tener varios roles; los registros antiguos solo traen `type`. */
export function effectiveRoles(client: WithRoles): ClientRole[] {
  if (client.roles && client.roles.length > 0) return client.roles;
  return [client.type ?? "Cliente"];
}

export function hasRole(client: WithRoles, role: ClientRole) {
  return effectiveRoles(client).includes(role);
}
