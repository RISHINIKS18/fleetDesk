# FleetDesk
Profit and loss, truck availability and bulk trip upload for fleet owners. React + Node (TypeScript) + PostgreSQL.

## Run on your computer (Node 22+)
    npm install
    npm run dev
Open http://localhost:5173 and click "Create company account". No database setup is needed:
without DATABASE_URL an embedded Postgres stores data in server/data.

## Demo mode (on now)
server/src/demo.ts holds fixed logins and sample data, kept in memory. Set DEMO to false there to use the real
database. Setting DATABASE_URL also turns it off.

## Production
Set the variables in .env.example in your host's environment (the app does not read .env itself), then:
    npm install && npm run build && npm start
Serve it over HTTPS and back up the database.

## Excel format
Column headings are listed in server/src/trips.ts (COLUMNS). Required: LR No, Loading Date,
Vehicle No, Billing Party Name, Origin, Destination, Freight. Optional: Product (also read from Material or Goods).

## Calculation rules (confirm with the client)
- GST 18% on total freight.
- TDS: the sheet's TDS Amount, else 1% of hire.
- Profit = total freight - total hire - expenses, before GST.
- Trips of trucks marked "own" need no hire. Other trips with no hire amount are left out and counted separately.
- Balance = total hire - advance - TDS - munsiana.

## Trucks
The list is every vehicle in the uploaded trips plus trucks added by hand. People set Free, On trip or In repair.
A truck shows "Please check" when nobody has updated it, its free date has passed, or a newer trip was uploaded.

## Who can do what
Owner: everything. Staff: upload, see trips (including freight and hire), update trucks, add expenses (and remove their own for 24 hours). Only the owner marks a truck as own.
The server enforces this.

## Rate limits (server/src/limits.ts)
Wrong passwords 8 per email and 50 per address in 15 min; new accounts 10 per hour; saving 40 per min, Excel uploads 30 per
10 min (checking and saving each count) and downloads 15 per 5 min, per person; 600 requests per min per address overall.
Counts are kept in memory: use a shared store if you run more than one server.

## Not included yet
Password reset, editing trip amounts, and sending data into other software.

## Vercel
vercel.json and api/index.ts run the screens and the API in one Vercel project. Import the whole repository and leave
Root Directory empty. Demo mode needs no variables, but changes made there can disappear at any time.
For real use set DATABASE_URL and JWT_SECRET in Vercel. Uploads on Vercel are limited to about 4.5 MB.
