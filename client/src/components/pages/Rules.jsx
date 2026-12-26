import { Link, useSearchParams } from 'react-router-dom'
import { LEGAL_PARTS, SAMPLE, UPDATED, partFrom } from '../../data/legalText'
import { HOME_PATH } from '../../routes'
import { AppLayout } from '../layout/AppLayout'
import { Icon } from '../ui/Icon'
import { PageTitle } from '../ui/PageTitle'
import './Rules.css'

function RulesContent() {
  const [params, setParams] = useSearchParams()
  const part = partFrom(params.get('part'))
  return (
    <div className="rules-page">
      <PageTitle picture="rules" title="Rules & Disclaimer" />
      <nav className="rules-tabs" aria-label="Rules, disclaimer and privacy">
        {LEGAL_PARTS.map(({ id, label }) => (
          <button key={id} type="button" aria-current={id === part.id ? 'page' : undefined} onClick={() => setParams({ part: id }, { replace: true })}>{label}</button>
        ))}
      </nav>
      {SAMPLE && <p className="rules-sample" role="note">Sample text. The final wording is coming soon.</p>}
      <section className="rules-card" aria-label={part.label}>
        {part.sections.map(({ title, text }, index) => (
          <details key={`${part.id}-${title}`} open={index === 0}>
            <summary><span>{index + 1}. {title}</span></summary>
            {text.map((paragraph, i) => <p key={i}>{paragraph}</p>)}
          </details>
        ))}
      </section>
      {UPDATED && <p className="rules-updated">Last updated: {UPDATED}</p>}
    </div>
  )
}

export function CustomerRulesPage() {
  return <AppLayout route="customer"><RulesContent /></AppLayout>
}

// For anyone, without logging in: opened from the home page and from sign-up.
export function RulesPage() {
  return (
    <main className="rules-public">
      <header>
        <Link to={HOME_PATH} className="rules-back"><Icon name="chevron" /> Home</Link>
        <Link to={HOME_PATH}><img src="/images/p4p-logo.png" alt="Play4Perks" /></Link>
      </header>
      <RulesContent />
    </main>
  )
}
