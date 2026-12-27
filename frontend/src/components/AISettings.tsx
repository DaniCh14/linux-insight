import { Bot, ChevronDown, Cpu, Plug, RefreshCw } from 'lucide-react'
import { geminiModels } from '../api/diagnostics'
import { useAISettings } from '../hooks/useAISettings'

const levelLabels: Record<string, string> = {
  MINIMAL: 'Minimal (fastest)', LOW: 'Low', MEDIUM: 'Medium', HIGH: 'High', XHIGH: 'Extra high',
}

type Settings = ReturnType<typeof useAISettings>

function feedback({ busy, action, data }: Settings) {
  if (busy) {
    if (action === 'test') return 'Testing connection…'
    if (action === 'select' || action === 'enable') return 'Saving settings…'
    return 'Loading AI settings…'
  }
  if (!data || action === 'error') return 'Settings unavailable. Check the local API and refresh models.'
  if (geminiModels.has(data.model)) {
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
    case 'missing': return data.models.some(model => !geminiModels.has(model))
      ? 'Model unavailable. Choose an installed model.'
      : 'No local models found. Install one in Ollama, then refresh models.'
    case 'ready': return action === 'select' || action === 'enable'
      ? 'Saved for future questions.'
      : 'Local Ollama · Changes save automatically.'
  }
}

type ControlProps = { settings: Settings; locked?: boolean; diagnostics?: boolean }

export function AIToggle({ settings, locked, diagnostics }: ControlProps) {
  const { busy, data, update } = settings
  return <label className="ai-toggle">
    {diagnostics ? (geminiModels.has(data?.model ?? '') ? 'Cloud assistant' : 'Local assistant') : 'Enable AI'}
    <input type="checkbox" aria-label="Enable AI" checked={data?.enabled ?? false}
      disabled={!data || busy || locked}
      onChange={event => void update({ action: 'enable', enabled: event.target.checked })} />
  </label>
}

export function ModelControls({ settings, locked = false, diagnostics = false }: ControlProps) {
  const { busy, data, update } = settings
  const disabled = busy || locked
  const available = data?.models.includes(data.model)
  return (
    <div className="model-controls">
      {!diagnostics && <AIToggle settings={settings} locked={locked} />}
      <div className="model-selection">
        <label>
          {diagnostics ? <Cpu aria-hidden /> : 'Model'}
          <span className="model-picker">
            <select aria-label="Model" title={data && (geminiModels.get(data.model) ?? data.model)}
              value={available ? data?.model : ''} disabled={disabled || !data?.models.length}
              onChange={event => void update({ action: 'select', model: event.target.value })}>
              {!available && <option value="" disabled>{data?.model || 'Select model'}</option>}
              {data?.models.map(model => {
                const label = geminiModels.get(model) ?? model
                return <option key={model} value={model}>
                  {diagnostics && geminiModels.has(model) ? label.replace(' (Google Cloud)', '') : label}
                </option>
              })}
            </select>
            {diagnostics && <ChevronDown aria-hidden />}
          </span>
        </label>
      </div>
      {data && data.levels.length > 0 && <label>
        Reasoning
        <span className="model-picker">
          <select value={data.reasoning[data.model] ?? data.levels[0]} disabled={disabled}
            onChange={event => void update({ action: 'select', model: data.model, level: event.target.value })}>
            {data.levels.map(level => <option key={level} value={level}>{levelLabels[level] ?? level}</option>)}
          </select>
          {diagnostics && <ChevronDown aria-hidden />}
        </span>
      </label>}
      {!diagnostics && <ModelActions settings={settings} locked={locked} />}
      {!diagnostics && <p role="status">{feedback(settings)}</p>}
    </div>
  )
}

export function ModelActions({ settings, locked, diagnostics }: ControlProps) {
  const { busy, data, update } = settings
  const disabled = busy || locked
  return <div className="model-actions">
    <button type="button" disabled={disabled} onClick={() => void update({ action: 'refresh' })}>
      {diagnostics && <RefreshCw aria-hidden />} Refresh models
    </button>
    <button type="button" disabled={disabled || !data} onClick={() => void update({ action: 'test' })}>
      {diagnostics && <Plug aria-hidden />} Test connection
    </button>
  </div>
}

export function AssistantFeedback({ settings }: ControlProps) {
  if (settings.ready && settings.data?.status === 'ready') return null
  return <p className="assistant-feedback" role="status">{feedback(settings)}</p>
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
