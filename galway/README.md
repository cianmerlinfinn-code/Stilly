# Oranmore Flood Watch

Warns when the sea could flood Oranmore and inner Galway Bay. Page: https://cianmerlinfinn-code.github.io/Stilly/galway/

## Turn on phone alerts (once)

1. Install the free **ntfy** app on your phone. Tap **+** and subscribe to a long, hard-to-guess topic name. Anyone who knows the name can read or send alerts, so do not put it in this public repository.
2. On GitHub: **Settings > Secrets and variables > Actions > New repository secret**. Name `NTFY_TOPIC`, value your topic name.
3. **Actions > Galway flood watch > Run workflow**. A test alert should reach your phone.
4. In the phone's settings, let ntfy break through silent or Do Not Disturb. Floods here have come at 5 am.

Everyone in the house can subscribe to the same topic.

## How it decides

Expected water = tide + surge, in metres above Malin datum at Oranmore Bridge. Surge is the higher of the Marine Institute forecast and our own estimate from wind and pressure, raised if Galway Port is already running higher than forecast.

| Level | When |
|---|---|
| Watch | 3.1 m expected, or 3.4 m possible |
| Get ready | 3.4 m expected, or 3.6 m possible |
| Flood likely | 3.6 m expected |

"Possible" allows for the storm arriving up to 3 hours early or late, plus 1 m when a fast front swings the wind to the west near high tide. More than 3 days out, nothing goes above Watch. An alert is sent when the level rises and again within 3 hours of the peak.

## What the past storms show

Galway Port gauge, tide worked out by harmonic analysis. Oranmore peaks about 7 cm higher.

| Storm | Peak | Tide | Surge |
|---|---|---|---|
| Debi, 13 Nov 2023 04:35 | 3.78 m | 2.25 m | 1.53 m |
| Eleanor, 2 Jan 2018 17:30 | 3.77 m | 2.37 m | 1.41 m |
| 1 Feb 2014 | 3.59 m | 2.93 m | 0.66 m |
| 3 Jan 2014 | 3.56 m | 2.71 m | 0.85 m |

In Debi and Eleanor most of the surge arrived within about an hour, as the wind swung to the west.

Checked with measured wind over about 1,200 high tides (628 days in 2023 to 2025), using only our own estimate: Debi was flagged "Get ready"; 4 other tides were too, and did not flood. All four storms above are flagged 12 hours ahead.

Limits of that check: it used the wind that really happened, not a forecast. The rules were tuned on these same storms. Winds for 2014 and 2018 came from offshore buoys.

## What it does not do

- Rivers, drains and heavy rain.
- Guarantee delivery. GitHub can start a scheduled check late or skip one, and ntfy or your phone can fail. Keep Met Éireann alerts on too.

Tests: `cd galway && npm test`
