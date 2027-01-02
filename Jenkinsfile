// Declarative Jenkins pipeline for Cycle Racing LAN K3s CI/CD.
// Runs on home-pc-agent (which has docker, k3s, kubectl, git, and node).
// Reuses deploy/k3s/deploy.sh so Jenkins and manual deploys share one path.
pipeline {
  agent any

  triggers {
    pollSCM('H/2 * * * *')
  }

  parameters {
    booleanParam(
      name: 'RUN_TESTS',
      defaultValue: true,
      description: 'Run docs/UI checks, typecheck, and unit tests before deploying'
    )
    string(
      name: 'IMAGE_TAG',
      defaultValue: '',
      description: 'Optional custom image tag (default: <git-short-sha>-b<BUILD_NUMBER>)'
    )
  }

  options {
    timestamps()
    disableConcurrentBuilds()
    buildDiscarder(logRotator(numToKeepStr: '30'))
    timeout(time: 30, unit: 'MINUTES')
  }

  stages {
    stage('Preflight') {
      steps {
        script {
          env.SHORT_SHA = sh(script: 'git rev-parse --short HEAD', returnStdout: true).trim()
          def rawTag = params.IMAGE_TAG?.trim() ? params.IMAGE_TAG.trim() : "${env.SHORT_SHA}-b${env.BUILD_NUMBER}"
          withEnv(["RAW_TAG=${rawTag}"]) {
            env.RESOLVED_TAG = sh(
              script: '''printf '%s' "$RAW_TAG" | tr -c 'A-Za-z0-9._-' '-' | sed 's/^-*//;s/-*$//' ''',
              returnStdout: true
            ).trim()
          }
          if (!env.RESOLVED_TAG) {
            error('Resolved IMAGE_TAG is empty.')
          }
          env.CI_IMAGE = "docker.io/library/cycle-racing-ci:${env.RESOLVED_TAG}"
        }
        sh '''
          set -euo pipefail
          echo "Commit : ${SHORT_SHA}"
          echo "Tag    : ${RESOLVED_TAG}"
          for cmd in docker k3s git node; do
            command -v "$cmd"
          done
          if ! docker image inspect node:24-alpine >/dev/null 2>&1; then
            docker pull --platform=linux/amd64 node:24-alpine
          fi
        '''
      }
    }

    stage('Test & Static Checks') {
      when {
        expression { return params.RUN_TESTS }
      }
      steps {
        sh '''
          set -euo pipefail
          node scripts/check-docs-links.mjs
          node scripts/check-no-native-select.mjs
          docker build --pull=false --platform=linux/amd64 --target builder -f Dockerfile -t "${CI_IMAGE}" .
          docker run --rm "${CI_IMAGE}" sh -c "pnpm typecheck && pnpm test && pnpm build"
        '''
      }
    }

    stage('Deploy to K3s') {
      steps {
        sh '''
          set -euo pipefail
          SOURCE_DIR="${WORKSPACE}" bash deploy/k3s/deploy.sh "${RESOLVED_TAG}"
        '''
      }
    }
  }

  post {
    always {
      sh '''
        if [ -n "${CI_IMAGE:-}" ]; then
          docker rmi -f "${CI_IMAGE}" >/dev/null 2>&1 || true
        fi
      '''
    }
  }
}
