/** Sueldo y notas laborales solo los ven el propietario y los administradores. */
export function publicPerson<T extends { baseSalary?: number; employmentNotes?: string }>(person: T, isManager: boolean): T {
  if (isManager) return person;
  const rest = { ...person };
  delete rest.baseSalary;
  delete rest.employmentNotes;
  return rest;
}
