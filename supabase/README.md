# Supabase

This directory holds the local configuration for your Supabase project, along with the migrations, functions, and seed data you add over time. Commit it to version control, but leave out local CLI state such as `.temp/` and any file with secrets, like `functions/.env`.

Run `supabase --help` to see what the CLI can do, or read the [local development guide](https://supabase.com/docs/guides/local-development).

[Supabase](https://supabase.com) is an open source Postgres development platform.

## Automatic towing dispatch

The migration `20261226170000_auto_assign_nearest_operator.sql` assigns each
new request to the nearest operator with an active tow truck and GPS updated
within the last two minutes. The reservation and request creation happen in a
single database transaction. If no operator is available, the request remains
pending assignment.

The `nearby-operators` Edge Function returns nearby units without exposing
operator identity or GPS coordinates. Road distance and traffic-based arrival
estimates require the `TOMTOM_ROUTING_API_KEY` Edge Function secret. Configure
it in Supabase, never in a `VITE_` variable or the browser. Without that secret,
the page only shows straight-line distance and clearly marks the ETA as
unavailable.
