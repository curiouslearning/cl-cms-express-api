-- Down of 0038_audit-log (Git Issue #63): the audit log of Publish and rollback. The previous image never reads it.
-- guard: table audit_entries
DROP TABLE "audit_entries";
