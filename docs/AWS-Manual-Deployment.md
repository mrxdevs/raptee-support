# Raptee Support | Manual AWS staging deployment

**Target** — Mumbai (ap-south-1), account 730335440068, cluster default, ECS Express service raptee-support-staging. The agent, rider and widget share one image. This guide documents commands, while the dated logs record actual outcomes.

**Flow** — Windows source ZIP → CloudShell → S3 source object → CodeBuild → ECR image → ECS Express → PostgreSQL readiness and application checks.

[Architecture diagram](Raptee-Support-AWS-Architecture.png) · [Resource inventory](Raptee-Support-AWS-Inventory.csv) · [Infrastructure reference](Raptee-Support-AWS.pdf)

These references describe the environment before this release. For the deployed image and verification results, see the [26 December deployment log](deploy-20261226-111408.log). The developer kit contains instructions and scripts. Run them from a project checkout with the same folder structure.

## 1. Prepare and test on Windows

Use PowerShell 7 in the repository. Check the source changes and use a trusted checkout. On a clean checkout install dependencies with `npm.cmd ci` first. The existing workspace already has dependencies. Keep local secrets outside the ZIP. Use an isolated local test environment without a staging DATABASE_URL.

```powershell
Set-Location "C:\Users\Amjad\Raptee Support"
git status --short
./scripts/package-staging.ps1
```

The script logs node and npm versions, runs `npm.cmd test` and `npm.cmd run build`, then uses the following commands. It stops on failure. The local build checks compilation. CodeBuild repeats the build inside Linux. Set FFMPEG_PATH for the optional real media test.

```powershell
$stamp = Get-Date -Format 'yyyyMMdd-HHmmss'
$zip = ".data/support-chat-$stamp.zip"
tar -a -cf $zip app src public Dockerfile .dockerignore package.json package-lock.json tsconfig.json next-env.d.ts next.config.ts instrumentation.ts
tar -tf $zip
Get-FileHash -Algorithm SHA256 $zip
```

The Dockerfile must sit at the archive root. Exclude .env files, database files, credentials, .next, node_modules, logs and docs. Review the listing before uploading. Use the READY line in docs/deploy-<stamp>.log for the filename and digest. The script includes a release-specific check for MessageInfo.tsx.

## 2. Upload the two files

