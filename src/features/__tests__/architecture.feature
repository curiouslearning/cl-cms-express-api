Feature: Feature folders keep their boundaries (constitution Principle I)

  Scenario: Every feature has a composition root
    Then every folder under "src/features" should have an "index.ts"

  Scenario: Nothing outside a feature imports its internals
    Then no file in the repository should import another feature's internals

  Scenario Outline: The import check recognises every way of reaching into a feature
    Then the source "<source>" in "<file>" should be reported as <verdict>

    Examples:
      | file                                    | source                                                    | verdict      |
      | src/app.ts                              | import { x } from '@/features/users/users.service';       | a violation  |
      | src/app.ts                              | import { x } from "@/features/users/users.service";       | a violation  |
      | src/app.ts                              | const m = await import('@/features/users/users.service'); | a violation  |
      | src/features/engines/engines.service.ts | import { x } from '../users/users.service';               | a violation  |
      | src/features/engines/engines.service.ts | import { x } from "../../features/users/users.repository"; | a violation |
      | src/app.ts                              | import { usersModule } from '@/features/users';           | fine         |
      | src/features/engines/engines.service.ts | import { x } from '../users';                             | fine         |
      | src/features/engines/engines.service.ts | import { x } from './engines.repository';                 | fine         |

  Scenario Outline: The schema aggregator may re-export only *.schema files, and tests only reach their own feature
    Then the source "<source>" in "<file>" should be reported as <verdict>

    Examples:
      | file                                                     | source                                                               | verdict     |
      | src/shared/db/schema.ts                                  | export * from '../../features/learners/learners.schema';             | fine        |
      | src/shared/db/schema.ts                                  | export * from "../../features/learners/learners.schema.ts";          | fine        |
      | src/shared/db/schema.ts                                  | export * from '../../features/learners/learners.repository';         | a violation |
      | src/shared/db/schema.ts                                  | export * from '../../features/users/users.service';                  | a violation |
      | src/shared/db/schema.ts                                  | export * from '../../features/users/nested/users.schema';            | a violation |
      | src/shared/db/schema.ts                                  | import { x } from '@/features/users/users.fixtures';                 | a violation |
      | src/shared/other.ts                                      | export * from '../features/learners/learners.schema';                | a violation |
      | src/features/engines/__tests__/engines.service.steps.ts  | import { x } from '../engines.service';                              | fine        |
      | src/features/engines/__tests__/engines.service.steps.ts  | import { x } from '@/features/engines/engines.fixtures';             | fine        |
      | src/features/engines/__tests__/engines.service.steps.ts  | import { x } from '../../users/users.service';                       | a violation |
      | src/features/engines/__tests__/engines.service.steps.ts  | import { x } from '@/features/users/users.fixtures';                 | a violation |
      | src/features/engines/__tests__/engines.service.steps.ts  | import { x } from '@/features/users';                                | fine        |
