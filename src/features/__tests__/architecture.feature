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
