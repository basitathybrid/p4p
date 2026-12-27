// The words on the Rules & Disclaimer page. In `text`, a string is a paragraph and a list is a
// list of points. Anything in [square brackets] is still to be confirmed and is shown in gold.
// DRAFT puts a "not final yet" note on the page. Change UPDATED (the date players see) whenever
// the words change.

export const DRAFT = false
export const UPDATED = 'December 27, 2026'

export const LEGAL_PARTS = [
  {
    id: 'rules',
    label: 'Rules',
    sections: [
      { title: 'Who can join', text: [
        'You must be 18 or older. Our team approves every new account. We may ask for proof of your age or identity.',
      ] },
      { title: 'One account per player', text: [
        'Each person may have one account, with their own name, phone number and Player Mobile ID. Keep your password private.',
        'You can join more than one game room with the same account, and each room must approve you.',
      ] },
      { title: 'Points and rewards', text: [[
        'You earn points from daily missions, Refer a Friend and promos, when they are running.',
        'Today, 100 points equal $1 of game credit. The app always shows the current value.',
        'Only completed deposits made after you signed up count.',
        'If a deposit is refunded or fails, the points, cashback or tier progress it earned can be taken back.',
        'Points have no cash value. They can’t be sold or given to another player.',
      ]] },
      { title: 'Tiers and cashback', text: [[
        'Your tier depends on your deposits during your own 30-day period. The period starts with a deposit. When it ends, your tier and deposit total start again.',
        'When cashback is running, your tier sets your rate. Our team adds cashback to your game account.',
        'Deposits count after payment fees.',
        'Current rates and tier amounts are shown in the app.',
      ]] },
      { title: 'Game credit', text: [
        'You can ask to turn points into game credit. Your points are on hold while our team checks the request. If it is rejected or cancelled, they come back to you. Once the credit is added to your game, the points are used.',
      ] },
      { title: 'Refer a Friend', text: [
        'You and your friend can earn a reward when your friend signs up with your code and makes the required deposits. You must also be a regular player. Our team approves each reward, and there is a monthly limit. You can’t refer yourself.',
      ] },
      { title: 'Birthday Freeplay', text: [
        'You must be 18 or older and upload a valid US government ID. Your name and date of birth must match the ID.',
      ] },
      { title: 'Community and chat', text: [
        'Be respectful. Don’t post threats, hate, spam, sexual content or other people’s private details. We may remove posts or stop someone from posting.',
      ] },
      { title: 'Closing an account', text: [
        'We may pause or close an account for cheating, false details, more than one account or breaking these rules.',
        'To close your own account, contact us in Chat With Us.',
        'When an account is closed, any unused points are forfeited.',
      ] },
      { title: 'Changes', text: [
        'We may change or end rewards, promos and these rules. The date at the bottom shows the last update.',
      ] },
    ],
  },
  {
    id: 'disclaimer',
    label: 'Disclaimer',
    sections: [
      { title: 'About Play4Perks', text: [
        'Play4Perks is a rewards program run by FPK. FPK also runs the games.',
      ] },
      { title: 'Payments', text: [
        'Payments are handled by PayFe, not inside this app. For a payment problem, contact PayFe support.',
      ] },
      { title: 'No guarantee', text: [
        'Joining does not guarantee any winnings or rewards. Offers can change or run out. The app may sometimes be unavailable or show information late.',
      ] },
      { title: 'Playing responsibly', text: [
        'Only spend what you can afford. If playing stops being fun, take a break.',
      ] },
      { title: 'Where it is allowed', text: [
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
        'Your date of birth and a photo of your ID, only for Birthday Freeplay. We use them to confirm your name, your birthday and that you are 18 or older, and to prevent false claims. We don’t use them for account recovery.',
      ]] },
      { title: 'How we use it', text: [
        'To run your account, work out your rewards, answer your messages, send security codes by text and prevent cheating.',
      ] },
      { title: 'Who sees it', text: [
        'Our team and the services that help us run the app, such as PayFe for payments, Twilio for text messages and Amazon for storage. Other P4P members can see what you post. We do not sell your information.',
      ] },
      { title: 'How long we keep it', text: [[
        'ID photos: deleted once checked, or after 30 days if nobody has checked them.',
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
