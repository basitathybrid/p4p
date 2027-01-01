import transactionsPicture from '../../assets/gold/transactions.png'
import dailyMissionsPicture from '../../assets/gold/missions.png'
import tiersPicture from '../../assets/gold/tiers.png'
import cashbackPicture from '../../assets/gold/cashback.png'
import birthdayPicture from '../../assets/gold/birthday.png'
import claimCreditPicture from '../../assets/gold/claim.png'
import myProfilePicture from '../../assets/gold/profile.png'
import referFriendPicture from '../../assets/gold/refer.png'
import settingsPicture from '../../assets/gold/settings.png'
import chatPicture from '../../assets/gold/chat.png'
import popularGamesPicture from '../../assets/gold/games.png'
import completeProfilePicture from '../../assets/gold/complete-profile.png'
import depositsPicture from '../../assets/gold/deposits.png'
import pointsPicture from '../../assets/gold/points.png'
import rewardsPicture from '../../assets/gold/rewards.png'
import homePicture from '../../assets/gold/home.png'
import communityFeedPicture from '../../assets/gold/community.png'
import membersApprovalPicture from '../../assets/gold/approvals.png'
import playerDetailsPicture from '../../assets/gold/players.png'
import manualUploadPicture from '../../assets/gold/upload.png'
import homeBannersPicture from '../../assets/gold/banners.png'
import creditSettingsPicture from '../../assets/gold/credit-settings.png'
import auditLogsPicture from '../../assets/gold/audit.png'
import loungeReportsPicture from '../../assets/gold/reports.png'
import idVerificationsPicture from '../../assets/gold/ids.png'
import staffPicture from '../../assets/gold/staff.png'
import roomFeaturesPicture from '../../assets/gold/features.png'
import payfeSyncPicture from '../../assets/gold/sync.png'
import promosPicture from '../../assets/gold/promos.png'
import happyHourPicture from '../../assets/gold/happy-hour.png'
import waitingPicture from '../../assets/gold/waiting.png'
import approvedPicture from '../../assets/gold/approved.png'
import rulesPicture from '../../assets/gold/rules.svg'
import scannerPicture from '../../assets/gold/scanner.svg'
import ideaPicture from '../../assets/gold/idea.svg'
import gorillaPicture from '../../assets/gold/gorilla.png'
import analyticsPicture from '../../assets/gold/analytics.svg'
import incidentPicture from '../../assets/gold/incident.svg'
import strikesPicture from '../../assets/gold/strikes.svg'
import messagePicture from '../../assets/gold/message.svg'
import trophyPicture from '../../assets/gold/trophy.svg'
import spinPicture from '../../assets/gold/spin.svg'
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
  trophy: trophyPicture,
  deposits: depositsPicture,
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
  promos: promosPicture,
  happyHour: happyHourPicture,
  waiting: waitingPicture,
  approved: approvedPicture,
  rules: rulesPicture,
  spin: spinPicture,
  scanner: scannerPicture,
  message: messagePicture,
  idea: ideaPicture,
  incident: incidentPicture,
  strikes: strikesPicture,
  analytics: analyticsPicture,
  gorilla: gorillaPicture,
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
