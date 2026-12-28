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

The `nearby-operators` Edge Function returns road-route estimates without
exposing operator identity or GPS coordinates. Both it and `operator-eta` use
the shared OSRM helper. Set `OSRM_BASE_URL` to a controlled OSRM-compatible
router when deploying. If it is not configured, routing stays unavailable and
GPS coordinates are not sent to a public demonstration endpoint. OSRM does not
provide live traffic estimates.

## Tow pricing

The migration `20261228190000_osrm_routes_coverage.sql` stores a configurable
GeoJSON coverage polygon, seeds the general USD 45.00 rate, and adds a
one-to-one route-result table. It deactivates zone-specific tow rates so the
same configurable base rate applies throughout the polygon. It replaces the
earlier straight-line distance surcharge. Only pickup and destination points
determine coverage; outside points require a separate quote. The server stores
the operator-to-pickup and pickup-to-destination OSRM routes, distances,
durations, and geometries. It does not substitute straight-line distances if
OSRM is unavailable.

Apply the migration before deploying the web portal or Edge Functions. The
initial polygon is seeded from the existing OpenStreetMap reference vertices
and can be adjusted in **Admin → Cobertura**.
