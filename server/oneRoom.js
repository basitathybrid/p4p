// One phone number, one account, as many game rooms as the player wants: points and tier are separate in each.
// (Damian, 2027-01-02: "I need people to have one phone number and multiple accounts". For one night a number
// could be in one room only.) A second sign-up with the same number makes no second account: the player signs
// in and adds the room there.
const existsText = (roomName) => `You already have a Play4Perks account. Log in with this number to add ${roomName} to it.`;

// Two changes to one player's rooms at the same moment wait for each other here.
const lockLogin = (conn, phone) => conn.query('SELECT phone FROM customers WHERE phone = ? FOR UPDATE', [phone]);

module.exports = { existsText, lockLogin };
