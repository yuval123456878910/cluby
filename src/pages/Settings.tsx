import { useState } from 'react'
import { useNavigate } from 'react-router'
import { Field, LoadError, Loading, Page, useAction, useCopy, useToast } from '../components/ui'
import { useI18n } from '../i18n'
import { hasRecoveryCode, myClubs, newRecoveryCode, recoverAccess } from '../lib/api'
import { useLive } from '../lib/useLive'

export function Settings() {
  const { t, language, setLanguage } = useI18n()
  return (
    <Page title={t('settings')} back="/">
      <section className="card">
        <h2>{t('language')}</h2>
        <div className="row">
          <button className="button choice" lang="he" aria-pressed={language === 'he'} onClick={() => setLanguage('he')}>עברית</button>
          <button className="button choice" lang="en" aria-pressed={language === 'en'} onClick={() => setLanguage('en')}>English</button>
        </div>
      </section>
      <MyCode />
      <Recover />
    </Page>
  )
}

function MyCode() {
  const { t } = useI18n()
  const { busy, run } = useAction()
  const copy = useCopy()
  const [code, setCode] = useState('')
  const { data, error, loading, reload, retry } = useLive('recovery', '', async () => {
    const [exists, clubs] = await Promise.all([hasRecoveryCode(), myClubs()])
    return { exists, hasClubs: clubs.length > 0 }
  })
  return (
    <section className="card">
      <h2>{t('recoveryTitle')}</h2>
      <p>{t('recoveryText')}</p>
      {loading ? <Loading /> : error || !data ? <LoadError error={error} retry={retry} /> : code ? (
        <>
          <output className="code" dir="ltr">{code}</output>
          <p><strong>{t('recoverySaveNow')}</strong></p>
          <button className="button primary" onClick={() => copy(code)}>{t('copy')}</button>
        </>
      ) : !data.hasClubs ? <p className="muted">{t('recoveryNeedsClub')}</p> : (
        <>
          {data.exists && <p className="muted">{t('recoveryExists')}</p>}
          <button className="button" disabled={busy} onClick={() => (!data.exists || confirm(t('recoveryReplaceConfirm'))) && run(async () => {
            setCode(await newRecoveryCode())
            await reload()
          })}>{t(data.exists ? 'recoveryReplace' : 'recoveryNew')}</button>
        </>
      )}
    </section>
  )
}

function Recover() {
  const { t } = useI18n()
  const { busy, run } = useAction()
  const toast = useToast()
  const navigate = useNavigate()
  const [code, setCode] = useState('')
  return (
    <form className="card" onSubmit={(e) => {
      e.preventDefault()
      void run(async () => {
        await recoverAccess(code)
        toast('recoverDone')
        navigate('/')
      })
    }}>
      <h2>{t('recoverTitle')}</h2>
      <p>{t('recoverText')}</p>
      <Field label={t('recoverLabel')} dir="ltr" autoCapitalize="characters" placeholder="XXXX-XXXX-XXXX-XXXX-XXXX-XXXX" maxLength={40} value={code} onChange={setCode} />
      <button className="button" disabled={busy || !code.trim()}>{t('recoverButton')}</button>
    </form>
  )
}
