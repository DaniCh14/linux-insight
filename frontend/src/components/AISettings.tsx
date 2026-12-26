import { Bot, ChevronDown, CircleAlert, CircleCheck, Info, Link, RefreshCw } from 'lucide-react'
import { geminiModel } from '../api/diagnostics'
import { useAISettings } from '../hooks/useAISettings'

type Settings = ReturnType<typeof useAISettings>

function feedback({ busy, action, data }: Settings) {
  if (busy) {
    if (action === 'test') return 'Testing connection…'
    if (action === 'select' || action === 'enable') return 'Saving settings…'
    return 'Loading AI settings…'
  }
  if (!data || action === 'error') return 'Settings unavailable. Check the local API and refresh models.'
  if (data.model === geminiModel) {
    switch (data.status) {
      case 'key_missing': return 'Set GEMINI_API_KEY in backend/.env and refresh models.'
      case 'offline': return 'Cannot access Gemini. Check the API key and internet connection.'
      case 'incompatible': return 'Gemini text generation unavailable.'
      case 'tested': return 'Connection successful. Google returned model information.'
      case 'ready': return 'Gemini uses Google’s cloud. API charges may apply.'
    }
  }
  switch (data.status) {
    case 'off': return 'AI is off. Enable AI to use diagnostics.'
    case 'offline': return 'Cannot reach Ollama. Start it locally and refresh models.'
    case 'incompatible': return 'Check the Ollama address or choose a local text model.'
    case 'tested': return 'Connection successful. Ollama can access this model.'
    case 'save_failed': return 'Cannot read or save AI settings. Check local file permissions.'
    case 'missing': return data.models.some(model => model !== geminiModel)
      ? 'Model unavailable. Choose an installed model.'
      : 'No local models found. Install one in Ollama, then refresh models.'
    case 'ready': return action === 'select' || action === 'enable'
      ? 'Saved for future questions.'
      : 'Local Ollama · Changes save automatically.'
  }
}

type ControlProps = { settings: Settings; locked?: boolean; diagnostics?: boolean }

export function ModelControls({ settings, locked = false, diagnostics = false }: ControlProps) {
  const { busy, data, update } = settings
  const disabled = busy || locked
  const available = data?.models.includes(data.model)
  const StatusIcon = busy || data?.status === 'off' ? Info : settings.ready ? CircleCheck : CircleAlert
  return (
    <div className="model-controls">
      <label>
        Enable AI
        <input type="checkbox" checked={data?.enabled ?? false} disabled={!data || disabled}
          onChange={event => void update({ action: 'enable', enabled: event.target.checked })} />
      </label>
      <label>
        Model
        <span className="model-picker">
          <select value={available ? data?.model : ''} disabled={disabled || !data?.models.length}
            onChange={event => void update({ action: 'select', model: event.target.value })}>
            {!available && <option value="" disabled>{data?.model || 'Select model'}</option>}
            {data?.models.map(model => <option key={model} value={model}>{model === geminiModel ? 'Gemini 3.1 Flash-Lite (Google cloud)' : model}</option>)}
          </select>
          {diagnostics && <ChevronDown aria-hidden />}
        </span>
      </label>
      <div className="model-actions">
        <button type="button" disabled={disabled} onClick={() => void update({ action: 'refresh' })}>
          {diagnostics && <RefreshCw aria-hidden />} Refresh models
        </button>
        <button type="button" disabled={disabled || !data} onClick={() => void update({ action: 'test' })}>
          {diagnostics && <Link aria-hidden />} Test connection
        </button>
      </div>
      <p role="status">{diagnostics && <StatusIcon aria-hidden />}{feedback(settings)}</p>
    </div>
  )
}

export function AISettings() {
  const settings = useAISettings()
  return (
    <section className="card ai-settings">
      <h2><Bot /> AI Settings</h2>
      <ModelControls settings={settings} />
    </section>
  )
}
