import { useI18n } from '../i18n'
import { formatDate, formatPrice, formatTime } from '../lib/format'

/** Date, time and price of an event or of a place in a vote. */
export function Spotline({ spot }: { spot: { starts_at: string | null; price: number | null } }) {
  const { t, language } = useI18n()
  return (
    <>
      {spot.starts_at && <span>{formatDate(spot.starts_at, language)}, <bdi>{formatTime(spot.starts_at, language)}</bdi></span>}
      {spot.price !== null && <span>{Number(spot.price) === 0 ? t('free') : t('perPerson', { price: formatPrice(spot.price, language) })}</span>}
    </>
  )
}
