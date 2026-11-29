#!/bin/sh
# Writes the S3 identity file from environment variables (no credentials in the repository),
# then starts an all-in-one SeaweedFS server with the S3 gateway on :8333.
set -eu
umask 077
cat > /tmp/s3.json <<JSON
{
  "identities": [
    {
      "name": "hometwin",
      "credentials": [{ "accessKey": "${S3_ACCESS_KEY_ID}", "secretKey": "${S3_SECRET_ACCESS_KEY}" }],
      "actions": ["Read", "Write", "List", "Tagging", "Admin"]
    }
  ]
}
JSON
# Explicit volume count and small volumes: with -volume.max=0 SeaweedFS derives the count from
# free disk, which can leave no room for new volumes on a CI runner full of images. Volumes are
# sparse (not preallocated), so 64 x 256 MB costs nothing until photos are written.
exec weed server -dir=/data -ip=seaweedfs -ip.bind=0.0.0.0 \
  -master.volumeSizeLimitMB=256 -volume.max=64 \
  -s3 -s3.port=8333 -s3.config=/tmp/s3.json
