-- Down of 0046_audit-user-access (Git Issue #178): the role and review languages a person had and has, on the audit
-- entries of the changes to them. The entries stay; what access each change gave or took is lost, so the rollback needs
-- --allow-data-loss once any was recorded. The previous image ignores the column.
-- guard: column audit_entries.access
ALTER TABLE "audit_entries" DROP COLUMN "access";
