// setupFilesAfterEnv for `npm run test:db`: each test file shares one pool to the throwaway database.
import { closeTestDatabase } from './database';

afterAll(closeTestDatabase);
