import { Bot } from 'lucide-react'
import { useOllama } from '../hooks/useOllama'

type Settings = ReturnType<typeof useOllama>

function feedback({ busy, action, data }: Settings) {
  if (busy) {
    if (action === 'test') return 'Testing local connection…'
    if (action === 'select' || action === 'enable') return 'Saving settings…'
    return 'Loading Ollama settings…'
  }
  if (!data || action === 'error') return 'Settings unavailable. Check the local API and refresh models.'
  switch (data.status) {
    case 'off': return 'AI is off. Enable AI to use local diagnostics.'
    case 'offline': return 'Cannot reach Ollama. Start it locally and refresh models.'
    case 'incompatible': return 'Check the Ollama address or choose a local text model.'
    case 'tested': return 'Connection successful. Ollama can access this model.'
    case 'save_failed': return 'Cannot read or save AI settings. Check local file permissions.'
    case 'missing': return data.models.length
      ? 'Model unavailable. Choose an installed model.'
      : 'No local models found. Install one in Ollama, then refresh models.'
    case 'ready': return action === 'select' || action === 'enable'
      ? 'Saved for future questions.'
      : 'Local Ollama · Changes save automatically.'
  }
}

export function ModelControls({ settings, locked = false }: { settings: Settings; locked?: boolean }) {
  const { busy, data, update } = settings
  const disabled = busy || locked
  const available = data?.models.includes(data.model)
  return (
    <div className="model-controls">
      <label>
        Enable AI
        <input type="checkbox" checked={data?.enabled ?? false} disabled={!data || disabled}
          onChange={event => void update({ action: 'enable', enabled: event.target.checked })} />
      </label>
      <label>
        Model
        <select value={available ? data?.model : ''} disabled={disabled || !data?.models.length}
          onChange={event => void update({ action: 'select', model: event.target.value })}>
          {!available && <option value="" disabled>{data?.model || 'Select model'}</option>}
          {data?.models.map(model => <option key={model} value={model}>{model}</option>)}
        </select>
      </label>
      <div className="model-actions">
        <button type="button" disabled={disabled} onClick={() => void update({ action: 'refresh' })}>
          Refresh models
        </button>
        <button type="button" disabled={disabled || !data} onClick={() => void update({ action: 'test' })}>
          Test connection
        </button>
      </div>
      <p role="status">{feedback(settings)}</p>
    </div>
  )
}

export function AISettings() {
  const settings = useOllama()
  return (
    <section className="card ai-settings">
      <h2><Bot /> AI Settings</h2>
      <ModelControls settings={settings} />
    </section>
  )
}
