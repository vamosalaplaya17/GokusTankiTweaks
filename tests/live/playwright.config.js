// Live tests: the real client (from source, test mode) on the real game, lobby only: npm run test:live; a private battle: npm run test:battle
module.exports = {
  testDir: '.',
  testMatch: '*.spec.js',
  timeout: 6 * 60 * 1000,
  expect: { timeout: 15000 },
  workers: 1,
  fullyParallel: false,
  retries: 0,
  reporter: [['list']],
  outputDir: '../../test-results',
};
