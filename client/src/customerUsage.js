// The player's tier and deposits, from the server's answer about their account.
export const customerUsage = (data) => ({
  ...data.usage, period_days: data.periodDays, next_period_days: data.nextPeriodDays, tier_thresholds: data.tierThresholds || [],
  tier_welcome: data.tierWelcome || null, transactionTotal: data.transactionTotal, diamond_show: data.diamondShow || null, monthly_board: data.monthlyBoard || null,
})
