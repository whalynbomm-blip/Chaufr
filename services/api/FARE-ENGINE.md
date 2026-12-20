# Central fare engine

Chaufr uses one server-side fare calculation for passenger quotes and trip requests. Android clients submit route distance, duration and vehicle category; they cannot supply or override fuel prices, consumption assumptions, commission, traffic adjustments or fare bands.

## Starting fare bands

These are the initial schedule values supplied by the owner. They are configurable development defaults, not a claim that live traffic or routing is connected yet. The unapproved R85 band has been removed. Journeys from 16 through 29 minutes now use the R100 starting band.

| Journey duration | Starting fare |
| --- | ---: |
| Up to 7 minutes | R40 |
| 8–15 minutes | R50 |
| 16–22 minutes | Not approved — no fare charged until owner approval |
| 16–29 minutes | R100 |
| 30–39 minutes | R150 |
| 40–49 minutes | R170 |
| 50–59 minutes | R200 |
| 60 minutes and longer | R250 |

For journeys of 60 minutes and longer, R250 is the current starting floor. The owner can add further duration bands and adjust the long-trip schedule in the owner console.

## Traffic adjustments

The calculator supports four trusted traffic levels. For journeys up to 15 minutes, the adjustments are R0 / R10 / R15 / R20 (normal / moderate / heavy / severe), keeping the 10–15 minute range within the owner's R50–R70 starting range. For 16–25 minutes they are R0 / R10 / R15 / R25. For journeys longer than 25 minutes they are R0 / R10 / R25 / R40. The existing 30-minute illustration therefore calculates R150 / R160 / R175 / R190.

The trip-request API currently uses the normal baseline because a live routing/traffic provider has not yet been connected. The calculator itself accepts a traffic level so a trusted routing integration can supply it later; the passenger app must never be allowed to choose its own traffic level.

## Vehicle classes and route costs

Standard uses multiplier 1.00, Comfort 1.15 and XL 1.30 by default. The fare is never below the configured duration/traffic/category starting fare, the minimum fare, or the server-side route cost floor. The route cost floor includes base cost, distance, fuel and operating costs using server-owned assumptions.

## Commission and driver earnings

Ordinary trips have no percentage platform commission: the R30 daily driver activation fee is the standard platform charge. Reward rides follow a separate approved rule: 5% platform commission is calculated against the ordinary fare basis, and the driver may request 50% of that platform commission after completing the reward ride. Driver-facing responses show expected/actual driver earnings, never platform commission or aggregate company revenue. Payment collection and driver payout settlement are not yet connected.

## Fare acceptance

A passenger trip request stores a snapshot of the fare-rule version, route measurements, traffic level, vehicle class, passenger total and expected driver earnings. When an eligible, activated driver accepts, the API transactionally assigns the driver and approved vehicle and sets the fare lock timestamp. Later traffic changes or fare-rule edits do not change an accepted trip's price. The live traffic provider and the complete trip lifecycle are still follow-up work.

## Configuration and status

The schedule, traffic additions, category multipliers, fuel price, fuel consumption, distance rate, operating cost, commission and minimum fare are configured through the owner console. The unapproved R85 band has been removed from both defaults and existing saved pricing by database migration 0007. No live routing provider or production payment provider is enabled by this repository yet.
