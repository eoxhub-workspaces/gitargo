#!/bin/bash -xeu

# Usage: ./push.sh <namespace>
NAMESPACE=${1:-default}

# Target ALL pods matching app=gitargo-dev or name containing gitargo-dev
PODS=$(kubectl -n $NAMESPACE get po -l "app=gitargo-dev" -o name 2>/dev/null | cut -d/ -f2 || true)

if [ -z "$PODS" ]; then
  PODS=$(kubectl -n $NAMESPACE get po -o name 2>/dev/null | grep -i gitargo-dev | cut -d/ -f2 || true)
fi

if [ -z "$PODS" ]; then
  echo "Error: No pods found matching label app=gitargo-dev or name containing gitargo-dev in namespace $NAMESPACE"
  exit 1
fi

echo "Building frontend..."
cd services/ui
npm install
npm run build
cd ../..

for POD in $PODS; do
  echo "--------------------------------------------------------"
  echo "Pushing services/api and built UI to pod: $POD in namespace $NAMESPACE..."

  # Ensure target directories exist inside container
  kubectl -n $NAMESPACE exec ${POD} -- mkdir -p /app/routes /app/lib /app/public

  # Copy backend files explicitly to /app
  kubectl cp package.json $NAMESPACE/${POD}:/app/root-package.json
  kubectl cp services/api/server.js $NAMESPACE/${POD}:/app/server.js
  kubectl cp services/api/package.json $NAMESPACE/${POD}:/app/package.json
  kubectl cp services/api/package-lock.json $NAMESPACE/${POD}:/app/package-lock.json 2>/dev/null || true
  kubectl cp services/api/routes/. $NAMESPACE/${POD}:/app/routes/
  kubectl cp services/api/lib/. $NAMESPACE/${POD}:/app/lib/

  # Copy built frontend dist files explicitly to /app/public/
  kubectl cp services/ui/dist/. $NAMESPACE/${POD}:/app/public/

  # Ensure any new dependencies in package.json are installed inside the container
  echo "Installing / syncing npm dependencies inside $POD..."
  kubectl -n $NAMESPACE exec ${POD} -- npm install --omit=dev --no-audit --no-fund || true

  # Fallback: copy local pg modules directly if container is offline or missing dependencies
  if [ -d "services/api/node_modules/pg" ]; then
    for mod in services/api/node_modules/pg* services/api/node_modules/postgres*; do
      if [ -d "$mod" ]; then
        baseMod=$(basename "$mod")
        kubectl cp "$mod" $NAMESPACE/${POD}:/app/node_modules/$baseMod 2>/dev/null || true
      fi
    done
  fi

  echo "Verifying /app/server.js inside $POD:"
  kubectl -n $NAMESPACE exec ${POD} -- ls -la /app/server.js

  # Touch both server.js and package.json to guarantee nodemon detects the file update
  echo "Notifying nodemon of updated files in $POD..."
  kubectl -n $NAMESPACE exec ${POD} -- sh -c "echo '' >> /app/server.js && touch /app/package.json" || true
  echo "Done updating $POD."
done

echo "========================================================"
echo "All development pods successfully updated and reloaded."
