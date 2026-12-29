import { useState } from 'react'
import { Link, Navigate, useNavigate, useParams } from 'react-router'
import { Field, LoadError, Loading, Page, useAction } from '../components/ui'
import { useI18n } from '../i18n'
import { joinClub, previewInvite } from '../lib/api'
import { useLive } from '../lib/useLive'

export function Join() {
  const { code = '' } = useParams()
  const { t } = useI18n()
  const navigate = useNavigate()
  const { busy, run } = useAction()
  const [nickname, setNickname] = useState('')
  const { data, error, loading, retry } = useLive(`join:${code}`, '', () => previewInvite(code))

  if (loading) return <Page title=""><Loading /></Page>
  if (error || !data) return <Page title="" back="/"><LoadError error={error} retry={retry} /></Page>
  if (data.already_member) return <Navigate to={`/club/${data.club_id}`} replace />

  return (
    <Page title={t('joinTitle', { name: data.name })}>
      <form className="card" onSubmit={(e) => {
        e.preventDefault()
        void run(async () => {
          const joined = await joinClub(code, nickname.trim())
          navigate(`/club/${joined.club_id}`, { replace: true })
        })
      }}>
        <Field label={t('nickname')} hint={t('nicknameHint')} maxLength={24} value={nickname} onChange={setNickname} autoFocus />
        <button className="button primary" disabled={busy || !nickname.trim()}>{t('joinButton')}</button>
      </form>
      <Link className="link" to="/settings">{t('haveCode')}</Link>
    </Page>
  )
}
