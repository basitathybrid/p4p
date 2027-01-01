// The words on the Rules & Disclaimer page. In `text`, a string is a paragraph and a list is a
// list of points. `links` are buttons under the text, and `plain` leaves out the number. Anything in [square brackets] is still to be confirmed and is shown in gold.
// DRAFT puts a "not final yet" note on the page. Change UPDATED (the date players see) whenever
// the words change.

export const DRAFT = false
export const UPDATED = 'December 31, 2026'

export const LEGAL_PARTS = [
  {
    id: 'rules',
    label: 'Rules',
    sections: [
      { title: 'Who Can Join', text: [
        'To use Play4Perks, you must be at least 18 years old.',
        'Every new account must be reviewed and approved by Play4Perks before participation. We may request valid proof of your age or identity.',
        'You may not use the service until any required verification is complete. If we cannot verify the information you provide, we may decline or restrict your account.',
      ] },
      { title: 'One Account Per Player', text: [
        'Each person may have only one Play4Perks account.',
        'Your account must use your own legal name, phone number and Player Mobile ID. You may not create or use another person’s account, share your login details, or allow someone else to use your account.',
        'Keep your password secure and notify us if you believe someone else has accessed your account.',
        'You may use the same account to request access to multiple game rooms. However, each game room must approve you separately. Approval by one room does not guarantee approval by another.',
      ] },
      { title: 'Points & Rewards', text: [
        'You may earn points through eligible daily missions, referral offers and promotions while those offers are active. Each offer may have its own requirements and limits, which will be displayed in the platform.',
        'Some game rooms have free games. The points you win fill a weekly meter, shown on the Games page; how many it holds depends on your tier. Once the meter is full you can claim all its points. A week runs from Monday to Sunday, US Eastern time: points in a meter that is not full by Monday 12 AM are lost. A full meter stays yours until you claim it.',
        'The current points-to-game-credit conversion rate is displayed in the app. For example, if the current rate is 100 points = $1 in game credit, that rate applies while displayed. Conversion rates may change.',
        'Only eligible deposits successfully completed after your Play4Perks account is created count toward rewards.',
        'Pending, failed, reversed or refunded deposits do not qualify. If a deposit is later refunded, reversed or found to be ineligible, we may remove or adjust the points, cashback or tier progress earned from it.',
        'Points are promotional rewards, not money. They have no cash value, cannot be withdrawn, sold, transferred or gifted to another player, and may only be used as permitted by Play4Perks.',
      ] },
      // As server/bonusRules.js does it (Damian, 2026-12-29).
      { title: 'Unlocking Free Rewards', text: [
        'Free rewards are unlocked in a game room once you have loaded $25 in total there. Until then you cannot:',
        [
          'Receive bonus points, such as from daily missions, the Daily Spin, the free games, promotions and referrals.',
          'Receive Birthday Freeplay.',
          'Request game credit for your points.',
        ],
        'If you signed up to the game room on or after December 31, 2026, you must also verify your birthday with your ID before you can receive bonus points or Birthday Freeplay there. You can do this once you have loaded the $25. Cashback, and game credit for it, do not need the ID check.',
        'The $25 can be one deposit or several. Deposits you completed before you signed up count toward this $25 only. Refunded deposits do not count.',
        'While your tier is Bronze, you can receive up to $25 in free rewards every 30 days in each game room. Bonus points and Birthday Freeplay count together toward this limit. The 30 days are counted from the day you signed up to that game room.',
        'This limit does not apply from Silver up. Cashback does not count toward it.',
      ] },
      { title: 'Tiers & Cashback', text: [
        'Your tier in a game room is Bronze, Silver, Gold or Diamond. It works in periods of your own, normally 30 days each:',
        [
          'Your eligible deposits add up. Your first one starts your 30 days.',
          'As soon as your total reaches a higher tier, you move up, and 30 new days start on that day.',
          'You keep a tier for its full 30 days. You never lose it earlier.',
          'What you deposit after reaching a tier decides the next 30 days. Enough for the same tier, and you keep it. Less, and you move down to the tier you reached.',
          'Then your total starts again from $0. Each deposit counts toward one period only, except while you are moving up, when your deposits add up.',
          'If you are still Bronze when your 30 days end, your next eligible deposit starts new ones.',
        ],
        'Example with Gold from $1,000 and Silver from $500: you reach Gold on January 5 and keep it through February 3. Deposit $1,000 or more after reaching it, by February 3, and you are Gold for 30 more days. Deposit $500 to $999, and you are Silver from February 4.',
        'A game room may give a free tier for a limited time. Your deposits go on counting during it. The Diamond Welcome Month is different: you are Diamond for 30 days, your deposits start from $0, and what you deposit in those days decides your tier for the next 30.',
        'Eligible deposits are counted at the full amount sent, before payment fees.',
        'Your tier determines the cashback rate available to you when the cashback program is active.',
        'Cashback is calculated according to the applicable program terms and added to your points automatically. You can then exchange those points for game credit.',
        'Current tier amounts, the number of days, cashback rates and program status are displayed in the app under Rewards & Tiers.',
        'Cashback is not guaranteed when the program is inactive.',
      ] },
      { title: 'Game Credit', text: [
        'You may request to exchange eligible points for game credit through the app or another method made available by Play4Perks.',
        'Requests can be made 7 days a week, only in the whole-dollar amounts offered. Points left over after a request stay in your balance.',
        'When you submit a request, the requested points are placed on hold and cannot be used for another reward while the request is being reviewed.',
        'If your request is declined or cancelled before game credit is issued, the held points will be returned to your available balance.',
        'If your request is approved and the game credit is successfully added to your game account, the points used for the exchange are deducted from your balance.',
        'Requests may be delayed or declined if information is missing, your account is not eligible, or activity requires further review.',
      ] },
      // Only the player who invites is rewarded (Damian, 2026-12-27).
      { title: 'Refer a Friend', text: [
        'You may invite a new player using your personal referral code.',
        'A referral reward may be earned only when all applicable requirements are met:',
        [
          'The invited person must be a new eligible player.',
          'They must register using your referral code.',
          'They must complete the required eligible deposits.',
          'You must meet the program’s active-player requirements.',
        ],
        'Only the player who made the referral may receive a reward, and only after Play4Perks verifies and approves the referral.',
        'You may not refer yourself, create additional accounts to generate referral rewards, or use false or misleading information to obtain rewards.',
        'Referral rewards are not guaranteed until approved by Play4Perks.',
      ] },
      { title: 'Birthday Freeplay', text: [
        'To qualify for Birthday Freeplay, you must be at least 18 years old and submit a valid, unexpired U.S. government-issued ID through the approved verification process.',
        'The name and date of birth on your ID must match your account.',
        'You must request the offer and meet the eligibility requirements displayed in the platform.',
        'Birthday Freeplay is limited to once a year per eligible player and is subject to account verification and approval.',
        'The amount, expiration date, eligible game rooms and any additional use restrictions will be displayed with the offer before you claim it.',
      ] },
      { title: 'Community & Chat', text: [
        'Treat other players and Play4Perks staff respectfully in all community areas and chats.',
        'You may not post or send:',
        [
          'Threats, harassment or intimidation.',
          'Hate speech or discriminatory content.',
          'Spam or unsolicited promotional messages.',
          'Sexually explicit content.',
          'Another person’s private or identifying information without permission.',
          'Fraudulent, impersonating or deceptive messages.',
        ],
        'We may remove content, restrict chat or posting privileges, suspend an account, or close an account when we reasonably believe these rules have been violated.',
        'Our response may depend on the seriousness or repetition of the conduct.',
      ] },
      { title: 'Account Suspension & Closure', text: [
        'Play4Perks may temporarily restrict, suspend or close an account if we reasonably believe it has been used for:',
        [
          'Cheating or fraudulent activity.',
          'False or misleading account information.',
          'Duplicate-account activity.',
          'Misuse or manipulation of rewards.',
          'Unauthorized account access.',
          'Other violations of these rules.',
        ],
        'Where appropriate, we may request additional information or give you an opportunity to explain before making a final decision. We may act immediately when necessary to protect players, game rooms or the integrity of the program.',
        'To voluntarily close your account, contact us through Chat With Us.',
        'Before closing your account, review any available points and pending reward requests.',
        'When your account is closed, unused points are forfeited. Pending rewards may be cancelled if eligibility requirements have not been met.',
      ] },
      { title: 'Changes to Rules & Rewards', text: [
        'Play4Perks may update these rules and may change, pause or discontinue rewards, cashback offers or promotions.',
        'The current version of these rules and the date of the latest update will be posted on this page. We may also provide notice through the app or another contact method associated with your account.',
        'Changes will take effect on the effective date stated in the updated terms.',
        'Unless an offer states otherwise, the terms applicable to a reward are those disclosed when you qualified for that reward, subject to corrections involving fraud, errors, refunded or reversed deposits, or other eligibility issues.',
        'Please check the app and this page regularly for current rules, offers and reward terms.',
      ] },
      { title: 'Questions?', plain: true, text: [
        'If you have questions about your account, points, rewards or eligibility, contact the Play4Perks team through Chat With Us.',
      ] },
    ],
  },
  {
    id: 'disclaimer',
    label: 'Disclaimer',
    sections: [
      { title: 'About Play4Perks', text: [
        'Play4Perks is a rewards system.',
      ] },
      { title: 'Payments', text: [
        'Payments are sent and received via PayFe.app. For a payment problem, contact PayFe support:',
      ], links: [
        // From PayFe's own website, 2026-12-27: Contact Us is at the bottom of its first page.
        { label: 'Open PayFe.app', href: 'https://payfe.app' },
        { label: 'Call +1 (919) 946-9688', href: 'tel:+19199469688' },
      ] },
      { title: 'No guarantee', text: [
        'Joining does not guarantee any winnings or rewards. Offers can change or run out. Play4Perks may not show data in real time. Please allow a sufficient amount of time for updates.',
      ] },
      { title: 'Play Responsibly', text: [
        'If playing stops being fun, take a break.',
      ] },
      { title: 'Where Is It Allowed', text: [
        'You are responsible for checking that taking part is legal where you live.',
      ] },
    ],
  },
  {
    id: 'privacy',
    label: 'Privacy',
    sections: [
      { title: 'What we collect', text: [[
        'Your name, phone number, email and Player Mobile ID',
        'Any social media accounts you choose to link',
        'Your transactions from PayFe',
        'Photos, posts and chat messages you provide through the platform',
        'Your date of birth and a photo of your ID, for Birthday Freeplay and to unlock free rewards for new accounts. We use them to confirm your name, your birthday and that you are 18 or older, and to prevent false claims. We don’t use them for account recovery.',
      ]] },
      { title: 'ID check with a selfie', text: [
        'To get Birthday Freeplay, and with a new account any free rewards, you verify your birthday with Didit, our ID checking partner. It is your choice: without it you do not get those rewards, and the rest of Play4Perks works the same.',
        [
          'On its own page, Didit takes photos of your ID and a selfie. It uses your face only to check that you are a real person and that you match the photo on your ID. It may also check your location and internet address to prevent false claims.',
          'Didit tells us the result, your name, your date of birth and details of the ID, such as its type, country and expiration date. We do not save your selfie. If the result is not clear, we also get the photo of your ID so our team can decide.',
          'We ask Didit to delete the check, with your ID photos and selfie, as soon as we have the result, or after about 7 days if you do not finish it.',
        ],
      ] },
      { title: 'How we use it', text: [
        'To run your account, work out your rewards, answer your messages, send security codes by text and prevent cheating.',
      ] },
      { title: 'Who sees it', text: [
        'Our team and the services that help us run the app, such as PayFe for payments, Twilio for text messages, Didit for ID checks and Amazon for storage. Other P4P members can see what you post. We do not sell your information.',
      ] },
      { title: 'How long we keep it', text: [[
        'ID photos we receive: deleted once checked, or after 30 days if nobody has checked them.',
        'Chat messages: deleted after about 90 days.',
        'Other details: kept while your account is open.',
      ]] },
      { title: 'Your choices and contact', text: [
        'To see, correct or delete your information, contact our support team through ‘Chat With Us.’',
      ] },
    ],
  },
]

export const partFrom = (id) => LEGAL_PARTS.find((part) => part.id === id) || LEGAL_PARTS[0]

// "a [b] c" becomes ['a ', '[b]', ' c'], so what is in brackets can be shown in gold.
export const splitOpen = (line) => line.split(/(\[[^\]]*\])/).filter(Boolean)
