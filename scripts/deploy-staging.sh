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

