import { useState } from 'react'
import { useParams } from 'react-router'
import { LoadError, Loading, Message, Page, useAction } from '../components/ui'
import { useI18n } from '../i18n'
import { loadClub, saveRules } from '../lib/api'
import { useLive } from '../lib/useLive'
import { NoAccess } from './ClubPage'

export function Rules() {
  const { id = '' } = useParams()
  const { t } = useI18n()
  const { busy, run } = useAction()
  const [draft, setDraft] = useState<string | null>(null)
  const { data, error, loading, reload, retry } = useLive(`rules:${id}`, 'clubs,members', () => loadClub(id))
  const back = `/club/${id}`
  if (loading) return <Page title={t('rules')} back={back}><Loading /></Page>
  if (error) return <Page title={t('rules')} back={back}><LoadError error={error} retry={retry} /></Page>
  if (!data) return <NoAccess />
  const { rules } = data.club
  const isOrganizer = data.me.role === 'organizer'

  if (draft !== null && isOrganizer) {
    return (
      <Page title={t('rules')} back={back}>
        <form className="card" onSubmit={(e) => {
          e.preventDefault()
          void run(async () => {
            await saveRules(id, draft.trim())
            await reload()
            setDraft(null)
          })
        }}>
          <label className="field">
            <span>{t('rulesText')}</span>
            <textarea dir="auto" rows={12} maxLength={5000} autoFocus value={draft} onChange={(e) => setDraft(e.target.value)} />
          </label>
          <button className="button primary" disabled={busy}>{t('save')}</button>
          <button type="button" className="link" onClick={() => setDraft(null)}>{t('cancel')}</button>
        </form>
      </Page>
    )
  }
  return (
    <Page title={t('rules')} back={back}>
      {rules ? <section className="card"><p className="notes" dir="auto">{rules}</p></section>
        : <Message title={t('noRules')} text={isOrganizer ? t('noRulesOrganizer') : undefined} />}
      {isOrganizer && <button className={`button ${rules ? '' : 'primary'}`} onClick={() => setDraft(rules)}>{t(rules ? 'editRules' : 'writeRules')}</button>}
    </Page>
  )
}
