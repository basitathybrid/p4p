import transactionsPicture from '../../assets/gold/transactions.webp'
import dailyMissionsPicture from '../../assets/gold/missions.webp'
import tiersPicture from '../../assets/gold/tiers.webp'
import cashbackPicture from '../../assets/gold/cashback.webp'
import birthdayPicture from '../../assets/gold/birthday.webp'
import claimCreditPicture from '../../assets/gold/claim.webp'
import myProfilePicture from '../../assets/gold/profile.webp'
import referFriendPicture from '../../assets/gold/refer.webp'
import settingsPicture from '../../assets/gold/settings.webp'
import chatPicture from '../../assets/gold/chat.webp'
import popularGamesPicture from '../../assets/gold/games.webp'
import completeProfilePicture from '../../assets/gold/complete-profile.webp'
import pointsPicture from '../../assets/gold/points.webp'
import rewardsPicture from '../../assets/gold/rewards.webp'
import homePicture from '../../assets/gold/home.webp'
import communityFeedPicture from '../../assets/gold/community.webp'
import membersApprovalPicture from '../../assets/gold/approvals.webp'
import playerDetailsPicture from '../../assets/gold/players.webp'
import manualUploadPicture from '../../assets/gold/upload.webp'
import homeBannersPicture from '../../assets/gold/banners.webp'
import creditSettingsPicture from '../../assets/gold/credit-settings.webp'
import auditLogsPicture from '../../assets/gold/audit.webp'
import loungeReportsPicture from '../../assets/gold/reports.webp'
import idVerificationsPicture from '../../assets/gold/ids.webp'
import staffPicture from '../../assets/gold/staff.webp'
import roomFeaturesPicture from '../../assets/gold/features.webp'
import payfeSyncPicture from '../../assets/gold/sync.webp'
import waitingPicture from '../../assets/gold/waiting.webp'
import approvedPicture from '../../assets/gold/approved.webp'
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
