import { lazy, Suspense, useEffect, useRef, useState } from 'react'
import {
  ArrowUp, ChevronRight, Cpu, Gauge, LockKeyhole, Settings, SlidersHorizontal, Sparkles, Square, Terminal, TriangleAlert,
} from 'lucide-react'
import computer from './computer.svg'
import { diagnose, geminiModels, messages, type Report, type Turn } from '../api/diagnostics'
import { useAISettings } from '../hooks/useAISettings'
import { AIToggle, AssistantFeedback, ModelActions, ModelControls } from './AISettings'

const suggestions = [
  {
    icon: Gauge, title: 'Slow performance', description: 'Find out what’s slowing down your PC.',
    prompt: 'De ce merge lent laptopul?',
  },
  {
    icon: TriangleAlert, title: 'Recent errors', description: 'Review recent system errors.',
    prompt: 'Verifică dacă sunt erori recente în jurnalul sistemului meu.',
  },
  {
    icon: Cpu, title: 'CPU and memory', description: 'Check CPU and RAM usage.',
    prompt: 'Arată-mi un rezumat al utilizării CPU și RAM pe laptopul meu.',
  },
  {
    icon: SlidersHorizontal, title: 'Optimization', description: 'Get suggestions to improve performance.',
    prompt: 'Analizează CPU, RAM și procesele active de pe laptopul meu. Ce pot optimiza?',
  },
]

const Markdown = lazy(() => import('react-markdown'))

function Result({ model, answer, report, pending }: {
  model: string; answer: string; report: Report | null; pending: boolean
}) {
  return <section className="card diagnosis-result" aria-live="polite" aria-busy={pending}>
    <h2 className="result-label"><Sparkles aria-hidden /> Result · <span>{model}</span></h2>
    {!pending && answer && !report?.answer && <p className="result-note">Incomplete answer</p>}
    {answer && <div className="chat-answer">
      <Suspense fallback={<p>{answer}</p>}>
        <Markdown skipHtml disallowedElements={['img', 'a']} unwrapDisallowed
          components={{ h1: 'h3', h2: 'h3' }}>
          {answer}
        </Markdown>
      </Suspense>
    </div>}
    {report && report.status !== 'ok' && <p className="result-note">{messages[report.status]}</p>}
    {report && report.events.length > 0 && <div className="result-evidence">
      <h3>Tool activity &amp; evidence</h3>
      <ol>
        {report.events.map(({ name, outcome, evidence }, index) => (
          <li key={index}>
            <code>{name}</code> · {outcome}
            {evidence && <p>{evidence}</p>}
          </li>
        ))}
      </ol>
    </div>}
  </section>
}

type DiagnosticsProps = { online: boolean; active?: boolean; retry?: () => void }

