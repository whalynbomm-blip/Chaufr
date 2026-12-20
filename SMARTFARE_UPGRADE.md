# SmartFare upgrade
SmartFare is integrated into the server-side fare calculator on this branch. It provides:
- Optional interpolation between owner-approved duration anchors. Interpolation is opt-in with `smartFareSettings.smoothDurationTransitions: true`; fixed owner-approved fare bands remain the default.
- Combined traffic and demand adjustments capped at 15% by default (owner-configurable up to 25%). Demand percentages are converted correctly before the shared cap is applied.
- Pickup-inclusive driver net estimates, including fuel, operating allowance and an allocated share of the R30 daily activation fee.
- Fare integrity audits for invalid quotes, cost-floor breaches, automatic-adjustment cap breaches, passenger price ceilings and commission bounds.
- A 117-scenario simulator for route/duration/pickup combinations.

Ordinary trips have no percentage commission; the R30 daily activation fee is the standard platform charge. Reward rides remain separate at 5% platform commission, with 50% of that platform amount payable to the driver through the request workflow. Fare quotes are locked on acceptance by the existing trip workflow. These changes are on the draft integration branch and are not deployed to production.
Run tests: `cd services/api && node --test`
Run simulator: `cd services/api && node scripts/smartfare-simulate.mjs`
