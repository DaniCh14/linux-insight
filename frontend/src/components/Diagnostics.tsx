import { useEffect, useRef, useState } from 'react'
import { Send, Sparkles } from 'lucide-react'
import { diagnose, messages, type Report, type Turn } from '../api/diagnostics'
import { useOllama } from '../hooks/useOllama'
import { ModelControls } from './AISettings'

function Result({ report }: { report: Report }) {
  const { answer, events } = report
  return <>
    {answer && <p className="chat-answer">{answer}</p>}
    {report.status !== 'ok' && <p>{messages[report.status]}</p>}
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
  </>
}

export function Diagnostics({ online, active = true }: { online: boolean; active?: boolean }) {
  const settings = useOllama(active)
  const [question, setQuestion] = useState('')
  const [askedModel, setAskedModel] = useState('')
  const [history, setHistory] = useState<Turn[]>([])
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
      const text = question.trim()
      const result = await diagnose(text, model, request.signal, history)
      setReport(result)
      if (result.answer) {
        const turn = { question: text, answer: result.answer.slice(0, 1200) }
        setHistory(previous => [...previous, turn].slice(-2))
      }
    } catch {
      setFailed(true)
    } finally {
      setPending(false)
    }
  }

  // Keep the draft and request alive for the lifetime of this dashboard tab.
  if (!active) return null

  return <section className="card diagnosis">
    <h2><Sparkles aria-hidden /> Ask Ollama about this computer or another topic</h2>
    <p>Ollama runs locally. It receives your question, up to two previous exchanges and relevant
      system summaries. Leave out personal details, passwords and logs.</p>
    {history.length > 0 && <button className="new-chat" disabled={pending} onClick={() => {
      setHistory([])
      setQuestion('')
      setReport(null)
      setFailed(false)
    }}>New chat</button>}
    <ModelControls settings={settings} locked={pending} diagnostics />
    <form onSubmit={event => { event.preventDefault(); void ask() }}>
      <label htmlFor="question">Question in Romanian or English</label>
      <input id="question" maxLength={400} value={question} disabled={pending}
        placeholder="Type a question"
        onChange={event => { setQuestion(event.target.value); setReport(null); setFailed(false) }} />
      <button disabled={!online || !settings.ready || pending || !question.trim()}>
        <Send aria-hidden /> Ask Ollama
      </button>
    </form>
    <div role="status">
      {!online && <p>Waiting for live monitoring.</p>}
      {pending && <p>Waiting for Ollama…</p>}
      {failed && <p>Could not reach diagnostics. Check local access and try again.</p>}
      {report && <><strong>Result · {askedModel}</strong><Result report={report} /></>}
    </div>
  </section>
}
