export const roles = {
  customer: {
    name: 'Customer',
    path: '/customer',
    sidebar: ['Home', 'Rewards', 'Transactions', 'Play & Earn', 'My Profile & Logins', 'Support', 'FAQ'],
    user: {
      name: 'Ava Johnson',
      role: 'Customer',
      email: 'ava.johnson@example.com',
      phone: '+1 (919) 555-0147',
    },
    activity: [
      ['May 28, 2026', 'Deposit', 'Ultra Panda', '$25.00', 'Completed', 'TRX-1105'],
      ['May 27, 2026', 'Reward', 'Diamond Dragon', '$18.50', 'Completed', 'TRX-1104'],
      ['May 25, 2026', 'Win', 'Fortune Tiger', '$42.00', 'Completed', 'TRX-1103'],
      ['May 23, 2026', 'Bonus', 'Cash Frenzy', '$12.00', 'Completed', 'TRX-1102'],
      ['May 20, 2026', 'Withdrawal', 'Wallet', '$80.00', 'Completed', 'TRX-1101'],
    ],
  },
  basic: {
    name: 'Basic User',
    path: '/basic-user',
    // Only what the game room's master gave this person is shown (staffAccess.js).
    sidebar: ['Dashboard', 'Analytics', 'Members Approval', 'Sign Up Problems', 'Sign Up Scanner', 'Player Details', 'All Transactions', 'Game Credit Requests', 'Game Accounts', 'Rewards & Tiers', 'Game Credit Configuration', 'Daily Missions', 'Birthday Freeplay', 'ID Verifications', 'Promos', 'Daily Spin', 'Cashback', 'Refer a Friend', 'Community Feed', 'Lounge Reports', 'Home Banners', 'Arrange Games', 'Send a Message', 'Audit Logs', 'Incident Reports', 'Request a Feature', 'Support Chat', 'Settings'],
    user: { name: 'Staff', role: 'PayFe Basic User' },
    customers: [
      ['Ava Johnson', '+1 (919) 555-0147', 'Gold', '$12,450.00', '28', 'May 26, 2026'],
      ['Liam Thompson', '+1 (704) 555-0189', 'Silver', '$7,820.50', '19', 'May 25, 2026'],
      ['Sophia Martinez', '+1 (310) 555-0123', 'Gold', '$9,305.20', '31', 'May 24, 2026'],
      ['Ethan Brown', '+1 (617) 555-0166', 'Bronze', '$2,150.75', '8', 'May 24, 2026'],
      ['Mia Davis', '+1 (808) 555-0135', 'Silver', '$6,720.00', '17', 'May 23, 2026'],
      ['Noah Wilson', '+1 (908) 555-0178', 'Gold', '$10,230.90', '24', 'May 23, 2026'],
      ['Olivia Garcia', '+1 (623) 555-0190', 'Bronze', '$1,845.30', '7', 'May 22, 2026'],
      ['James Anderson', '+1 (214) 555-0133', 'Diamond', '$15,980.40', '36', 'May 22, 2026'],
      ['Charlotte Lee', '+1 (503) 555-0197', 'Silver', '$5,640.25', '15', 'May 21, 2026'],
    ],
    selected: {
      name: 'Ava Johnson',
      phone: '+1 (919) 555-0147',
      status: 'Approved',
      email: 'ava.johnson@example.com',
      mobileId: 'M-120-777-872',
      facebook: 'fb.com/ava.johnson',
      instagram: '@avajplays',
      telegram: '@avajohnson99',
      lifetime: '$12,450.00',
      transactions: '28',
      lastActive: 'May 26, 2026',
      tier: 'Gold',
      summary: { bronze: 25, silver: 40, gold: 25, diamond: 10 },
      history: [
        ['TXN-206-001245', 'Buy', 'May 26, 2026', '$250.00', 'Completed'],
        ['TXN-206-001244', 'Receive', 'May 26, 2026', '$150.00', 'Completed'],
        ['TXN-206-001243', 'Send', 'May 25, 2026', '$300.00', 'Completed'],
        ['TXN-206-001242', 'Buy', 'May 25, 2026', '$500.00', 'Completed'],
      ],
    },
  },
  supervisor: {
    name: 'Supervisor',
    path: '/supervisor',
    sidebar: ['Dashboard', 'Analytics', 'Members Approval', 'Sign Up Problems', 'Sign Up Scanner', 'Player Details', 'All Transactions', 'Tier Configuration', 'Home Banners', 'Arrange Games', 'Community Feed', 'Daily Missions', 'Game Credit', 'Game Accounts', 'Promos', 'Daily Spin', 'Cashback', 'Send a Message', 'Audit Logs', 'Support Chat', 'Lounge Reports', 'ID Verifications', 'Birthday Freeplay', 'Refer a Friend', 'Staff', 'Incident Reports', 'Chat Strikes', 'Request a Feature', 'Game Room Features', 'Feature Requests', 'Monthly Leaderboard', 'Inactive Accounts', 'PayFe Sync', 'Settings'],
    user: { name: 'Maria Rodriguez', role: 'Supervisor' },
    stats: [
      { title: 'Waiting for Approval', value: '0', note: 'Queue is clear', tone: 'blue', picture: 'waiting', to: '/supervisor/approvals' },
      { title: 'Approved Players', value: '0', note: 'No approved players yet', tone: 'green', picture: 'approved', to: '/supervisor/customers' },
    ],
    queue: [
      ['Mia Thompson', '+1 (407) 555-2999', 'Submitted on May 26, 2026 10:15 AM'],
      ['Derek Johnson', '+1 (407) 555-4421', 'Submitted on May 26, 2026 9:32 AM'],
    ],
    details: {
      name: 'Mia Thompson',
      phone: '+1 (407) 555-2999',
      email: 'mia.thompson@example.com',
      mobileId: 'M-120-777-872',
      facebook: 'facebook.com/mia.thompson',
      instagram: '@miajplays',
      telegram: '@mia_99',
      status: 'Pending Review',
    },
    workflow: [
      { label: 'Submitted', count: '0' },
      { label: 'Pending Supervisor Review', count: '0' },
      { label: 'Approved / Rejected', count: '0' },
      { label: 'Active & Eligible', count: '0' },
    ],
    upload: {
      fileName: 'No uploads yet',
      uploadedAt: '0',
      rows: 0,
      skipped: 0,
      unmatched: 0,
    },
    tiers: [
      ['Bronze', '$0', 'Entry level rewards'],
      ['Silver', '$0', 'Better rewards & perks'],
      ['Gold', '$0', 'Premium rewards'],
      ['Diamond', '$0', 'Exclusive rewards'],
    ],
  },
}

export const tierMap = {
  Bronze: 'tier-bronze',
  Silver: 'tier-silver',
  Gold: 'tier-gold',
  Diamond: 'tier-diamond',
}

export default roles
