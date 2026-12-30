# Test logins for FleetDesk

Only for trying the app on this computer. Open http://localhost:5173

| Who | Email | Password |
|---|---|---|
| Asha, owner (sees everything) | owner@fleetdesk.test | Truck-105294 |
| Ravi, staff (cannot see profit, undo uploads or manage staff) | staff@fleetdesk.test | Truck-235821 |

These logins are fixed in server/src/demo.ts, together with made-up trips, trucks and expenses.
Demo mode is ON now. Anything you change is cleared when the app restarts.
Your saved data in server/data is not used or changed in demo mode.
To use your own company again: in server/src/demo.ts change `DEMO = true` to `DEMO = false`.

To try an upload, use sample-trips.xlsx in this folder.
It has 8 good trips and 2 rows with mistakes on purpose.

Do not type real business data in demo mode, and turn it off before real use.
