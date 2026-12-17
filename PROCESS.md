# Process

Codex inspected the starter, updated dependencies, implemented changes and
ran checks. The initial setup check relied on two passing stage tests, which
missed a startup failure. Loading the actual schedule exposed the mismatch
between Worked and the seed schema. The regression suite now exercises it.

Verification covers the seed, Fastify routes, simultaneous offers, the
three-hour boundary, dashboard boundaries and UTC fill rates. Both workspace
builds passed and npm audit returned zero findings.

Fill rate compares event volumes across 14 UTC dates including today so far
and idle days. An acceptance may come from an earlier offer. The comparison
uses unrounded counts. A quiet desk with no offers is labeled separately.

Next I would add a browser workflow test and replace the single-process
write queue with transactional enforcement if storage became shared.
