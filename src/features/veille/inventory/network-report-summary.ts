/** Presentation only. Observed names never establish asset identity or trigger discovery. */
export type NetworkDeviceSummary = {
  name: string | null; target: string | null; manufacturer: string | null;
  model: string | null; version: string | null; mac: string | null;
  interfaceCount: number; arpCount: number;
};
const object = (value: unknown): Record<string, unknown> => value !== null && typeof value === 'object' && !Array.isArray(value) ? value as Record<string, unknown> : {};
export function networkIdentityText(value: unknown): string | null {
  if (typeof value !== 'string' || value.includes('[REDACTED]')) return null;
  // SNMP text is untrusted: strip controls before displaying a device identity.
  // eslint-disable-next-line no-control-regex
  return value.replace(/[\u0000-\u001f\u007f-\u009f\u202a-\u202e\u2066-\u2069]/g, '').trim().slice(0, 250) || null;
}
export function summarizeNetworkReport(report: unknown): NetworkDeviceSummary | null {
  const data = object(report);
  if (data.format !== 'cyber-skill-snmp-info-1' || data.source !== 'netdisco-snmp-info') return null;
  const values = object(data.values), classes = object(values.e_class);
  // ENTITY-MIB class 3 denotes the chassis. A port/module name is not a device name.
  const chassis = Object.keys(classes).sort().find(key => String(classes[key]) === '3' || classes[key] === 'chassis');
  const entity = (field: string) => chassis ? networkIdentityText(object(values[field])[chassis]) : null;
  const count = (fields: string[]) => new Set(fields.flatMap(field => Object.keys(object(values[field])))).size;
  return {
    name: networkIdentityText(values.name), target: networkIdentityText(data.target),
    manufacturer: networkIdentityText(values.vendor) ?? entity('e_vendor'),
    model: networkIdentityText(values.model) ?? entity('e_model'),
    version: networkIdentityText(values.os_ver) ?? entity('e_swver') ?? entity('e_fwver'),
    mac: networkIdentityText(values.mac),
    interfaceCount: count(['interfaces', 'i_index', 'i_name']),
    arpCount: count(['at_index', 'at_netaddr', 'at_paddr']),
  };
}
