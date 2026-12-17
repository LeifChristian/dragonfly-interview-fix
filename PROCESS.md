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

The second iteration replaced the queue with SQLite. Two separate Node
processes raced overlapping offers against one file. Only one succeeded.
Trigger-induced failures tested rollback and recovery on both sides of
the mock receipt write. Desktop and mobile Chrome checks used isolated
fixtures. A screenshot caught damaged punctuation in the initial UI.

Next I would add automated browser coverage to CI and normalize storage
before scaling beyond one association.
