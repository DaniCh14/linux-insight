import type { Metrics } from './types/metrics'

const categories = ['CPU', 'GPU', 'Storage', 'System', 'Other'] as const
export type Category = (typeof categories)[number]

function temperatureCategory(name: string): Category {
  const [chip = '', label = ''] = name.toLowerCase().split(' · ')
  if (/^(coretemp|k10temp|k8temp|zenpower|cpu_thermal|cpu_temp)$/.test(chip)) return 'CPU'
  if (/^(amdgpu|radeon|nouveau|nvidia|i915|xe|gpu_thermal)$/.test(chip)) return 'GPU'
  if (/^(nvme|drivetemp|hddtemp)$/.test(chip)) return 'Storage'
  if (/^(acpi|iwlwifi|wifi|mt7|ath1[012]k|rtw8|pch_|nct[0-9]|it87|asus_|gigabyte|dell_smm)/.test(chip))
    return 'System'
  if (/\b(acpi|wi[- ]?fi|motherboard|mainboard|chipset|pch|vrm|system)\b/.test(chip + ' ' + label))
    return 'System'
  return 'Other'
}

export type Reading = { name: string; chip: string; label: string; value: number | null }
export type Group = { category: Category; title: string; rows: Reading[]; primary: Reading }
const byLabel = new Intl.Collator('en', { numeric: true })

export function groupTemperatures(sensors: Metrics['sensors']['value']) {
  const buckets: Record<Category, Reading[]> = { CPU: [], GPU: [], Storage: [], System: [], Other: [] }
  for (const { name, unit, value } of sensors ?? []) {
    if (unit !== '°C') continue
    const [chip = '', label = ''] = name.split(' · ')
    buckets[temperatureCategory(name)].push({ name, chip, label, value })
  }
  const groups: Group[] = []
  for (const category of categories) {
    const rows = buckets[category]
    if (!rows.length) continue
    rows.sort((a, b) => byLabel.compare(a.label, b.label))
    const preferred = category === 'CPU' ? /^(package|tctl|tdie)/i
      : category === 'Storage' ? /^composite/i : /^edge$/i
    const valid = rows.filter((row) => row.value !== null)
    const primary = valid.find((row) => ['CPU', 'Storage', 'GPU'].includes(category) && preferred.test(row.label))
      ?? valid.reduce((a, b) => (a.value ?? -Infinity) >= (b.value ?? -Infinity) ? a : b, valid[0] ?? rows[0]!)
    const title = category === 'CPU' ? 'Processor'
      : category === 'Storage' && rows.every((r) => /^nvme$/i.test(r.chip)) ? 'NVMe SSD' : category
    groups.push({ category, title, rows, primary })
  }
  return groups
}
