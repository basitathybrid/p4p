import transactionsPicture from '../../assets/transactions.png'
import dailyMissionsPicture from '../../assets/daily-missions.png'
import tiersPicture from '../../assets/tiers-rewards.svg'
import cashbackPicture from '../../assets/cashback.png'
import birthdayPicture from '../../assets/birthday.png'
import claimCreditPicture from '../../assets/claim-credit.png'
import myProfilePicture from '../../assets/my-profile.svg'
import referFriendPicture from '../../assets/refer-friend.svg'
import settingsPicture from '../../assets/settings-gear.svg'
import chatPicture from '../../assets/chat-with-us.svg'
import popularGamesPicture from '../../assets/popular-games.svg'
import completeProfilePicture from '../../assets/complete-profile.svg'
import pointsPicture from '../../assets/my-points.png'
import rewardsPicture from '../../assets/my-rewards.png'
import './PlayerPages.css'

// The same pictures as the home page's tiles, so a page and its tile always match.
const PICTURES = {
  transactions: transactionsPicture,
  missions: dailyMissionsPicture,
  tiers: tiersPicture,
  cashback: cashbackPicture,
  birthday: birthdayPicture,
  claim: claimCreditPicture,
  profile: myProfilePicture,
  refer: referFriendPicture,
  settings: settingsPicture,
  chat: chatPicture,
  games: popularGamesPicture,
  complete: completeProfilePicture,
  points: pointsPicture,
  rewards: rewardsPicture,
}

export function TilePicture({ name, className = '' }) {
  return <span className={`stat-picture ${className}`} aria-hidden="true"><img src={PICTURES[name]} alt="" /></span>
}

// The top of every player page: its tile's picture, its name and, when it helps, one short line.
export function PageTitle({ picture, title, note }) {
  return (
    <header className="page-title">
      <TilePicture name={picture} className="page-title-picture" />
      <div><h1>{title}</h1>{note && <p>{note}</p>}</div>
    </header>
  )
}
