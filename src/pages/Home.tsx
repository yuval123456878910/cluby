import { useState } from 'react'
import { Link, useNavigate } from 'react-router'
import { Field, LoadError, Loading, Message, Page, SettingsLink, useAction } from '../components/ui'
import { useI18n } from '../i18n'
import { createClub, hasRecoveryCode, myClubs } from '../lib/api'
import { useLive } from '../lib/useLive'

export function Home() {
  const { t } = useI18n()
  const [creating, setCreating] = useState(false)
  const { data, error, loading, retry } = useLive('home', 'clubs,members', async () => {
    const [clubs, hasCode] = await Promise.all([myClubs(), hasRecoveryCode()])
    return { clubs, hasCode }
  })

  return (
    <Page title={t(creating ? 'createClub' : 'myClubs')} action={<SettingsLink />}>
      {creating ? <CreateClub onCancel={() => setCreating(false)} />
        : loading ? <Loading />
        : error ? <LoadError error={error} retry={retry} />
        : data && (
          <>
            {data.clubs.length === 0 ? <Message title={t('noClubsTitle')} text={t('noClubsText')} /> : (
              <>
                {!data.hasCode && (
                  <div className="notice"><p>{t('recoveryBanner')}</p><Link to="/settings">{t('recoveryGet')}</Link></div>
                )}
                <ul className="list">
                  {data.clubs.map((club) => (
                    <li key={club.id}><Link className="club-link" to={`/club/${club.id}`}><bdi>{club.name}</bdi></Link></li>
                  ))}
                </ul>
              </>
            )}
            <button className={`button ${data.clubs.length ? '' : 'primary'}`} onClick={() => setCreating(true)}>{t('createClub')}</button>
            {data.clubs.length === 0 && <Link className="link" to="/settings">{t('useRecovery')}</Link>}
          </>
        )}
    </Page>
  )
}

function CreateClub({ onCancel }: { onCancel: () => void }) {
  const { t } = useI18n()
  const navigate = useNavigate()
  const { busy, run } = useAction()
  const [name, setName] = useState('')
  const [nickname, setNickname] = useState('')
  return (
    <form className="card" onSubmit={(e) => {
      e.preventDefault()
      void run(async () => navigate(`/club/${await createClub(name.trim(), nickname.trim())}`))
    }}>
      <Field label={t('clubName')} placeholder={t('clubNameExample')} maxLength={60} value={name} onChange={setName} autoFocus />
      <Field label={t('nickname')} hint={t('nicknameHint')} maxLength={24} value={nickname} onChange={setNickname} />
      <button className="button primary" disabled={busy || !name.trim() || !nickname.trim()}>{t('createClub')}</button>
      <button type="button" className="link" onClick={onCancel}>{t('cancel')}</button>
    </form>
  )
}
