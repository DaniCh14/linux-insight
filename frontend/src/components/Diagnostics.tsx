import { useEffect, useRef, useState } from 'react'
import { Send, Sparkles } from 'lucide-react'
import { diagnose, messages, type Report } from '../api/diagnostics'
import { useOllama } from '../hooks/useOllama'
import { ModelControls } from './AISettings'

function Result({ report }: { report: Report }) {
  const { answer, events } = report
  return <>
    <p>{messages[report.status]}</p>
    {events.length > 0 && <>
      <h3>Tool activity &amp; evidence</h3>
      <ol>
        {events.map(({ name, outcome, evidence }, index) => (
          <li key={index}>
            <code>{name}</code> · {outcome}
            {evidence && <p>{evidence}</p>}
          </li>
        ))}
      </ol>
    </>}
    {answer && <>
      <h3>Hypothesis</h3><p>{answer.hypothesis}</p>
      <h3>Missing evidence</h3><p>{answer.missing}</p>
      <h3>Next check</h3><p>{answer.next_check}</p>
    </>}
  </>
}

export function Diagnostics({ online, active = true }: { online: boolean; active?: boolean }) {
  const settings = useOllama(active)
  const [question, setQuestion] = useState('De ce merge lent laptopul?')
  const [askedModel, setAskedModel] = useState('')
  const [pending, setPending] = useState(false)
  const [report, setReport] = useState<Report | null>(null)
  const [failed, setFailed] = useState(false)
  const controller = useRef<AbortController | null>(null)
  useEffect(() => () => controller.current?.abort(), [])

  async function ask() {
    if (!online || pending || !question.trim() || !settings.ready || !settings.data) return
    const model = settings.data.model
    setAskedModel(model)
    const request = new AbortController()
    controller.current = request
    setPending(true)
    setReport(null)
    setFailed(false)
    try {
      setReport(await diagnose(question.trim(), model, request.signal))
    } catch {
      setFailed(true)
    } finally {
      setPending(false)
    }
  }

  // Keep the draft and request alive for the lifetime of this dashboard tab.
  if (!active) return null

  return <section className="card diagnosis">
    <h2><Sparkles aria-hidden /> Ask about this computer</h2>
    <p>Ollama runs locally. Only topics and timestamped summaries go to the model.
      Each question starts a new diagnosis. The first answer may take longer while the model loads.</p>
    <ModelControls settings={settings} locked={pending} diagnostics />
    <form onSubmit={event => { event.preventDefault(); void ask() }}>
      <label htmlFor="question">Question in Romanian or English</label>
      <input id="question" maxLength={400} value={question} disabled={pending}
        placeholder="Type a question" onFocus={event => event.target.select()}
        onChange={event => { setQuestion(event.target.value); setReport(null); setFailed(false) }} />
      <button disabled={!online || !settings.ready || pending || !question.trim()}>
        <Send aria-hidden /> Ask Ollama
      </button>
    </form>
    <div role="status">
      {online && !question.trim() && <p>Type a question to enable Ask Ollama.</p>}
      {!online && <p>Waiting for live monitoring.</p>}
      {pending && <p>Checking local evidence and waiting for Ollama…</p>}
      {failed && <p>Could not reach diagnostics. Check local access and try again.</p>}
      {report && <><strong>Result · {askedModel}</strong><Result report={report} /></>}
    </div>
  </section>
}
