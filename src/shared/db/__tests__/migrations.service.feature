Feature: Every migration has a down (spec 016)
  Each journal entry `drizzle/<tag>.sql` is paired with `drizzle/down/<tag>.sql`: the SQL that returns the schema to
  the previous migration's, with a guard for every table or column it destroys, or an irreversible note with manual
  steps. `npm test` fails when one is missing or breaks the rules. No database is contacted in these scenarios.

  Scenario: The committed migrations each have a valid, reversible down
    When the committed migrations folder is checked
    Then there should be no problems
    And every committed migration should have a reversible down

  Scenario: The schema code and the last migration agree, so `npm run db:generate` makes no migration (Git Issue #45)
    When the schema code is compared with the last migration's snapshot
    Then no SQL statement should be generated
    And the schema code should still define the tables "manifests, publishing_state, language_app_overrides"

  Scenario: A migration without a down is a problem
    Given a migrations folder with the migrations "0000_a, 0001_b"
    And the down of "0000_a" is "-- guard: table a\nDROP TABLE \"a\";"
    When that folder is checked
    Then the problems should be "0001_b: no down file (drizzle/down/0001_b.sql): write its down SQL, or an irreversible note with manual steps"

  Scenario: A down without a migration is a problem
    Given a migrations folder with the migrations "0000_a"
    And the down of "0000_a" is "-- guard: table a\nDROP TABLE \"a\";"
    And the down of "0001_gone" is "-- guard: table b\nDROP TABLE \"b\";"
    When that folder is checked
    Then the problems should be "0001_gone: down file without a migration in the journal (drizzle/down/0001_gone.sql)"

  Scenario: Migrations in order, each following the one before, are no problem (Git Issue #61)
    Given a migrations folder with the migrations "0000_a, 0001_b, 0002_c"
    And every migration of that folder has a down
    When that folder is checked
    Then there should be no problems

  Scenario Outline: Two branches' migrations merged out of order are a problem (Git Issue #61)
    Given a migrations folder with the migrations "0000_a, 0001_b, 0002_c"
    And every migration of that folder has a down
    And the <what> of "0002_c" is "<value>"
    When that folder is checked
    Then the problems should be "<problem>"

    Examples:
      | what              | value   | problem                                                                                                 |
      | idx               | 3       | 0002_c: journal idx 3, expected 2                                                                       |
      | when              | 1000    | 0002_c: its "when" is not later than 0001_b's, so a database at 0001_b would skip it: generate it again |
      | when              | 1001    | 0002_c: its "when" is not later than 0001_b's, so a database at 0001_b would skip it: generate it again |
      | previous snapshot | s0      | 0002_c: its snapshot does not follow 0001_b's: generate it again                                        |
      | snapshot          | missing | 0002_c: no snapshot (drizzle/meta/0002_snapshot.json)                                                   |

  Scenario: A migration whose number is not its place in the journal is a problem (Git Issue #61)
    Given a migrations folder with the migrations "0000_a, 0001_b, 0003_c"
    And every migration of that folder has a down
    When that folder is checked
    Then the problems should be "0003_c: its number is not its journal idx 2: generate it again"

  Scenario Outline: A down that breaks the rules is a problem
    Given a migrations folder with the migrations "0000_a"
    And the down of "0000_a" is "<down>"
    When that folder is checked
    Then the problems should be "<problem>"

    Examples:
      | down                                                                  | problem                                                                                  |
      | DROP TABLE \"a\";                                                     | 0000_a: DROP TABLE a needs "-- guard: table a"                                           |
      | -- guard: table a\nDROP TABLE IF EXISTS \"a\", public.b;              | 0000_a: DROP TABLE b needs "-- guard: table b"                                           |
      | ALTER TABLE \"a\" DROP COLUMN \"x\";                                  | 0000_a: DROP COLUMN a.x needs "-- guard: column a.x"                                     |
      | -- guard: column a.y\nALTER TABLE a DROP x;                           | 0000_a: DROP COLUMN a.x needs "-- guard: column a.x"                                     |
      | TRUNCATE \"a\";                                                       | 0000_a: TRUNCATE a needs "-- guard: table a"                                             |
      | DELETE FROM \"a\" WHERE true;                                         | 0000_a: DELETE FROM a needs "-- guard: table a"                                          |
      | -- guard: table a\nDROP TABLE \"a\" CASCADE;                          | 0000_a: CASCADE is not allowed in a down (name every object it drops)                    |
      | -- gaurd: table a\nSELECT 1;                                          | 0000_a: unknown directive "gaurd" (only "guard" and "irreversible")                      |
      | -- guard: index a_idx\nSELECT 1;                                      | 0000_a: malformed guard "index a_idx" (expected "table <t>" or "column <t>.<c>", optionally "default '<literal>'" after a column) |
      | -- nothing to undo here                                               | 0000_a: no statement (write the down SQL, or an irreversible note)                       |
      | -- irreversible: the up dropped a.x\n-- 1. restore it\nSELECT 1;      | 0000_a: an irreversible down must not hold SQL statements                                |
      | -- irreversible: the up dropped a.x                                   | 0000_a: an irreversible down needs manual steps (comment lines after it)                 |
      | -- irreversible:\n-- 1. restore it                                    | 0000_a: the irreversible directive needs a reason                                        |
      | -- irreversible: lost\n-- guard: table a\n-- 1. restore it            | 0000_a: an irreversible down takes no guards                                             |
      | -- irreversible: lost\n-- irreversible: again\n-- 1. restore it       | 0000_a: more than one irreversible directive                                             |

  Scenario: A column guard may name the column's default
    When the down "0021_x" with the text "-- guard: column languages.status default 'active'\n-- guard: column languages.script default 'it''s'\n-- guard: table t\nALTER TABLE languages DROP COLUMN status;\nALTER TABLE languages DROP COLUMN script;\nDROP TABLE t;" is parsed
    Then it should be reversible with 1 statements
    And its guards should be "column languages.status default active, column languages.script default it's, table t"

  Scenario Outline: A guard with a malformed default is a problem
    Given a migrations folder with the migrations "0000_a"
    And the down of "0000_a" is "<down>"
    When that folder is checked
    Then the problems should be "<problem>"

    Examples:
      | down                                              | problem                                                                                                                                         |
      | -- guard: column a.x default active\nSELECT 1;    | 0000_a: malformed guard "column a.x default active" (expected "table <t>" or "column <t>.<c>", optionally "default '<literal>'" after a column) |
      | -- guard: column a.x default 'open\nSELECT 1;     | 0000_a: malformed guard "column a.x default 'open" (expected "table <t>" or "column <t>.<c>", optionally "default '<literal>'" after a column)   |
      | -- guard: table a default 'x'\nSELECT 1;          | 0000_a: malformed guard "table a default 'x'" (expected "table <t>" or "column <t>.<c>", optionally "default '<literal>'" after a column)      |

  Scenario Outline: Adversarial downs: destruction hidden by comments, other statement kinds (spec 016 T007)
    Given a migrations folder with the migrations "0000_a"
    And the down of "0000_a" is "<down>"
    When that folder is checked
    Then the problems should be "<problem>"

    Examples:
      | down                                                                  | problem                                                                          |
      | DROP /* sneaky */ TABLE \"a\";                                        | 0000_a: DROP TABLE a needs "-- guard: table a"                                   |
      | DROP /* nested /* twice */ */ TABLE a;                                | 0000_a: DROP TABLE a needs "-- guard: table a"                                   |
      | DROP -- split\nTABLE a;                                               | 0000_a: DROP TABLE a needs "-- guard: table a"                                   |
      | DROP SCHEMA extra;                                                    | 0000_a: DROP SCHEMA is not allowed in a down (drop each object, with its guard)  |
      | DROP VIEW IF EXISTS v;                                                | 0000_a: DROP VIEW v needs "-- guard: table v"                                    |
      | drop materialized view \"m\";                                         | 0000_a: DROP MATERIALIZED VIEW m needs "-- guard: table m"                       |
      | UPDATE a SET x = 1 WHERE true;                                        | 0000_a: UPDATE … SET a.x needs "-- guard: column a.x"                            |
      | -- guard: column a.x\nUPDATE \"a\" SET \"x\" = 'y', z = coalesce(z, 2);   | 0000_a: UPDATE … SET a.z needs "-- guard: column a.z"                            |
      | ALTER TABLE a ALTER COLUMN x TYPE integer USING x::integer;           | 0000_a: ALTER COLUMN … TYPE a.x needs "-- guard: column a.x"                     |
      | ALTER TABLE a ALTER x SET DATA TYPE bigint;                           | 0000_a: ALTER COLUMN … TYPE a.x needs "-- guard: column a.x"                     |
      | DROP TABLE \"my table\";                                              | 0000_a: DROP TABLE "my table" needs "-- guard: table "my table""                 |
      | DROP TABLE \"A\";                                                     | 0000_a: DROP TABLE "A" needs "-- guard: table "A""                               |
      | ALTER TABLE a DROP COLUMN \"default\";                                | 0000_a: DROP COLUMN a.default needs "-- guard: column a.default"                 |
      | -- guard: table a\nTRUNCATE a; DROP TABLE b                           | 0000_a: DROP TABLE b needs "-- guard: table b"                                   |

  Scenario Outline: Comments, strings and quoted names do not invent problems (spec 016 T007)
    Given a migrations folder with the migrations "0000_a"
    And the down of "0000_a" is "<down>"
    When that folder is checked
    Then there should be no problems

    Examples:
      | down                                                                              |
      | -- guard: table a\nDROP TABLE a; -- no cascade here                               |
      | -- guard: table a\nDROP TABLE a /* cascade */;                                    |
      | SELECT 'DROP TABLE b; TRUNCATE b; cascade';                                       |
      | SELECT E'it\\'s DROP TABLE b';                                                    |
      | SELECT $q$ DELETE FROM b $q$, $x$ DROP SCHEMA y $x$;                              |
      | -- guard: table \"my table\"\nDROP TABLE \"my table\";                              |
      | -- guard: column \"My T\".\"a b\"\nALTER TABLE \"My T\" DROP COLUMN \"a b\";          |
      | -- guard: table a\nDROP TABLE A;                                                  |
      | CREATE TABLE \"drop table x\" (id integer);                                       |
      | ALTER TABLE a ALTER COLUMN \"default\" DROP DEFAULT;                              |
      | -- guard: table a\nDELETE FROM a WHERE note = 'cascade';                          |
      | ALTER TABLE a RENAME COLUMN x TO y;                                                |

  Scenario: A $$-quoted string is not a statement (spec 016 T007)
    Given a migrations folder with the migrations "0000_a"
    And the down of "0000_a" is "SELECT $$ DELETE FROM b; DROP TABLE c $$;"
    When that folder is checked
    Then there should be no problems

  Scenario Outline: A down that destroys nothing unguarded passes
    Given a migrations folder with the migrations "0000_a"
    And the down of "0000_a" is "<down>"
    When that folder is checked
    Then there should be no problems

    Examples:
      | down                                                                                                   |
      | -- guard: table a\nALTER TABLE \"a\" DROP COLUMN \"x\";                                                |
      | ALTER TABLE \"a\" ALTER COLUMN \"x\" DROP DEFAULT;\n--> statement-breakpoint\nALTER TABLE a DROP CONSTRAINT a_pk; |
      | ALTER TABLE \"a\" ALTER COLUMN \"x\" DROP NOT NULL;                                                    |
      | DROP INDEX \"a_x_idx\";                                                                                |
      | -- guard: column a.x\nALTER TABLE a DROP COLUMN x; ALTER TABLE b ADD COLUMN y text;                     |
      | -- irreversible: the up dropped a.x and its values\n-- 1. restore a.x from the backup\n-- 2. delete the tracking row |

  Scenario: A down's statements, guards and notes are read
    When the down "0013_session-profile" is read from the committed migrations folder
    Then it should be reversible with 2 statements
    And its guards should be "column sessions.picture, column sessions.name"

  Scenario: An irreversible down's reason and manual steps are read
    When the down "0000_a" with the text "-- Down of 0000_a.\n-- irreversible: the up dropped a.x\n-- 1. restore a.x from the backup\n--\n-- 2. delete the tracking row" is parsed
    Then it should be irreversible because "the up dropped a.x"
    And its manual steps should be "1. restore a.x from the backup | 2. delete the tracking row"

  Scenario: Reading a malformed down fails naming the file
    Given a migrations folder with the migrations "0000_a"
    And the down of "0000_a" is "DROP TABLE a;"
    When the down "0000_a" is read from that folder
    Then reading should fail with "drizzle/down/0000_a.sql is malformed"

  Scenario: Reading a missing down gives nothing
    Given a migrations folder with the migrations "0000_a"
    When the down "0000_a" is read from that folder
    Then there should be no down
