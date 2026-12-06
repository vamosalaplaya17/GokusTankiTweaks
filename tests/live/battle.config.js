// The battle checks alone (npm run test:battle): a private battle with only you in it. ~1:45 minutes.
process.env.TK_ONLY = 'battle';
module.exports = { ...require('./playwright.config.js'), timeout: 10 * 60 * 1000 };
