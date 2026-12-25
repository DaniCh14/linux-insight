import { useEffect, useRef, useState } from 'react'
import { diagnose, messages, type Report } from '../api/diagnostics'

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

export function Diagnostics({ online }: { online: boolean }) {
  const [question, setQuestion] = useState('')
  const [pending, setPending] = useState(false)
  const [report, setReport] = useState<Report | null>(null)
  const [failed, setFailed] = useState(false)
  const controller = useRef<AbortController | null>(null)
  useEffect(() => () => controller.current?.abort(), [])

  async function ask() {
    if (!online || pending || !question.trim()) return
    const request = new AbortController()
    controller.current = request
    setPending(true)
    setReport(null)
    setFailed(false)
    try {
      setReport(await diagnose(question.trim(), request.signal))
    } catch {
      setFailed(true)
    } finally {
      setPending(false)
    }
  }

  return <section className="card diagnosis">
    <h2>Ask about this computer</h2>
    <p>When enabled, each question sends topics and timestamped summaries to OpenAI and may incur costs.
      Your wording stays local. Leave out personal information. Each question starts a new diagnosis.</p>
    <form onSubmit={event => { event.preventDefault(); void ask() }}>
      <label htmlFor="question">Question in Romanian or English</label>
      <input id="question" maxLength={400} value={question} disabled={pending}
        placeholder="De ce merge lent laptopul?"
        onChange={event => { setQuestion(event.target.value); setReport(null); setFailed(false) }} />
      <button disabled={!online || pending || !question.trim()}>Ask AI</button>
    </form>
    <div role="status">
      {!online && <p>Waiting for live monitoring.</p>}
      {pending && <p>Checking available evidence…</p>}
      {failed && <p>Could not reach diagnostics. Check local access and try again.</p>}
      {report && <Result report={report} />}
    </div>
  </section>
}
