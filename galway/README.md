# Oranmore Flood Watch

Warns when the sea could flood Oranmore and inner Galway Bay. Page: https://cianmerlinfinn-code.github.io/Stilly/galway/

## Turn on phone alerts (once)

1. Install the free **ntfy** app on your phone. Tap **+** and subscribe to a long, hard-to-guess topic name. Anyone who knows the name can read or send alerts, so do not put it in this public repository.
2. On GitHub: **Settings > Secrets and variables > Actions > New repository secret**. Name `NTFY_TOPIC`, value your topic name.
3. **Actions > Oranmore Flood Watch > Run workflow**. A test alert should reach your phone.
   Email needs no setup: each alert is also posted as an issue naming the owner, and GitHub emails them. Those issues are public, like the page.
4. In the phone's settings, let ntfy break through silent or Do Not Disturb. Floods here have come at 5 am.

Everyone in the house can subscribe to the same topic.

The phone also buzzes for Met Éireann's own **orange and red** warnings, only for Galway or our stretch of sea (Loop Head to Slyne Head). Yellow ones show in the app only.

## Warn the neighbours (optional)

- When the risk is serious the app shows **Warn the neighbours**, which opens the phone's share menu for WhatsApp, text or email.
- For automatic alerts, pick a second ntfy topic name, save it as a secret called `COMMUNITY_TOPIC`, and give that name to neighbours. They get only "put up the barriers" and "risk has dropped". Never share `NTFY_TOPIC`.

## Your own flood plan

The steps in the app are saved on each phone only. This project is public, so do not put details of your home in it.

## How it decides

Expected water = tide + surge, in metres above Malin datum at Oranmore Bridge. Surge is the higher of the Marine Institute forecast and our own estimate from wind and pressure, raised if Galway Port is already running higher than forecast.

| Level | When |
|---|---|
| Keep an eye on it | 3.1 m expected, or 3.4 m possible |
| Clear up outside, barriers ready | 3.4 m expected, or 3.6 m possible |
| Put up the barriers | 3.6 m expected, or a sudden wave risk, or the Inis Mór gauge trips |

"Possible" allows for the storm arriving up to 3 hours early or late. More than 3 days out, nothing goes above "Keep an eye on it".

**If the Marine Institute is down:** the tide comes from a backup model, lifted 30 cm because it reads that much low against the Oranmore gauge (20 high tides, Nov to Dec 2026). The Inis Mór tripwire cannot work, so after 3 hours the phone gets one note saying so, and another when it is back.

**Sudden wave (meteotsunami) risk:** gusts of 65 km/h or more, the wind swinging round to the west and pressure falling to 992 hPa or less, all near high tide. That adds 1 m to what is possible.

**Inis Mór tripwire:** the sea there rises 25 cm or more above the normal tide within 45 minutes, in stormy weather, close to a decent high tide. Around a stormy high tide the watcher stays on and checks every 4 minutes.

## What the past storms show

Galway Port gauge, tide worked out by harmonic analysis. Oranmore peaks about 7 cm higher.

| Storm | Peak | Tide | Surge |
|---|---|---|---|
| Debi, 13 Nov 2023 04:35 | 3.78 m | 2.25 m | 1.53 m |
| Eleanor, 2 Jan 2018 17:30 | 3.77 m | 2.37 m | 1.41 m |
| 1 Feb 2014 | 3.59 m | 2.93 m | 0.66 m |
| 3 Jan 2014 | 3.56 m | 2.71 m | 0.85 m |

In Debi and Eleanor most of the surge arrived within about an hour, as the wind swung to the west.

Checked with measured wind over about 1,200 high tides (628 days in 2023 to 2025), using only our own estimate: "Put up the barriers" came up 4 times. One was Debi; the other 3 did not flood. All four storms above are called 12 hours ahead, and Éowyn is correctly called safe.

The Inis Mór tripwire, allowing for readings arriving 12 minutes late, goes off 50 minutes before the Debi peak and 30 minutes before Eleanor's. Over two full years of that gauge it also went off twice when nothing flooded.

Limits of that check: it used the wind that really happened, not a forecast. The rules were tuned on these same storms. Winds for 2014 and 2018 came from offshore buoys. That these were meteotsunamis is what a flood expert told a local household; the gauge records fit it but do not prove it.

## What it does not do

- Rivers, drains and heavy rain.
- Guarantee delivery. GitHub can start a scheduled check late or skip one, and ntfy or your phone can fail. Keep Met Éireann alerts on too.

Tests: `cd galway && npm test`
