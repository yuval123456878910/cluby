import { useEffect, useState } from 'react'
import { BrowserRouter, Link, Route, Routes } from 'react-router'
import { Message, Page, ToastProvider } from './components/ui'
import { I18nProvider, useI18n } from './i18n'
import { isConfigured } from './lib/supabase'
import { ClubPage } from './pages/ClubPage'
import { EditEvent, NewEvent } from './pages/EventForm'
import { EventPage } from './pages/EventPage'
import { Home } from './pages/Home'
import { Join } from './pages/Join'
import { NewPoll } from './pages/PollForm'
import { PollPage } from './pages/PollPage'
import { Rules } from './pages/Rules'
import { Settings } from './pages/Settings'

export function App() {
  return (
    <I18nProvider>
      <ToastProvider>
        <Offline />
        {isConfigured ? (
          <BrowserRouter>
            <Routes>
              <Route path="/" element={<Home />} />
              <Route path="/club/:id" element={<ClubPage />} />
              <Route path="/club/:id/new-event" element={<NewEvent />} />
              <Route path="/event/:id" element={<EventPage />} />
              <Route path="/event/:id/edit" element={<EditEvent />} />
              <Route path="/club/:id/new-vote" element={<NewPoll />} />
              <Route path="/club/:id/rules" element={<Rules />} />
              <Route path="/vote/:id" element={<PollPage />} />
              <Route path="/join/:code" element={<Join />} />
              <Route path="/settings" element={<Settings />} />
              <Route path="*" element={<NotFound />} />
            </Routes>
          </BrowserRouter>
        ) : <NotConfigured />}
      </ToastProvider>
    </I18nProvider>
  )
}

function Offline() {
  const { t } = useI18n()
  const [online, setOnline] = useState(navigator.onLine)
  useEffect(() => {
    const update = () => setOnline(navigator.onLine)
    window.addEventListener('online', update)
    window.addEventListener('offline', update)
    return () => {
      window.removeEventListener('online', update)
      window.removeEventListener('offline', update)
    }
  }, [])
  return online ? null : <div className="offline" role="alert">{t('offline')}</div>
}

function NotFound() {
  const { t } = useI18n()
  return <Page title=""><Message title={t('notFoundTitle')}><Link className="button primary" to="/">{t('home')}</Link></Message></Page>
}

function NotConfigured() {
  const { t } = useI18n()
  return <main className="page"><Message title={t('notConfigured')} /></main>
}
