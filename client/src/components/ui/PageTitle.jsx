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
import homePicture from '../../assets/home-house.svg'
import communityFeedPicture from '../../assets/community-feed.svg'
import membersApprovalPicture from '../../assets/members-approval.svg'
import playerDetailsPicture from '../../assets/player-details.svg'
import manualUploadPicture from '../../assets/manual-upload.svg'
import homeBannersPicture from '../../assets/home-banners.svg'
import creditSettingsPicture from '../../assets/credit-settings.svg'
import auditLogsPicture from '../../assets/audit-logs.svg'
import loungeReportsPicture from '../../assets/lounge-reports.svg'
import idVerificationsPicture from '../../assets/id-verifications.svg'
import staffPicture from '../../assets/staff-members.svg'
import roomFeaturesPicture from '../../assets/room-features.svg'
import payfeSyncPicture from '../../assets/payfe-sync.svg'
import waitingPicture from '../../assets/waiting-approval.svg'
import approvedPicture from '../../assets/approved-players.svg'
import './PlayerPages.css'
import './StaffPages.css'

// Every menu, tile and page title takes its picture from here, so they always match.
export const PICTURES = {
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
  home: homePicture,
  feed: communityFeedPicture,
  approvals: membersApprovalPicture,
  players: playerDetailsPicture,
  upload: manualUploadPicture,
  banners: homeBannersPicture,
  creditSettings: creditSettingsPicture,
  audit: auditLogsPicture,
  reports: loungeReportsPicture,
  ids: idVerificationsPicture,
  staff: staffPicture,
  features: roomFeaturesPicture,
  sync: payfeSyncPicture,
  waiting: waitingPicture,
  approved: approvedPicture,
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

// The heading of a staff page, inside its banner: the picture from the menu beside the name.
export function StaffTitle({ picture, className = '', children }) {
  return <h1 className={`staff-title ${className}`}><TilePicture name={picture} className="page-title-picture" /><span>{children}</span></h1>
}
