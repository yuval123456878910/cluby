import { Link, useNavigate, useParams } from 'react-router'
import { Invite } from '../components/Invite'
import { LoadError, Loading, Message, Page, useAction } from '../components/ui'
import { useI18n } from '../i18n'
import { loadClub, removeMember, setRole, type Member } from '../lib/api'
import { useLive } from '../lib/useLive'

export function ClubPage() {
  const { id = '' } = useParams()
  const { t } = useI18n()
  const navigate = useNavigate()
  const { busy, run } = useAction()
  const { data, error, loading, reload, retry } = useLive(`club:${id}`, 'clubs,members', () => loadClub(id))

  if (loading) return <Page title="" back="/"><Loading /></Page>
  if (error) return <Page title="" back="/"><LoadError error={error} retry={retry} /></Page>
  if (!data) return <NoAccess />

  const { club, members, me, inviteCode } = data
  const isOrganizer = me.role === 'organizer'
  const change = (action: () => Promise<void>) => run(async () => {
    await action()
    await reload()
  })

  return (
    <Page title={club.name} back="/">
      {inviteCode && <Invite club={club} code={inviteCode} onChange={reload} />}
      <section className="card">
        <h2>{t('members', { n: members.length })}</h2>
        <ul className="people">
          {members.map((member) => (
            <li key={member.id}>
              <Person member={member} isMe={member.id === me.id} />
              {isOrganizer && member.id !== me.id && (
                <details>
                  <summary aria-label={`${t('manage')}: ${member.nickname}`}>{t('manage')}</summary>
                  <div className="row">
                    <button className="button" disabled={busy}
                      onClick={() => change(() => setRole(member.id, member.role === 'organizer' ? 'member' : 'organizer'))}>
                      {t(member.role === 'organizer' ? 'removeOrganizer' : 'makeOrganizer')}
                    </button>
                    <button className="button danger" disabled={busy}
                      onClick={() => confirm(t('removeConfirm', { name: member.nickname })) && change(() => removeMember(member.id))}>
                      {t('removeMember')}
                    </button>
                  </div>
                </details>
              )}
            </li>
          ))}
        </ul>
      </section>
      <button className="link danger" disabled={busy} onClick={() => confirm(t('leaveConfirm')) && run(async () => {
        await removeMember(me.id)
        navigate('/', { replace: true })
      })}>{t('leaveClub')}</button>
    </Page>
  )
}

function Person({ member, isMe }: { member: Member; isMe: boolean }) {
  const { t } = useI18n()
  return (
    <span className="person">
      <bdi>{member.nickname}</bdi>
      {isMe && <small className="tag">{t('you')}</small>}
      {member.role === 'organizer' && <small className="tag strong">{t('organizer')}</small>}
    </span>
  )
}

export function NoAccess() {
  const { t } = useI18n()
  return (
    <Page title="" back="/">
      <Message title={t('notMemberTitle')} text={t('notMemberText')}>
        <Link className="button primary" to="/settings">{t('useRecovery')}</Link>
      </Message>
    </Page>
  )
}
