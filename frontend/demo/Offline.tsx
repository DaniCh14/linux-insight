export function AISettings() {
  return (
    <section className="card">
      <h2>AI diagnostics</h2>
      <p>This offline demo has no model connection. In the installed app you can choose
        Ollama or Gemini and ask questions in English or Romanian.</p>
    </section>
  )
}

export function Diagnostics({ active }: { active: boolean }) {
  if (!active) return null
  return (
    <>
      <h1>Diagnostics</h1>
      <AISettings />
    </>
  )
}