Open [AWS CloudShell in Mumbai](https://ap-south-1.console.aws.amazon.com/cloudshell/home?region=ap-south-1) using the approved staging account. Choose **Actions → Upload file** once for the ZIP and once for [deploy-staging.sh](../scripts/deploy-staging.sh). Confirm both filenames in the CloudShell home directory. Avoid concurrent releases because the project uses one fixed source key.

For the 26 December package, run the following from the CloudShell home directory. Replace the filename and hash together for later releases. Check the script digest against the trusted local copy before executing.

```bash
cd "$HOME"
sha256sum deploy-staging.sh
# Expected script SHA-256  fab5329117f9ba0b77f2769b98c27ba419a64816ac88e832bd9e82cbdf33d449
bash deploy-staging.sh support-chat-20261226-111408.zip 6495813d6b9727d64dfa6e5fdffbc11f4d0394d75e8a39a24e01d8391dad2ffe
```

This one command performs steps 3–6 and prints the cloud log path. Keep CloudShell connected. **For a manual run**, use the numbered explanations below and execute the Bash listing at the end in order, inside one script. Do not run both paths on the same release.

## 3. Verify identity and upload to S3

The script checks the account with STS, compares the uploaded SHA-256, confirms the CodeBuild source location and records the previous ECS task images. It requires a successful baseline deployment. If permission is denied, request scoped access to the named resource.

- Bucket — raptee-support-stage-src-730335440068-20261216
- Object — raptee-support-staging.zip
- Backup — before-<release-tag>.zip in that bucket

The first S3 copy saves the old archive. The second replaces the source object. A streamed SHA-256 check confirms the bytes. The application media buckets are unrelated. Never place build archives in them.

## 4. Build and publish to ECR

CodeBuild project **raptee-support-staging-image-build** reads that exact S3 object through its configured source. The build role needs read access there, Docker support and ECR push permissions. The release overrides the buildspec only for this build. It pipes the login password to Docker, builds linux/amd64 from the root Dockerfile, and pushes a new tag to **730335440068.dkr.ecr.ap-south-1.amazonaws.com/raptee-support-staging**. Never log the password or enable shell tracing for credentials.

Record the build ID. In CodeBuild → Build history, inspect the failed phase if the status differs from SUCCEEDED. Confirm the ECR image digest before moving traffic. The source is checked again to detect a concurrent upload.

## 5. Update ECS Express

The command changes the primary container image on the existing service. It preserves the current environment, network and role settings. Track the new service deployment ARN, task count and stage through scale-up, traffic shift, bake time and cleanup. Only SUCCESSFUL plus the expected running image and digest count as a completed release. A timeout ends monitoring only. Inspect the existing deployment before retrying.

## 6. Check the application and PostgreSQL

Expect HTTP 200 on [agent](https://ra-1d1fc958938e4fb4847749b5f4f6216d.ecs.ap-south-1.on.aws/), /rider and /widget. GET /api/session should show support enabled and preview disabled. GET /api/health runs SELECT 1 through the application database client. A ready response checks connectivity. It does not prove that every migration is present.

The application initializes the schema under PostgreSQL advisory lock 741206. CodeBuild builds the image. The application applies the additive schema at database initialization. Allow for table locks while existing customer rows receive numbers. Verify backup availability and database capacity before a large rollout.

From a host already authorized to reach staging PostgreSQL, use an approved read-only psql service profile with verified TLS. Substitute your profile name. Keep credentials out of commands and logs. CloudShell may lack private VPC access.

```bash
psql "service=raptee_staging_readonly" -X -v ON_ERROR_STOP=1 -f scripts/check-staging.sql
```

Expect three non-null relation names, five column rows, identity enabled for support_no and session_no, and zero missing numbers. The [SQL file](../scripts/check-staging.sql) reads metadata and aggregate counts only. If a connection fails, check the configured database, VPC route, security groups and trusted CA with the database owner. Keep the database private.

With test accounts, check a rider message, agent receipt, edit within 15 minutes, Edited label, customer code search and live recording meter. Check one rejected edit by a different author. Avoid sending test messages to customers.

## 7. Save evidence and handle failures

CloudShell → Actions → Download file → paste the printed absolute log path. Store it next to the local log. Keep logs internal. The cloud log contains the runbook followed by dated execution output. A pasted command in the runbook is not proof of execution. Use the final SUCCESS line and the digest. Record direct SQL results separately if run.

If the build fails, the service has not yet changed. If ECS is rolling back, wait for the outcome. For manual rollback, verify the prior digest is still available and the previous app supports the current schema. After approval, use the actual prior image from the log in a new CloudShell session.

```bash
export AWS_REGION=ap-south-1
service=arn:aws:ecs:ap-south-1:730335440068:service/default/raptee-support-staging
# Set PRIOR_IMAGE to the previously verified full ECR image URI.
aws ecs update-express-gateway-service --service-arn "$service" --primary-container "image=${PRIOR_IMAGE:?Set the verified previous image}" --query service.serviceArn
```

Repeat the ECS and health checks. Restoring the S3 backup only changes future builds. Rolling back an image leaves database changes intact. Escalate database recovery to the database owner.

## Exact CloudShell commands

Save the following as deploy-staging.sh with Unix line endings. Run via Bash with the two arguments shown in step 2.

```bash
#!/usr/bin/env bash
# Run in Mumbai CloudShell. Takes a release ZIP and its expected SHA-256.
set -Eeuo pipefail
umask 077
zip=${1:?Supply a source ZIP}
sha=${2:?Supply its lowercase SHA-256}
[[ "$sha" =~ ^[a-f0-9]{64}$ && -f "$zip" ]] || exit 2
export AWS_REGION=ap-south-1 AWS_DEFAULT_REGION=ap-south-1 AWS_PAGER=""
account=730335440068
svc=raptee-support-staging
project=$svc-image-build
bucket=raptee-support-stage-src-730335440068-20261216
key=$svc.zip
source_uri=s3://$bucket/$key
registry=$account.dkr.ecr.$AWS_REGION.amazonaws.com
service=arn:aws:ecs:$AWS_REGION:$account:service/default/$svc
origin=https://ra-1d1fc958938e4fb4847749b5f4f6216d.ecs.ap-south-1.on.aws
tag=chat-${sha:0:8}-$(date -u +%s)
image=$registry/$svc:$tag
log=$HOME/$tag.log
echo "CloudShell log $log"
exec > >(tee -a "$log") 2>&1
trap 'echo "Stopped at line $LINENO. Check the last AWS operation before retrying."' ERR
echo "Runbook and commands follow. Execution begins after END SCRIPT."
cat "$0"
echo END SCRIPT
date -u
echo "$sha  $zip" | sha256sum --check -
[[ $(aws sts get-caller-identity --query Account --output text) == "$account" ]]
actual=$(aws codebuild batch-get-projects --names "$project" --query 'projects[0].source.location' --output text)
[[ "$actual" == "$bucket/$key" || "$actual" == "$source_uri" ]] || { echo 'Source location mismatch'; exit 1; }
latest() {
 aws ecs list-service-deployments --cluster default --service "$svc" --query 'serviceDeployments[0].serviceDeploymentArn' --output text
}
before=$(latest)
echo "Prior deployment $before"
[[ $(aws ecs describe-service-deployments --service-deployment-arns "$before" --query 'serviceDeployments[0].status' --output text) == SUCCESSFUL ]]
running() {
 local tasks
 tasks=$(aws ecs list-tasks --cluster default --service-name "$svc" --query taskArns --output text)
 [[ -n "$tasks" ]] || return 1
 aws ecs describe-tasks --cluster default --tasks $tasks --query 'tasks[].containers[].[image,imageDigest]' --output text
}
prior=$(running)
echo "Prior containers $prior"
echo "Release $image"
aws s3 cp "$source_uri" "s3://$bucket/before-$tag.zip"
aws s3 cp "$zip" "$source_uri"
check_source() {
 local uploaded
 uploaded=$(aws s3 cp "$source_uri" - --only-show-errors | sha256sum)
 [[ "${uploaded%% *}" == "$sha" ]]
}
check_source
# The build container receives its ECR password directly via stdin.
spec=$(cat <<YAML
version: 0.2
phases:
  build:
    commands:
      - aws ecr get-login-password --region $AWS_REGION | docker login --username AWS --password-stdin $registry && docker build --platform linux/amd64 -t $image . && docker push $image
YAML
)
echo "$spec"
build=$(aws codebuild start-build --project-name "$project" --buildspec-override "$spec" --query build.id --output text)
echo "Build $build"
for i in {1..100}; do
 state=$(aws codebuild batch-get-builds --ids "$build" --query 'builds[0].buildStatus' --output text)
 echo "$(date -u) CodeBuild $state"
 case "$state" in SUCCEEDED) break;; IN_PROGRESS) sleep 15;; *) exit 1;; esac
done
[[ "$state" == SUCCEEDED ]]
check_source
digest=$(aws ecr describe-images --repository-name "$svc" --image-ids imageTag="$tag" --query 'imageDetails[0].imageDigest' --output text)
echo "ECR digest $digest"
[[ "$digest" == sha256:* && $(latest) == "$before" ]]
aws ecs update-express-gateway-service --service-arn "$service" --primary-container "image=$image" --query service.serviceArn --output text
for i in {1..30}; do
 dep=$(latest)
 [[ "$dep" != "$before" && "$dep" == arn:* ]] && break
 sleep 3
done
[[ "$dep" != "$before" && "$dep" == arn:* ]]
echo "Deployment $dep"
for i in {1..90}; do
 result=$(aws ecs describe-service-deployments --service-deployment-arns "$dep" --query 'serviceDeployments[0].[status,lifecycleStage,targetServiceRevision.runningTaskCount]' --output text)
 echo "$(date -u) ECS $result"
 case "$result" in SUCCESSFUL*) break;; IN_PROGRESS*|PENDING*) sleep 20;; *) exit 1;; esac
done
[[ "$result" == SUCCESSFUL* ]]
live=$(running)
echo "$live"
awk -v img="$image" -v hash="$digest" '$1==img && $2==hash {ok=1} END{exit !ok}' <<< "$live"
for route in / /rider /widget; do
 status=$(curl -sS --max-time 20 -o /dev/null -w '%{http_code}' "$origin$route")
 echo "$route $status"
 [[ "$status" == 200 ]]
done
curl -fsS --max-time 20 "$origin/api/health" | jq -e '.status == "ready"'
curl -fsS --max-time 20 "$origin/api/session" | jq -e '.support == true and .preview == false'
echo "SUCCESS $(date -u) $image $digest"

```

## Read-only PostgreSQL checks

```sql
\set ON_ERROR_STOP on
BEGIN READ ONLY;
SELECT current_database(), current_timestamp, current_setting('server_version');
SELECT to_regclass('public.message_receipts') AS receipts,
       to_regclass('public.customers_support_number') AS customer_index,
       to_regclass('public.chat_sessions_number') AS session_index;
SELECT table_name, column_name, data_type, is_identity
FROM information_schema.columns
WHERE table_schema='public' AND (table_name,column_name) IN
 (('customers','support_no'),('messages','edited_at'),('chat_sessions','session_no'),
 ('message_receipts','delivered_at'),('message_receipts','read_at'))
ORDER BY 1,2;
SELECT count(*) FILTER (WHERE support_no IS NULL) AS missing_support_numbers FROM customers;
SELECT count(*) FILTER (WHERE session_no IS NULL) AS missing_session_numbers FROM chat_sessions;
COMMIT;
```


