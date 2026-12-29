import { useEffect, useState } from 'react'
import { useI18n } from '../i18n'
import { replaceInvite, type Club } from '../lib/api'
import { useAction, useCopy, useToast } from './ui'

export function Invite({ club, code, main, onChange }: { club: Club; code: string; main: boolean; onChange: () => Promise<void> }) {
  const { t } = useI18n()
  const { busy, run } = useAction()
  const toast = useToast()
  const copy = useCopy()
  const [showQr, setShowQr] = useState(false)
  const [qr, setQr] = useState('')
  const link = `${location.origin}/join/${code}`

  useEffect(() => {
    if (!showQr) return
    let active = true
    setQr('')
    void import('qrcode').then((m) => m.toDataURL(link, { width: 480, margin: 2 })).then((image) => active && setQr(image))
    return () => {
      active = false
    }
  }, [showQr, link])

  return (
    <section className="card">
      <h2>{t('invite')}</h2>
      <a className={`button ${main ? 'primary' : ''}`} target="_blank" rel="noreferrer"
        href={`https://wa.me/?text=${encodeURIComponent(t('inviteMessage', { name: club.name, link }))}`}>
        {t('shareWhatsApp')}
      </a>
      <div className="row">
        <button className="button" onClick={() => copy(link)}>{t('copyLink')}</button>
        <button className="button" aria-expanded={showQr} onClick={() => setShowQr(!showQr)}>{t(showQr ? 'hideQr' : 'showQr')}</button>
      </div>
      {showQr && (qr ? <img className="qr" src={qr} alt={t('qrLabel')} /> : <div className="qr bone" />)}
      <button className="link" disabled={busy} onClick={() => confirm(t('replaceLinkConfirm')) && run(async () => {
        await replaceInvite(club.id)
        await onChange()
        toast('linkReplaced')
      })}>{t('replaceLink')}</button>
    </section>
  )
}
