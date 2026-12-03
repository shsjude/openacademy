#!/bin/sh
# Use temporary dedicated-role credentials, retaining the requested CLI profile name.
TASK_ROOT=$(CDPATH= cd -- "$(dirname -- "$0")/.." && pwd)
export AWS_CONFIG_FILE="$TASK_ROOT/credentials/aws-config"
export AWS_SHARED_CREDENTIALS_FILE="$TASK_ROOT/credentials/aws-credentials"
export AWS_REGION=us-east-1
export AWS_PROFILE=silverlens
exec "$@"
