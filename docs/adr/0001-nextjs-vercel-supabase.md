# Next.js on Vercel with Supabase for data, media and host auth

The app needs a database, storage for phone-uploaded photos and videos, a single host login, and link-only judge access, all at near-zero cost for a once-a-year family event. We chose Next.js hosted on Vercel's free tier with Supabase (Postgres, Storage, Auth) because one managed service covers the data, media and host login together. Judges never authenticate through Supabase Auth: their Invite Link carries an unguessable token that is checked on the server, so judges don't need accounts.
