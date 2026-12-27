import { Link, useSearchParams } from 'react-router-dom'
import { DRAFT, LEGAL_PARTS, UPDATED, partFrom, splitOpen } from '../../data/legalText'
import { HOME_PATH } from '../../routes'
import { AppLayout } from '../layout/AppLayout'
import { Icon } from '../ui/Icon'
import { PageTitle } from '../ui/PageTitle'
import './Rules.css'

function Line({ children }) {
  return splitOpen(children).map((piece, i) => (piece.startsWith('[') ? <mark key={i}>{piece}</mark> : piece))
}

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
      {DRAFT && <p className="rules-sample" role="note">Draft. This page is not final yet.</p>}
      <section className="rules-card" aria-label={part.label}>
        {part.sections.map(({ title, text, links = [], plain }, index) => (
          <details key={`${part.id}-${title}`} open={index === 0}>
            <summary><span>{plain ? title : `${index + 1}. ${title}`}</span></summary>
            {text.map((block, i) => (Array.isArray(block)
              ? <ul key={i}>{block.map((point) => <li key={point}><Line>{point}</Line></li>)}</ul>
              : <p key={i}><Line>{block}</Line></p>))}
            {links.length > 0 && (
              <div className="rules-links">
                {links.map(({ label, href }) => <a key={href} href={href} {...(href.startsWith('http') ? { target: '_blank', rel: 'noopener noreferrer' } : {})}>{label}</a>)}
              </div>
            )}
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