export function Diagnostics({ online, active = true, retry }: DiagnosticsProps) {
  const settings = useAISettings(active)
  const [question, setQuestion] = useState('')
  const [askedModel, setAskedModel] = useState('')
  const [conversation, setConversation] = useState<{ cloud: boolean; turns: Turn[] }>()
  const cloud = geminiModels.has(settings.data?.model ?? '')
  const provider = cloud ? 'Gemini' : 'Ollama'
  const history = conversation?.cloud === cloud ? conversation.turns : []
  const [preview, setPreview] = useState('')
  const [pending, setPending] = useState(false)
  const [report, setReport] = useState<Report | null>(null)
  const [notice, setNotice] = useState('')
  const input = useRef<HTMLTextAreaElement>(null)
  const controller = useRef<AbortController | null>(null)
  useEffect(() => () => controller.current?.abort(), [])

  function edit(text: string) {
    setQuestion(text)
    setPreview('')
    setReport(null)
    setNotice('')
  }

  async function ask() {
    if (!online || pending || !question.trim() || !settings.ready || !settings.data) return
    const model = settings.data.model
    setAskedModel(model)
    const request = new AbortController()
    controller.current = request
    setPreview('')
    setPending(true)
    setReport(null)
    setNotice('')
    try {
      const text = question.trim().replace(/[\r\n]+/g, ' ')
      const result = await diagnose(text, model, request.signal, history, setPreview)
      if (request.signal.aborted) return
      setReport(result)
      if (result.answer) {
        const turn = { question: text, answer: result.answer.slice(0, 1200) }
        setConversation({ cloud, turns: [...history, turn].slice(-2) })
      }
    } catch {
      if (!request.signal.aborted) setNotice('Could not reach diagnostics. Check local access and try again.')
    } finally {
      if (request.signal.aborted) setNotice('Generation stopped.')
      controller.current = null
      setPending(false)
    }
  }

  // Keep the draft and request alive for the lifetime of this dashboard tab.
  if (!active) return null

  const answer = report?.answer ?? preview
  const connected = online && settings.ready && (!cloud || settings.data?.status === 'tested')
  const status = !online ? 'Monitoring offline' : settings.busy ? 'Checking…'
    : !settings.data || settings.action === 'error' ? 'Settings unavailable'
    : !settings.data.enabled ? 'AI disabled'
    : connected ? provider + ' connected' : settings.ready ? provider + ' configured' : provider + ' unavailable'

  return <>
    <header className="diagnostics-bar">
      <h1>
        <span aria-hidden="true"><Terminal /></span>
        Diagnostics
      </h1>
      <span className="assistant-status" data-connected={connected} role="status">{status}</span>
      <button type="button" className="assistant-settings" popoverTarget="assistant-options">
        <Settings aria-hidden /> Settings
      </button>
      <aside popover="auto" id="assistant-options" className="assistant-panel" aria-label="Assistant settings">
        <AIToggle settings={settings} locked={pending} diagnostics />
        <ModelActions settings={settings} locked={pending} diagnostics />
      </aside>
    </header>
    <div className="diagnosis">
      <div className="diagnosis-intro">
        <h2>Ask about your system</h2>
        <img src={computer} alt="" width="200" height="136" />
      </div>
      <form onSubmit={event => { event.preventDefault(); void ask() }}>
        <textarea ref={input} id="question" maxLength={400} value={question} disabled={pending}
          aria-label="Question in Romanian or English" placeholder="Describe an issue or ask a question..."
          onKeyDown={event => {
            if (event.key === 'Enter' && !event.shiftKey && !event.nativeEvent.isComposing) {
              event.preventDefault()
              void ask()
            }
          }}
          onChange={event => edit(event.target.value)} />
        <div className="question-actions">
          <ModelControls settings={settings} locked={pending} diagnostics />
          {conversation && <button className="new-chat" type="button" disabled={pending} onClick={() => {
            setConversation(undefined)
            edit('')
            input.current?.focus()
          }}>New chat</button>}
          {pending ? (
            <button type="button" className="ask" onClick={event => {
              event.preventDefault()
              controller.current?.abort()
            }}>
              <Square aria-hidden /> Stop
            </button>
          ) : (
            <button type="submit" className="ask" disabled={!online || !settings.ready || !question.trim()}>
              Ask {provider} <ArrowUp aria-hidden />
            </button>
          )}
        </div>
      </form>
      <p className="assistant-privacy">
        <LockKeyhole aria-hidden />
        {cloud
          ? 'Google receives your question, relevant system summaries and up to two previous Gemini exchanges. API charges may apply.'
          : 'Runs locally. Ollama can use system summaries and your last two exchanges.'}
        {' Keep sensitive details out.'}
      </p>
      <AssistantFeedback settings={settings} />
      <div className="diagnosis-notice" role="status">
        {!online && <p>Waiting for live monitoring. {retry && <button onClick={retry}>Retry</button>}</p>}
        {pending && !preview && <p>Waiting for {geminiModels.has(askedModel) ? 'Gemini' : 'Ollama'}…</p>}
        {notice && <p>{notice}</p>}
      </div>
      {(report || answer) && <Result model={askedModel} answer={answer} report={report} pending={pending} />}
      <section className="quick-checks" aria-labelledby="checks-heading">
        <h2 id="checks-heading">Quick checks</h2>
        {suggestions.map(({ icon: Icon, title, description, prompt }) => (
          <button key={title} type="button" disabled={pending} aria-label={title} onClick={() => {
            edit(prompt)
            input.current?.focus()
          }}>
            <Icon aria-hidden />
            <span><strong>{title}</strong>{description}</span>
            <ChevronRight aria-hidden />
          </button>
        ))}
      </section>
    </div>
  </>
}
