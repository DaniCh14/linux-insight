import { useEffect, useRef, useState } from 'react'
import { Send, Sparkles } from 'lucide-react'
import { diagnose, geminiModels, messages, type Report, type Turn } from '../api/diagnostics'
import { useAISettings } from '../hooks/useAISettings'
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
  const settings = useAISettings(active)
  const [question, setQuestion] = useState('')
  const [askedModel, setAskedModel] = useState('')
  const [conversation, setConversation] = useState<{ cloud: boolean; turns: Turn[] }>()
  const cloud = geminiModels.has(settings.data?.model ?? '')
  const provider = cloud ? 'Gemini' : 'Ollama'
  const history = conversation?.cloud === cloud ? conversation.turns : []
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
        setConversation({ cloud, turns: [...history, turn].slice(-2) })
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
    <h2><Sparkles aria-hidden /> Ask {provider} about this computer or another topic</h2>
    <p>{cloud ? 'Google receives' : 'Ollama runs locally and receives'} your question, up to two previous exchanges and relevant
      system summaries. Leave out personal details, passwords and logs.</p>
    {conversation && <button className="new-chat" disabled={pending} onClick={() => {
      setConversation(undefined)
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
        <Send aria-hidden /> Ask {provider}
      </button>
    </form>
    <div role="status">
      {!online && <p>Waiting for live monitoring.</p>}
      {pending && <p>Waiting for {geminiModels.has(askedModel) ? 'Gemini' : 'Ollama'}…</p>}
      {failed && <p>Could not reach diagnostics. Check local access and try again.</p>}
      {report && <><strong>Result · {askedModel}</strong><Result report={report} /></>}
    </div>
  </section>
}
