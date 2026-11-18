# Quickstart: public content bucket (spec 027)

## Developer (local driver, no Google Cloud)

Nothing to set. The API keeps content in the fixed folder `data/content`. Run the scenarios:

```sh
npx jest src/config src/shared/storage src/shared/runtime
```

## Rollout on test (Miguel)

You get two pull request links: one in `cl-cms-infra-tofu` (opened by the `devops` agent) and one in
`cl-cms-express-api`. Do the steps in this order. **Never let the new API reach test before step 2.**

### Step 1. Merge the tofu pull request

Merging redeploys test automatically (every push to `main` in `cl-cms-infra-tofu` deploys the stack). That is
harmless before the apply: the API running today ignores the two new settings, and the stack passes them empty.

### Step 2. Plan and apply

Use the existing flow you use for every infrastructure change (`cl-cms-infra-tofu/README.md`, the plan/apply section,
and `docs/ADOPT-TEST.md`), from the `main` you just merged:

```sh
cd cl-cms-infra-tofu/envs/test
tofu plan
```

**Stop rule.** The last line must say `Plan: 3 to add, 1 to change, 0 to destroy.` The 3 additions are the bucket
`cl-cms-test-content` and two IAM members on it; the 1 change is the VM `cl-cms-vm`, updated in place (its metadata,
shown as "sensitive"). If you see anything else, or the word `uploads` anywhere in the plan: **stop, do not apply**,
and send the plan output to the agent.

If it looks right, `tofu apply`.

If the apply fails on the `allUsers` grant, an organisation policy blocks public buckets:
`storage.publicAccessPrevention` or `iam.allowedPolicyMemberDomains` (domain restricted sharing). Stop and request an
exception for `cl-cms-test`; nothing in code works around it.

### Step 3. Checks

Use your own `gcloud` login. As project owner you can already write to the bucket; this change does not grant that.

`tofu output` only works from `envs/test`, after the apply. If it does not work, use the literal values in the
comments.

```sh
# still in cl-cms-infra-tofu/envs/test
BUCKET=$(tofu output -raw content_bucket)            # cl-cms-test-content
BASE=$(tofu output -raw content_public_base_url)     # https://storage.googleapis.com/cl-cms-test-content/

# a) The VM got the two settings (the plan hid them as sensitive). Expect both lines.
gcloud compute instances describe cl-cms-vm --zone us-central1-a --project cl-cms-test --format=json \
  | jq -r '.metadata.items[] | select(.key=="cl-cms-config") | .value' | grep CONTENT

# b) Versioning is off. Expect: no "versioning_enabled: true" line.
gcloud storage buckets describe "gs://$BUCKET" | grep -i versioning

# c) Who has access. Expect these two bindings, added by this change:
#    - role roles/storage.legacyObjectReader with member allUsers (anyone may read a file; nobody may list), and
#    - role roles/storage.objectUser with member serviceAccount:cl-cms-vm@cl-cms-test.iam.gserviceaccount.com (the API)
#    Besides them, only the bindings Google puts on every new bucket (projectOwner/projectEditor/projectViewer).
gcloud storage buckets get-iam-policy "gs://$BUCKET"

# d) A public file can be read without credentials. Expect: HTTP/2 200.
echo ok > ping.txt
gcloud storage cp ping.txt "gs://$BUCKET/static/ping.txt"
curl -sI "${BASE}static/ping.txt" | head -1          # note: ${BASE}static, not ${BASE}/static

# e) CORS. Expect the line: access-control-allow-origin: *
curl -sI -H 'Origin: https://example.org' "${BASE}static/ping.txt" | grep -i access-control-allow-origin

# f) Raw uploads stay private. Pick a real object, then ask for it without credentials.
#    Expect 401 or 403. A 200 is a failure: stop and tell the agent.
KEY=$(gcloud storage ls 'gs://cl-cms-test-uploads/**' | head -1 | sed 's#^gs://cl-cms-test-uploads/##')
curl -s -o /dev/null -w '%{http_code}\n' "https://storage.googleapis.com/cl-cms-test-uploads/$KEY"

# g) Nobody can list the content bucket anonymously (Needs Miguel A, default). Expect 401 or 403.
#    (If Miguel picked objectViewer instead, expect 200 here.)
curl -s -o /dev/null -w '%{http_code}\n' "https://storage.googleapis.com/storage/v1/b/$BUCKET/o"
```

`static/ping.txt` **stays** in the bucket as a standing health check (Needs Miguel C): anyone can run check (d) later.

### Step 4. Post the results on Jira

Paste your output from step 2 (the `Plan:` line) and step 3 to the agent; it posts this comment on CLT-203 (Needs
Miguel B):

```text
CLT-203 apply results (test)
Date: <YYYY-MM-DD>
Plan: <the "Plan: 3 to add, 1 to change, 0 to destroy." line>
VM settings: GCS_CONTENT_BUCKET=<...>, CONTENT_PUBLIC_BASE_URL=<...>
static/ping.txt anonymous: <HTTP status line>
CORS: <access-control-allow-origin line>
Uploads object anonymous: <status code> (401/403 expected)
Content bucket anonymous listing: <status code> (401/403 expected)
Content bucket IAM: <the two bindings, as listed>
Versioning: <off>
```

### Step 5. Merge the API pull request

### Step 6. The pin pull request deploys the API

After step 5, the API repository's pipeline builds the image and opens a **pin pull request** in `cl-cms-infra-tofu`
("chore(stack): pin api <sha> for test"). It changes which API image test runs, and it merges itself once its checks
pass; that merge deploys test. If it waits for you, merge it.

Where to see that it worked:

- the `deploy-test` job of the `ci` workflow in `cl-cms-infra-tofu` (GitHub Actions) must be green. It checks
  `https://<host>/health/ready` and rolls back on failure;
- or open `$(tofu output -raw url)/health/ready` yourself: it must answer 200.

The new API refuses to start without both settings, so a green deploy already proves it got them. To see them
directly:

```sh
gcloud compute ssh cl-cms-vm --zone us-central1-a --project cl-cms-test --tunnel-through-iap -- \
  'sudo docker exec $(sudo docker ps -q --filter label=com.docker.compose.service=api) printenv | grep CONTENT'
```

## Back-out (only if needed)

The reverse order: (1) revert the API pin (a pin pull request back to the previous image); (2) revert the API pull
request; (3) revert the tofu pull request and apply. The last apply fails while the bucket holds files (including
`static/ping.txt`). That is intended: deleting public content is a deliberate manual step.
