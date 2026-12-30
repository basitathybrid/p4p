import { Component } from 'react'

// When a page breaks, React takes everything away and only the dark background is left. This shows a
// Reload button instead and reports the error. The words, the look and the report are in index.html
// (window.p4pOops), because they are also needed when the app itself does not load.
export class CrashScreen extends Component {
  state = { broken: false }

  static getDerivedStateFromError() {
    return { broken: true }
  }

  componentDidCatch(error, info) {
    window.p4pOops?.report('crash', `${error?.stack || error} ${info?.componentStack || ''}`)
    // The phone's back button changes the address only: load that page.
    window.addEventListener('popstate', () => window.location.reload())
  }

  render() {
    if (!this.state.broken) return this.props.children
    return <div className="oops" role="alert" dangerouslySetInnerHTML={{ __html: window.p4pOops?.html('Something went wrong', 'Tap Reload to continue. Your points and account are safe.') || '' }} />
  }
}
