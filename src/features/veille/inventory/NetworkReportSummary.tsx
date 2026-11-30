import type {NetworkDeviceSummary} from './network-report-summary';
import {networkSummaryLocales} from './network-summary-locales';

export function NetworkReportSummary({device, language = 'fr'}: {device: NetworkDeviceSummary; language?: string}) {
  const key = language.split('-')[0] as keyof typeof networkSummaryLocales;
  const t = networkSummaryLocales[key] ?? networkSummaryLocales.fr;
  const rows = [[t.name, device.name], [t.ip, device.target], [t.manufacturer, device.manufacturer], [t.model, device.model], [t.version, device.version], [t.mac, device.mac]];
  return <section aria-label={t.title} className="min-w-0 space-y-3 rounded-lg border bg-muted/20 p-4">
    <h5 className="font-semibold"><bdi>{device.name ?? device.target ?? t.title}</bdi></h5>
    <dl className="grid min-w-0 gap-3 text-sm sm:grid-cols-2 lg:grid-cols-3">
      {rows.map(([label, value]) => <div key={label} className="min-w-0"><dt className="text-muted-foreground">{label}</dt><dd className="break-words font-medium"><bdi>{value ?? t.unknown}</bdi></dd></div>)}
      {[[t.interfaces, device.interfaceCount], [t.arp, device.arpCount]].map(([label, value]) => <div key={label}><dt className="text-muted-foreground">{label}</dt><dd className="font-medium">{value}</dd></div>)}
    </dl><p className="text-xs leading-relaxed text-muted-foreground">{t.limit}</p>
  </section>;
}
