# SmartFare Upgrade
Additive SmartFare modules include (1) smooth interpolation between owner fare anchors, (2) traffic and demand adjustment caps (default 15% combined), (3) pickup-inclusive driver net estimates including allocated daily activation fee, (4) fare integrity audit and passenger ceiling flags, and (5) scenario simulator covering 117 route scenarios.
Existing production quote/dispatch paths are intentionally not modified yet. This is staged for review and test first; approved anchor prices, R30 daily activation, 12% commission and reward economics remain unchanged until a separately reviewed integration commit.
Run tests: `cd services/api && node --test src/smartfare-controls.test.mjs`
Run simulator: `cd services/api && node scripts/smartfare-simulate.mjs`
