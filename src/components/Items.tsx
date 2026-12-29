import { useState } from 'react'
import { useI18n } from '../i18n'
import { addItem, claimItem, deleteItem, releaseItem, type ClubEvent, type Item, type Member } from '../lib/api'
import { useAction } from './ui'

export function Items({ event, items, members, me, reload }: { event: ClubEvent; items: Item[]; members: Member[]; me: Member; reload: () => Promise<void> }) {
  const { t } = useI18n()
  const { busy, run } = useAction()
  const [name, setName] = useState('')
  const isOrganizer = me.role === 'organizer'
  if (!items.length && !isOrganizer) return null

  // Reload even after a failure: someone else may just have taken the item.
  const change = (action: () => Promise<void>) => run(async () => {
    try {
      await action()
    } finally {
      await reload()
    }
  })

  return (
    <section className="card">
      <h2>{t('whatToBring')}</h2>
      {items.length === 0 && <p className="muted">{t('noItems')}</p>}
      <ul className="people">
        {items.map((item) => {
          const holder = members.find((m) => m.id === item.claimed_by)
          const mine = holder?.id === me.id
          return (
            <li key={item.id} className="item">
              <span className="item-name">
                <strong dir="auto">{item.name}</strong>
                {holder && <small className={`tag ${mine ? 'answer-yes' : ''}`}>{mine ? t('youBring') : t('brings', { name: holder.nickname })}</small>}
              </span>
              {(!holder || mine) && (
                <button className="button" disabled={busy} aria-label={`${t(mine ? 'releaseItem' : 'claimItem')}: ${item.name}`}
                  onClick={() => change(() => (mine ? releaseItem(item.id) : claimItem(item.id)))}>
                  {t(mine ? 'releaseItem' : 'claimItem')}
                </button>
              )}
              {isOrganizer && (
                <button className="icon-button" disabled={busy} aria-label={`${t('deleteItem')}: ${item.name}`}
                  onClick={() => confirm(t('deleteItemConfirm', { name: item.name })) && change(() => deleteItem(item.id))}>
                  <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6 6l12 12M18 6L6 18" /></svg>
                </button>
              )}
            </li>
          )
        })}
      </ul>
      {isOrganizer && (
        <form className="add-item" onSubmit={(e) => {
          e.preventDefault()
          void change(async () => {
            await addItem(event, name.trim())
            setName('')
          })
        }}>
          <input dir="auto" autoComplete="off" maxLength={60} aria-label={t('itemName')} placeholder={t('itemExample')} value={name} onChange={(e) => setName(e.target.value)} />
          <button className="button" disabled={busy || !name.trim()}>{t('addItem')}</button>
        </form>
      )}
    </section>
  )
}
