# Quickstart: verify the removal from a clean state

```bash
rm -rf node_modules
npm ci --foreground-scripts 2>&1 | tee npm-ci.log   # must not contain "node-gyp"
grep -ci node-gyp npm-ci.log                         # 0
npm run typecheck && npm run lint && npm run test:coverage && npm run build

# Built server, no database, spare port
PORT=3917 DATA_SOURCE=mock npm start &
curl -s localhost:3917/health/ready                 # {"status":"ready","checks":{"objectStore":"ok"}}

# Dev server
PORT=3918 DATA_SOURCE=mock npm run dev &
curl -s localhost:3918/health/ready

# Nothing left (outside specs/ history, git, and generated or git-ignored output)
git grep -i learners -- ':!specs'                   # no output
```

## Results

Recorded by T005.
