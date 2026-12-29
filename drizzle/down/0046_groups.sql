-- Down of 0046_groups (Git Issue #65): the groups and the manifest each gets per language. Nothing published names them,
-- so dropping them changes no file a phone reads; which groups were made, what they got and which codes were taken are lost.
-- guard: table group_manifests
-- guard: table groups
DROP TABLE "groups";--> statement-breakpoint
DROP TABLE "group_manifests";
